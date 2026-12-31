"""アクティビティ音楽プレイヤー（cogs/music）のユニットテスト。"""
import asyncio
import datetime
import json
import types

import pytest

from cogs.music import extractors, player


def run(coro):
    return asyncio.run(coro)


class FakeSource:
    def __init__(self, url, before_options=None, options=None, volume=0.5):
        self.url = url
        self.before_options = before_options
        self.options = options
        self.volume = volume


class FakeVoiceClient:
    def __init__(self, channel_id=100, channel_name="イベント会場"):
        self.channel = types.SimpleNamespace(id=channel_id, name=channel_name)
        self.connected = True
        self.playing = False
        self.paused = False
        self.source = None
        self.last_after = None
        self.play_calls = []
        self.stop_calls = 0
        self.move_calls = []
        self.disconnect_calls = 0

    def is_connected(self):
        return self.connected

    def is_playing(self):
        return self.playing

    def is_paused(self):
        return self.paused

    def play(self, source, after=None):
        self.source = source
        self.last_after = after
        self.playing = True
        self.paused = False
        self.play_calls.append(source)

    def pause(self):
        if self.playing:
            self.playing = False
            self.paused = True

    def resume(self):
        if self.paused:
            self.paused = False
            self.playing = True

    def stop(self):
        self.stop_calls += 1
        self.playing = False
        self.paused = False
        # 本物の discord.py と同じく stop() 時に after が呼ばれ得る
        after = self.last_after
        self.last_after = None
        if after:
            after(None)

    async def move_to(self, channel):
        self.move_calls.append(channel)
        self.channel = channel

    async def disconnect(self, force=False):
        self.disconnect_calls += 1
        self.connected = False


def make_track(idx, title=None, artist="Artist", duration=180, source="youtube", youtube_id=None):
    yt = youtube_id if youtube_id is not None else (f"yt_{idx}" if source == "youtube" else None)
    return {
        "id": f"t_{idx}",
        "title": title or f"Track {idx}",
        "artist": artist,
        "duration": duration,
        "artwork_url": f"https://i.ytimg.com/vi/yt_{idx}/hqdefault.jpg",
        "source": source,
        "source_url": f"https://youtu.be/{yt}" if yt else f"https://music.apple.com/jp/song/{idx}",
        "youtube_id": yt,
        "orig_index": idx,
        "requested_by": "1",
    }


def make_player(**kwargs):
    async def resolver(track):
        return {
            "stream_url": f"https://audio.example/{track['id']}.opus",
            "youtube_id": track.get("youtube_id") or f"resolved_{track['id']}",
            "duration": track.get("duration") or 180,
            "artwork_url": track.get("artwork_url"),
        }

    def factory(stream_url, before_options, options, volume):
        return FakeSource(stream_url, before_options, options, volume)

    return player.GuildMusicPlayer(
        guild_id=55,
        stream_resolver=kwargs.pop("stream_resolver", resolver),
        audio_factory=kwargs.pop("audio_factory", factory),
        autoplay_fetcher=kwargs.pop("autoplay_fetcher", None),
        **kwargs,
    )


def test_validate_music_url_accepts_youtube_and_apple_rejects_others():
    url, src = extractors.validate_music_url("https://www.youtube.com/watch?v=abc")
    assert src == "youtube" and "youtube.com" in url

    _, src2 = extractors.validate_music_url("https://music.youtube.com/playlist?list=PL123")
    assert src2 == "youtube"

    _, src3 = extractors.validate_music_url("https://youtu.be/abc")
    assert src3 == "youtube"

    _, src4 = extractors.validate_music_url("https://music.apple.com/jp/playlist/2026/pl.u-abc")
    assert src4 == "apple_music"

    for bad in [
        "",
        "http://www.youtube.com/watch?v=abc",
        "file:///etc/passwd",
        "https://127.0.0.1/watch?v=abc",
        "https://evil.com/youtube.com",
        "https://user:pass@youtu.be/abc",
        "https://youtu.be:8443/abc",
        "https://youtu.be/" + ("a" * 2050),
    ]:
        with pytest.raises(ValueError):
            extractors.validate_music_url(bad)


def test_parse_apple_music_serialized_and_jsonld_fallback():
    # 1) serialized-server-data JSON（200件超は切り捨て）
    songs = [
        {
            "id": str(i),
            "type": "songs",
            "attributes": {
                "name": f"Song {i}",
                "artistName": f"Artist {i}",
                "durationInMillis": 185000,
                "url": f"https://music.apple.com/jp/song/{i}",
                "artwork": {"url": "https://is1-ssl.mzstatic.com/image/thumb/{w}x{h}bb.jpg"},
            },
        }
        for i in range(215)
    ]
    serialized = {"data": [{"data": {"seoData": {"pageTitle": "2026 プレイリスト"}, "sections": [{"items": songs}]}}]}
    html1 = f'<script type="application/json" id="serialized-server-data">{json.dumps(serialized)}</script>'
    name1, tracks1 = extractors.parse_apple_music_html(html1, "https://music.apple.com/jp/playlist/2026/pl.1")
    assert name1 == "2026 プレイリスト"
    assert len(tracks1) == extractors.MAX_PLAYLIST_TRACKS == 200
    assert tracks1[0]["title"] == "Song 0"
    assert tracks1[0]["artist"] == "Artist 0"
    assert tracks1[0]["duration"] == 185
    assert "600x600" in tracks1[0]["artwork_url"]

    # 2) application/ld+json フォールバック
    ld = {
        "@context": "https://schema.org",
        "@type": "MusicPlaylist",
        "name": "イベント曲",
        "track": [
            {
                "@type": "MusicRecording",
                "name": "君セン!",
                "byArtist": {"name": "iLIFE!"},
                "duration": "PT4M9S",
                "url": "https://music.apple.com/jp/song/1",
            }
        ],
    }
    html2 = f'<script type="application/ld+json">{json.dumps(ld)}</script>'
    name2, tracks2 = extractors.parse_apple_music_html(html2, "https://music.apple.com/jp/playlist/event/pl.2")
    assert name2 == "イベント曲"
    assert len(tracks2) == 1
    assert tracks2[0]["title"] == "君セン!"
    assert tracks2[0]["artist"] == "iLIFE!"
    assert tracks2[0]["duration"] == 249


