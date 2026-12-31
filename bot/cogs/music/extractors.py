"""YouTube / Apple Music URL 検証・曲一覧抽出・音声ストリーム解決。"""
from __future__ import annotations

import asyncio
import html as html_mod
import json
import os
import re
import time
import urllib.parse
import uuid
from typing import Any

import aiohttp

MAX_PLAYLIST_TRACKS = 200
MAX_URL_LENGTH = 2048
STREAM_CACHE_TTL_SECONDS = 3.5 * 3600

YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}
APPLE_MUSIC_HOSTS = {"music.apple.com"}

_STREAM_CACHE: dict[str, dict[str, Any]] = {}
_ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")
_SCRIPT_SERIALIZED_RE = re.compile(
    r'<script[^>]*id=["\']serialized-server-data["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_SCRIPT_LD_JSON_RE = re.compile(
    r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_OG_TITLE_RE = re.compile(
    r'<meta[^>]*property=["\']og:title["\'][^>]*content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)


def validate_music_url(url: str) -> tuple[str, str]:
    """URL を検証して (正規化URL, source) を返す。不正なら ValueError。"""
    if not isinstance(url, str):
        raise ValueError("URLを指定してください")
    trimmed = url.strip()
    if not trimmed:
        raise ValueError("URLを入力してください")
    if len(trimmed) > MAX_URL_LENGTH:
        raise ValueError("URLが長すぎます")

    parsed = urllib.parse.urlparse(trimmed)
    if parsed.scheme != "https":
        raise ValueError("https:// で始まるURLのみ対応しています")
    if parsed.username or parsed.password:
        raise ValueError("認証情報付きのURLは使用できません")
    if parsed.port is not None:
        raise ValueError("ポート指定付きのURLは使用できません")

    host = (parsed.hostname or "").lower()
    if host in YOUTUBE_HOSTS:
        return trimmed, "youtube"
    if host in APPLE_MUSIC_HOSTS:
        return trimmed, "apple_music"
    raise ValueError("YouTube または Apple Music の公開URLのみ対応しています")


def _parse_iso_duration(value: Any) -> int:
    if isinstance(value, (int, float)):
        return max(0, int(value))
    if not isinstance(value, str):
        return 0
    m = _ISO_DURATION_RE.match(value.strip())
    if not m:
        return 0
    hours = int(m.group(1) or 0)
    minutes = int(m.group(2) or 0)
    seconds = int(m.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def _expand_artwork(url: Any) -> str | None:
    if not isinstance(url, str) or not url.strip():
        return None
    expanded = url.strip().replace("{w}", "600").replace("{h}", "600").replace("{f}", "jpg")
    if expanded.startswith("https://"):
        return expanded
    return None


def _make_track(
    *,
    title: str,
    artist: str,
    duration: int,
    artwork_url: str | None,
    source: str,
    source_url: str,
    youtube_id: str | None,
    orig_index: int,
    requested_by: str | None = None,
) -> dict[str, Any]:
    return {
        "id": uuid.uuid4().hex[:12],
        "title": (title or "不明な曲").strip()[:200],
        "artist": (artist or "不明なアーティスト").strip()[:200],
        "duration": max(0, int(duration or 0)),
        "artwork_url": artwork_url,
        "source": source,
        "source_url": source_url,
        "youtube_id": youtube_id,
        "orig_index": orig_index,
        "requested_by": requested_by,
    }


def _collect_apple_serialized_tracks(obj: Any, out: list[dict[str, Any]], seen: set[str], fallback_url: str) -> None:
    if len(out) >= MAX_PLAYLIST_TRACKS:
        return
    if isinstance(obj, dict):
        attrs = obj.get("attributes")
        item_type = str(obj.get("type") or "")
        if isinstance(attrs, dict) and attrs.get("name") and attrs.get("artistName"):
            is_track = item_type in {"songs", "music-videos", "library-songs"} or (
                "durationInMillis" in attrs or "playParams" in attrs
            )
            if is_track:
                name = str(attrs.get("name") or "").strip()
                artist = str(attrs.get("artistName") or "").strip()
                dedupe_key = str(obj.get("id") or f"{name}|{artist}")
                if dedupe_key not in seen:
                    seen.add(dedupe_key)
                    dur_ms = attrs.get("durationInMillis")
                    dur_sec = int(round(dur_ms / 1000)) if isinstance(dur_ms, (int, float)) else 0
                    art_obj = attrs.get("artwork")
                    art_url = _expand_artwork(art_obj.get("url") if isinstance(art_obj, dict) else art_obj)
                    song_url = str(attrs.get("url") or fallback_url)
                    if not song_url.startswith("https://"):
                        song_url = fallback_url
                    out.append(
                        _make_track(
                            title=name,
                            artist=artist,
                            duration=dur_sec,
                            artwork_url=art_url,
                            source="apple_music",
                            source_url=song_url,
                            youtube_id=None,
                            orig_index=len(out),
                        )
                    )
                    if len(out) >= MAX_PLAYLIST_TRACKS:
                        return
        for v in obj.values():
            _collect_apple_serialized_tracks(v, out, seen, fallback_url)
            if len(out) >= MAX_PLAYLIST_TRACKS:
                return
    elif isinstance(obj, list):
        for item in obj:
            _collect_apple_serialized_tracks(item, out, seen, fallback_url)
            if len(out) >= MAX_PLAYLIST_TRACKS:
                return


def _find_seo_title(obj: Any) -> str | None:
    if isinstance(obj, dict):
        seo = obj.get("seoData")
        if isinstance(seo, dict):
            title = seo.get("pageTitle")
            if isinstance(title, str) and title.strip():
                return title.strip()
        for v in obj.values():
            found = _find_seo_title(v)
            if found:
                return found
    elif isinstance(obj, list):
        for item in obj:
            found = _find_seo_title(item)
            if found:
                return found
    return None


def parse_apple_music_html(html: str, url: str) -> tuple[str | None, list[dict[str, Any]]]:
    """Apple Music の HTML から (プレイリスト名, 曲リスト) を抽出する。"""
    playlist_name: str | None = None
    tracks: list[dict[str, Any]] = []
    seen: set[str] = set()

    # 1) serialized-server-data
    m_ser = _SCRIPT_SERIALIZED_RE.search(html or "")
    if m_ser:
        try:
            data = json.loads(m_ser.group(1).strip())
            playlist_name = _find_seo_title(data)
            _collect_apple_serialized_tracks(data, tracks, seen, url)
        except Exception:
            pass

    # 2) application/ld+json フォールバック
    if not tracks:
        for m_ld in _SCRIPT_LD_JSON_RE.finditer(html or ""):
            try:
                ld = json.loads(m_ld.group(1).strip())
            except Exception:
                continue
            nodes = ld if isinstance(ld, list) else [ld]
            for node in nodes:
                if not isinstance(node, dict):
                    continue
                node_type = node.get("@type")
                if not playlist_name and node_type in {"MusicPlaylist", "MusicAlbum"} and node.get("name"):
                    playlist_name = str(node["name"]).strip()
                raw_tracks = node.get("track")
                items = raw_tracks if isinstance(raw_tracks, list) else ([node] if node_type == "MusicRecording" else [])
                for item in items:
                    if len(tracks) >= MAX_PLAYLIST_TRACKS:
                        break
                    if not isinstance(item, dict) or not item.get("name"):
                        continue
                    artist_node = item.get("byArtist") or node.get("byArtist")
                    if isinstance(artist_node, dict):
                        artist = str(artist_node.get("name") or "")
                    elif isinstance(artist_node, list) and artist_node and isinstance(artist_node[0], dict):
                        artist = str(artist_node[0].get("name") or "")
                    else:
                        artist = str(artist_node or "")
                    song_url = str(item.get("url") or url)
                    if not song_url.startswith("https://"):
                        song_url = url
                    art_url = _expand_artwork(item.get("image") or node.get("image"))
                    tracks.append(
                        _make_track(
                            title=str(item["name"]),
                            artist=artist,
                            duration=_parse_iso_duration(item.get("duration")),
                            artwork_url=art_url,
                            source="apple_music",
                            source_url=song_url,
                            youtube_id=None,
                            orig_index=len(tracks),
                        )
                    )
            if tracks:
                break

    if not playlist_name:
        m_og = _OG_TITLE_RE.search(html or "")
        if m_og:
            playlist_name = html_mod.unescape(m_og.group(1)).strip()

    return playlist_name, tracks[:MAX_PLAYLIST_TRACKS]


async def fetch_apple_music(url: str, session: aiohttp.ClientSession | None = None) -> tuple[str | None, list[dict[str, Any]]]:
    """公開・共有された Apple Music URL から曲リストを取得する。"""
    normalized, _ = validate_music_url(url)
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "ja-JP,ja;q=0.9,en;q=0.8",
    }
    own_session = session is None
    if own_session:
        session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15))
    try:
        async with session.get(normalized, headers=headers) as resp:
            if resp.status >= 400:
                raise ValueError("Apple Musicのページを取得できませんでした（公開・共有されたURLか確認してください）")
            html = await resp.text()
        name, tracks = parse_apple_music_html(html, normalized)
        if tracks:
            return name, tracks

        # iTunes Lookup API フォールバック（アルバム/単曲の数値IDがある場合）
        parsed = urllib.parse.urlparse(normalized)
        qs = urllib.parse.parse_qs(parsed.query)
        target_id = qs.get("i", [None])[0]
        if not target_id:
            m_id = re.search(r"/(\d{5,})(?:$|[/?])", parsed.path)
            target_id = m_id.group(1) if m_id else None
        if target_id:
            m_country = re.match(r"^/([a-z]{2})/", parsed.path.lower())
            country = m_country.group(1) if m_country else "jp"
            lookup_url = f"https://itunes.apple.com/lookup?id={target_id}&entity=song&country={country}&limit={MAX_PLAYLIST_TRACKS}"
            async with session.get(lookup_url, headers=headers) as lresp:
                if lresp.status == 200:
                    data = await lresp.json(content_type=None)
                    results = data.get("results") or []
                    for item in results:
                        if item.get("wrapperType") == "collection" and not name:
                            name = item.get("collectionName")
                        if item.get("wrapperType") == "track" and item.get("trackName"):
                            tracks.append(
                                _make_track(
                                    title=str(item["trackName"]),
                                    artist=str(item.get("artistName") or ""),
                                    duration=int(round((item.get("trackTimeMillis") or 0) / 1000)),
                                    artwork_url=_expand_artwork(
                                        str(item.get("artworkUrl100") or "").replace("100x100", "600x600")
                                    ),
                                    source="apple_music",
                                    source_url=str(item.get("trackViewUrl") or normalized),
                                    youtube_id=None,
                                    orig_index=len(tracks),
                                )
                            )
                            if len(tracks) >= MAX_PLAYLIST_TRACKS:
                                break
        if not tracks:
            raise ValueError("Apple Musicの曲リストを読み取れませんでした（非公開プレイリストは読み込めません）")
        return name, tracks
    finally:
        if own_session and session is not None:
            await session.close()


def ytdlp_base_options() -> dict[str, Any]:
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
        "source_address": "0.0.0.0",
    }
    cookie_path = (os.getenv("MUSIC_YTDLP_COOKIES") or "").strip()
    if cookie_path and os.path.isfile(cookie_path):
        opts["cookiefile"] = cookie_path
    return opts


def _pick_thumbnail(entry: dict[str, Any]) -> str | None:
    thumb = entry.get("thumbnail")
    if isinstance(thumb, str) and thumb.startswith("https://"):
        return thumb
    thumbs = entry.get("thumbnails")
    if isinstance(thumbs, list):
        for item in reversed(thumbs):
            if isinstance(item, dict) and isinstance(item.get("url"), str) and item["url"].startswith("https://"):
                return item["url"]
    vid = entry.get("id")
    if isinstance(vid, str) and re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        return f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    return None


def _entry_to_youtube_track(entry: dict[str, Any], orig_index: int) -> dict[str, Any] | None:
    if not isinstance(entry, dict):
        return None
    title = str(entry.get("title") or "").strip()
    if not title or title in {"[Deleted video]", "[Private video]"}:
        return None
    vid = entry.get("id") if isinstance(entry.get("id"), str) else None
    raw_url = entry.get("url") or entry.get("webpage_url") or ""
    if vid and re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        source_url = f"https://www.youtube.com/watch?v={vid}"
    elif isinstance(raw_url, str) and raw_url.startswith("https://"):
        source_url = raw_url
    else:
        return None
    artist = str(entry.get("uploader") or entry.get("channel") or entry.get("artist") or "YouTube")
    duration = int(entry.get("duration") or 0)
    return _make_track(
        title=title,
        artist=artist,
        duration=duration,
        artwork_url=_pick_thumbnail(entry),
        source="youtube",
        source_url=source_url,
        youtube_id=vid,
        orig_index=orig_index,
    )