def test_player_shuffle_restores_original_order_when_disabled():
    vc = FakeVoiceClient()
    p = make_player()
    tracks = [make_track(i) for i in range(12)]
    run(p.load_tracks(vc, tracks, "List", "https://youtu.be/list", "replace"))
    orig_ids = [t["id"] for t in p.queue]

    p.set_shuffle(True)
    assert p.shuffle is True
    assert {t["id"] for t in p.queue} == set(orig_ids)

    p.set_shuffle(False)
    assert p.shuffle is False
    assert [t["id"] for t in p.queue] == orig_ids


def test_player_repeat_modes_all_and_one():
    vc = FakeVoiceClient()
    p = make_player()
    run(p.load_tracks(vc, [make_track(0), make_track(1)], "L", "https://youtu.be/l", "replace"))
    assert p.current_track["id"] == "t_0"

    # repeat one
    p.cycle_repeat("one")
    gen = p._play_generation
    run(p.handle_track_finished(vc, gen))
    assert p.current_track["id"] == "t_0"
    assert [t["id"] for t in p.queue] == ["t_1"]

    # repeat all
    p.cycle_repeat("all")
    gen = p._play_generation
    run(p.handle_track_finished(vc, gen))
    assert p.current_track["id"] == "t_1"
    assert [t["id"] for t in p.queue] == ["t_0"]


def test_player_prev_restarts_after_3s_and_pops_history_within_3s():
    vc = FakeVoiceClient()
    p = make_player()
    run(p.load_tracks(vc, [make_track(0), make_track(1)], "L", "https://youtu.be/l", "replace"))
    run(p.next_track(vc))
    assert p.current_track["id"] == "t_1"
    assert p.history[-1]["id"] == "t_0"

    # 3秒超なら頭出し
    p.position_sec = 10.0
    p.position_updated_at = datetime.datetime.now(datetime.timezone.utc)
    run(p.prev_track(vc))
    assert p.current_track["id"] == "t_1"
    assert p.position_sec == 0.0

    # 3秒以下なら履歴から前の曲へ
    p.position_sec = 1.0
    p.position_updated_at = datetime.datetime.now(datetime.timezone.utc)
    run(p.prev_track(vc))
    assert p.current_track["id"] == "t_0"
    assert p.queue[0]["id"] == "t_1"


def test_seek_and_skip_do_not_double_advance_via_after_callback():
    vc = FakeVoiceClient()
    p = make_player()
    run(p.load_tracks(vc, [make_track(0), make_track(1), make_track(2)], "L", "https://youtu.be/l", "replace"))
    assert p.current_track["id"] == "t_0"

    # シーク時の vc.stop() が古い after を発火しても t_0 のまま
    old_after = vc.last_after
    run(p.seek(vc, 45.0))
    assert p.current_track["id"] == "t_0"
    assert "-ss 45.00" in vc.source.before_options
    if old_after:
        old_after(None)
    assert p.current_track["id"] == "t_0"

    # next_track 時の vc.stop() が古い after を発火しても t_1 で止まり t_2 へ飛ばない
    run(p.next_track(vc))
    assert p.current_track["id"] == "t_1"
    assert [t["id"] for t in p.queue] == ["t_2"]


def test_player_volume_updates_active_source_without_restart():
    vc = FakeVoiceClient()
    p = make_player()
    run(p.load_tracks(vc, [make_track(0)], "L", "https://youtu.be/l", "replace"))
    before_calls = len(vc.play_calls)

    p.set_volume(vc, 80)
    assert p.volume == 80
    assert vc.source.volume == pytest.approx(0.8)
    assert len(vc.play_calls) == before_calls


def test_player_jump_remove_reorder_and_autoplay():
    async def autoplay_fetcher(youtube_id, exclude_ids, limit=3):
        return [make_track(99, title="Auto Next", youtube_id="yt_auto_99")]

    vc = FakeVoiceClient()
    p = make_player(autoplay_fetcher=autoplay_fetcher)
    run(p.load_tracks(vc, [make_track(0), make_track(1), make_track(2), make_track(3)], "L", "https://youtu.be/l", "replace"))

    assert p.reorder_queue(0, 2) is True
    assert [t["id"] for t in p.queue] == ["t_2", "t_3", "t_1"]

    assert p.remove_track("t_3") is True
    assert [t["id"] for t in p.queue] == ["t_2", "t_1"]

    run(p.jump_to(vc, "t_1"))
    assert p.current_track["id"] == "t_1"
    assert p.queue == []

    p.set_autoplay(True)
    gen = p._play_generation
    run(p.handle_track_finished(vc, gen))
    assert p.current_track["title"] == "Auto Next"