def fetch_youtube_playlist(url: str) -> tuple[str | None, list[dict[str, Any]]]:
    """yt-dlp の extract_flat で YouTube 単曲/プレイリストを高速抽出する（最大200曲）。"""
    import yt_dlp

    normalized, _ = validate_music_url(url)
    opts = {
        **ytdlp_base_options(),
        "extract_flat": "in_playlist",
        "playlistend": MAX_PLAYLIST_TRACKS,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(normalized, download=False)
    if not info:
        raise ValueError("YouTubeの情報を取得できませんでした")

    tracks: list[dict[str, Any]] = []
    if isinstance(info.get("entries"), list):
        playlist_name = str(info.get("title") or "").strip() or None
        for entry in info["entries"]:
            if len(tracks) >= MAX_PLAYLIST_TRACKS:
                break
            t = _entry_to_youtube_track(entry, len(tracks))
            if t:
                tracks.append(t)
    else:
        playlist_name = None
        t = _entry_to_youtube_track(info, 0)
        if t:
            tracks.append(t)
    if not tracks:
        raise ValueError("再生できる曲が見つかりませんでした")
    return playlist_name, tracks


def clear_stream_cache(track_key: str) -> None:
    _STREAM_CACHE.pop(track_key, None)


def _track_cache_key(track: dict[str, Any]) -> str:
    if track.get("youtube_id"):
        return f"yt:{track['youtube_id']}"
    if track.get("source") == "apple_music":
        return f"am:{track.get('artist','')}|{track.get('title','')}"
    return f"url:{track.get('source_url','')}"


def resolve_audio_stream(track: dict[str, Any], force_refresh: bool = False) -> dict[str, Any]:
    """再生用ストリーム URL を yt-dlp で解決する（3.5時間キャッシュ）。"""
    import yt_dlp

    key = _track_cache_key(track)
    now = time.time()
    if not force_refresh:
        cached = _STREAM_CACHE.get(key)
        if cached and cached.get("expires_at", 0) > now:
            return cached

    opts = {
        **ytdlp_base_options(),
        "format": "bestaudio/best",
        "noplaylist": True,
        "ignoreerrors": False,
    }
    queries: list[str] = []
    if track.get("source") == "youtube":
        if track.get("youtube_id"):
            queries.append(f"https://www.youtube.com/watch?v={track['youtube_id']}")
        elif track.get("source_url"):
            queries.append(track["source_url"])
    else:
        base_q = f"{track.get('artist', '')} {track.get('title', '')}".strip()
        queries.append(f"ytsearch1:{base_q} official audio")
        queries.append(f"ytsearch1:{base_q}")

    last_err: Exception | None = None
    for q in queries:
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(q, download=False)
            if not info:
                continue
            if isinstance(info.get("entries"), list):
                info = next((e for e in info["entries"] if e), None)
            if not info or not info.get("url"):
                continue
            resolved = {
                "stream_url": info["url"],
                "youtube_id": info.get("id") or track.get("youtube_id"),
                "duration": int(info.get("duration") or track.get("duration") or 0),
                "artwork_url": track.get("artwork_url") or _pick_thumbnail(info),
                "expires_at": now + STREAM_CACHE_TTL_SECONDS,
            }
            _STREAM_CACHE[key] = resolved
            return resolved
        except Exception as e:
            last_err = e

    raise ValueError(f"音声ストリームを取得できませんでした: {last_err or '一致する音源が見つかりませんでした'}")


def fetch_autoplay_tracks(youtube_id: str, exclude_ids: set[str], limit: int = 3) -> list[dict[str, Any]]:
    """YouTube Mix (list=RD{id}) から関連曲を取得する。"""
    import yt_dlp

    if not youtube_id:
        return []
    opts = {
        **ytdlp_base_options(),
        "extract_flat": "in_playlist",
        "playlistend": 15,
    }
    mix_url = f"https://www.youtube.com/watch?v={youtube_id}&list=RD{youtube_id}"
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(mix_url, download=False)
    entries = info.get("entries") if isinstance(info, dict) else None
    if not isinstance(entries, list):
        return []
    results: list[dict[str, Any]] = []
    for entry in entries:
        t = _entry_to_youtube_track(entry, len(results))
        if not t or not t.get("youtube_id"):
            continue
        if t["youtube_id"] in exclude_ids:
            continue
        exclude_ids.add(t["youtube_id"])
        results.append(t)
        if len(results) >= limit:
            break
    return results


async def resolve_audio_stream_async(track: dict[str, Any], force_refresh: bool = False) -> dict[str, Any]:
    return await asyncio.to_thread(resolve_audio_stream, track, force_refresh)


async def fetch_youtube_playlist_async(url: str) -> tuple[str | None, list[dict[str, Any]]]:
    return await asyncio.to_thread(fetch_youtube_playlist, url)


async def fetch_autoplay_tracks_async(youtube_id: str, exclude_ids: set[str], limit: int = 3) -> list[dict[str, Any]]:
    return await asyncio.to_thread(fetch_autoplay_tracks, youtube_id, exclude_ids, limit)
