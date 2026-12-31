"""ギルド単位の音楽再生ステートマシンと FFmpeg 制御。"""
from __future__ import annotations

import asyncio
import datetime
import random
from typing import Any, Awaitable, Callable

from . import extractors

MAX_HISTORY = 50
PREV_RESTART_THRESHOLD_SEC = 3.0
FFMPEG_BASE_BEFORE_OPTIONS = "-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5"
FFMPEG_OPTIONS = "-vn"


def _default_audio_factory(stream_url: str, before_options: str, options: str, volume: float):
    import discord

    raw = discord.FFmpegPCMAudio(stream_url, before_options=before_options, options=options)
    return discord.PCMVolumeTransformer(raw, volume=volume)


class GuildMusicPlayer:
    def __init__(
        self,
        guild_id: int,
        *,
        loop: asyncio.AbstractEventLoop | None = None,
        stream_resolver: Callable[[dict[str, Any]], Awaitable[dict[str, Any]]] | None = None,
        audio_factory: Callable[[str, str, str, float], Any] | None = None,
        autoplay_fetcher: Callable[[str, set[str], int], Awaitable[list[dict[str, Any]]]] | None = None,
        on_state_change: Callable[[], Awaitable[None]] | None = None,
    ):
        self.guild_id = guild_id
        self.loop = loop
        self._stream_resolver = stream_resolver or extractors.resolve_audio_stream_async
        self._audio_factory = audio_factory or _default_audio_factory
        self._autoplay_fetcher = autoplay_fetcher or extractors.fetch_autoplay_tracks_async
        self._on_state_change = on_state_change

        self.status: str = "idle"
        self.current_track: dict[str, Any] | None = None
        self.queue: list[dict[str, Any]] = []
        self.history: list[dict[str, Any]] = []
        self.playlist_name: str | None = None
        self.playlist_url: str | None = None
        self.position_sec: float = 0.0
        self.position_updated_at: datetime.datetime | None = None
        self.volume: int = 50
        self.shuffle: bool = False
        self.repeat_mode: str = "off"
        self.autoplay: bool = False
        self.last_error: str | None = None
        self.last_error_at: datetime.datetime | None = None

        self._play_generation: int = 0
        self._prefetch_task: asyncio.Task | None = None

    def current_position(self, now: datetime.datetime | None = None) -> float:
        pos = float(self.position_sec or 0.0)
        if self.status == "playing" and self.position_updated_at is not None:
            ref = now or datetime.datetime.now(datetime.timezone.utc)
            elapsed = max(0.0, (ref - self.position_updated_at).total_seconds())
            pos += elapsed
        duration = float((self.current_track or {}).get("duration") or 0)
        if duration > 0:
            pos = min(duration, pos)
        return pos

    def to_state_dict(self, vc: Any = None) -> dict[str, Any]:
        connected = bool(vc and getattr(vc, "is_connected", lambda: False)())
        channel = getattr(vc, "channel", None) if connected else None
        return {
            "connected": connected,
            "channel_id": int(channel.id) if channel is not None else None,
            "channel_name": str(channel.name) if channel is not None else None,
            "status": self.status,
            "current_track": self.current_track,
            "queue": list(self.queue),
            "history": list(self.history[-MAX_HISTORY:]),
            "playlist_name": self.playlist_name,
            "playlist_url": self.playlist_url,
            "position_sec": self.current_position(),
            "position_updated_at": self.position_updated_at,
            "volume": self.volume,
            "shuffle": self.shuffle,
            "repeat_mode": self.repeat_mode,
            "autoplay": self.autoplay,
            "last_error": self.last_error,
            "last_error_at": self.last_error_at,
        }

    def _set_error(self, message: str) -> None:
        self.last_error = message[:300]
        self.last_error_at = datetime.datetime.now(datetime.timezone.utc)

    def _clear_error(self) -> None:
        self.last_error = None
        self.last_error_at = None

    def _push_history(self, track: dict[str, Any] | None) -> None:
        if not track:
            return
        self.history.append(dict(track))
        if len(self.history) > MAX_HISTORY:
            self.history = self.history[-MAX_HISTORY:]

    def _cancel_prefetch(self) -> None:
        if self._prefetch_task and not self._prefetch_task.done():
            self._prefetch_task.cancel()
        self._prefetch_task = None

    def _schedule_prefetch(self) -> None:
        self._cancel_prefetch()
        if not self.queue:
            return
        next_track = self.queue[0]

        async def _prefetch():
            try:
                await self._stream_resolver(next_track)
            except Exception:
                pass

        try:
            running_loop = asyncio.get_running_loop()
            self._prefetch_task = running_loop.create_task(_prefetch())
        except RuntimeError:
            pass

    def _stop_vc_silently(self, vc: Any) -> None:
        """世代番号を進めてから vc.stop() を呼び、古い after による二重曲送りを防ぐ。"""
        self._play_generation += 1
        if vc and (vc.is_playing() or vc.is_paused()):
            try:
                vc.stop()
            except Exception:
                pass

    async def _start_playback(self, vc: Any, track: dict[str, Any], start_sec: float = 0.0, keep_paused: bool = False) -> None:
        self._stop_vc_silently(vc)
        gen = self._play_generation
        self.current_track = track
        self.status = "loading"
        self.position_sec = max(0.0, float(start_sec))
        self.position_updated_at = datetime.datetime.now(datetime.timezone.utc)

        if not vc or not vc.is_connected():
            self.status = "error"
            self._set_error("BotがVCに接続されていません")
            return

        resolved: dict[str, Any] | None = None
        last_exc: Exception | None = None
        for attempt in range(2):
            try:
                if attempt == 1:
                    extractors.clear_stream_cache(extractors._track_cache_key(track))
                resolved = await self._stream_resolver(track)
                break
            except Exception as e:
                last_exc = e
        if resolved is None:
            self.status = "error"
            self._set_error(f"再生できませんでした: {last_exc}")
            return

        if gen != self._play_generation:
            return

        if resolved.get("youtube_id"):
            track["youtube_id"] = resolved["youtube_id"]
        if resolved.get("duration") and not track.get("duration"):
            track["duration"] = int(resolved["duration"])
        if resolved.get("artwork_url") and not track.get("artwork_url"):
            track["artwork_url"] = resolved["artwork_url"]

        before_options = FFMPEG_BASE_BEFORE_OPTIONS
        if start_sec > 0:
            before_options = f"{before_options} -ss {start_sec:.2f}"

        source = self._audio_factory(resolved["stream_url"], before_options, FFMPEG_OPTIONS, self.volume / 100.0)

        def _after(err):
            if gen != self._play_generation:
                return
            loop = self.loop
            if loop is not None and not loop.is_closed():
                asyncio.run_coroutine_threadsafe(self.handle_track_finished(vc, gen), loop)

        vc.play(source, after=_after)
        self._clear_error()
        self.position_sec = max(0.0, float(start_sec))
        self.position_updated_at = datetime.datetime.now(datetime.timezone.utc)
        if keep_paused:
            vc.pause()
            self.status = "paused"
        else:
            self.status = "playing"
            self._schedule_prefetch()

    async def load_tracks(
        self,
        vc: Any,
        tracks: list[dict[str, Any]],
        playlist_name: str | None,
        playlist_url: str | None,
        mode: str = "replace",
    ) -> int:
        if not tracks:
            raise ValueError("読み込める曲がありませんでした")
        if mode == "replace":
            self.playlist_name = playlist_name
            self.playlist_url = playlist_url
            normalized = []
            for idx, t in enumerate(tracks):
                item = dict(t)
                item["orig_index"] = idx
                normalized.append(item)
            first, rest = normalized[0], normalized[1:]
            if self.shuffle:
                random.shuffle(rest)
            self.queue = rest
            await self._start_playback(vc, first, start_sec=0.0)
            return len(normalized)

        base_idx = max((int(t.get("orig_index", 0)) for t in self.queue), default=-1) + 1
        normalized = []
        for offset, t in enumerate(tracks):
            item = dict(t)
            item["orig_index"] = base_idx + offset
            normalized.append(item)

        if mode == "play_next":
            self.queue = normalized + self.queue
        else:
            self.queue.extend(normalized)

        if self.current_track is None:
            first = self.queue.pop(0)
            self.playlist_name = self.playlist_name or playlist_name
            self.playlist_url = self.playlist_url or playlist_url
            await self._start_playback(vc, first, start_sec=0.0)
        else:
            self._schedule_prefetch()
        return len(normalized)

    async def handle_track_finished(self, vc: Any, generation: int) -> None:
        if generation != self._play_generation:
            return
        finished = self.current_track
        if self.repeat_mode == "one" and finished is not None:
            await self._start_playback(vc, dict(finished), start_sec=0.0)
            await self._notify()
            return

        if finished is not None:
            self._push_history(finished)
            if self.repeat_mode == "all":
                self.queue.append(dict(finished))

        if not self.queue and self.autoplay and finished and finished.get("youtube_id"):
            exclude = {finished["youtube_id"]}
            exclude.update(t["youtube_id"] for t in self.history if t.get("youtube_id"))
            try:
                related = await self._autoplay_fetcher(finished["youtube_id"], exclude, 3)
                self.queue.extend(related)
            except Exception:
                pass

        if self.queue:
            nxt = self.queue.pop(0)
            await self._start_playback(vc, nxt, start_sec=0.0)
        else:
            self.current_track = None
            self.status = "idle"
            self.position_sec = 0.0
            self.position_updated_at = None
        await self._notify()

    async def _notify(self) -> None:
        if self._on_state_change:
            try:
                await self._on_state_change()
            except Exception:
                pass

    def pause(self, vc: Any) -> None:
        if vc and vc.is_playing():
            self.position_sec = self.current_position()
            self.position_updated_at = datetime.datetime.now(datetime.timezone.utc)
            vc.pause()
            self.status = "paused"

    def play(self, vc: Any) -> None:
        if vc and vc.is_paused():
            self.position_updated_at = datetime.datetime.now(datetime.timezone.utc)
            vc.resume()
            self.status = "playing"

    async def toggle_pause(self, vc: Any) -> None:
        if vc and vc.is_playing():
            self.pause(vc)
        elif vc and vc.is_paused():
            self.play(vc)
        elif self.current_track is not None:
            await self._start_playback(vc, self.current_track, start_sec=self.position_sec)
        elif self.queue:
            nxt = self.queue.pop(0)
            await self._start_playback(vc, nxt, start_sec=0.0)

    async def next_track(self, vc: Any) -> None:
        current = self.current_track
        if current is not None:
            self._push_history(current)
            if self.repeat_mode == "all":
                self.queue.append(dict(current))
        if not self.queue and self.autoplay and current and current.get("youtube_id"):
            exclude = {current["youtube_id"]}
            exclude.update(t["youtube_id"] for t in self.history if t.get("youtube_id"))
            try:
                self.queue.extend(await self._autoplay_fetcher(current["youtube_id"], exclude, 3))
            except Exception:
                pass
        if self.queue:
            nxt = self.queue.pop(0)
            await self._start_playback(vc, nxt, start_sec=0.0)
        else:
            await self.stop(vc)

    async def prev_track(self, vc: Any) -> None:
        if not self.current_track and not self.history:
            return
        if self.current_track and (self.current_position() > PREV_RESTART_THRESHOLD_SEC or not self.history):
            await self.seek(vc, 0.0)
            return
        prev = self.history.pop()
        if self.current_track:
            self.queue.insert(0, dict(self.current_track))
        await self._start_playback(vc, prev, start_sec=0.0)

    async def seek(self, vc: Any, target_sec: float) -> None:
        if not self.current_track:
            return
        duration = float(self.current_track.get("duration") or 0)
        clamped = max(0.0, float(target_sec))
        if duration > 0:
            clamped = min(duration, clamped)
        was_paused = self.status == "paused"
        await self._start_playback(vc, self.current_track, start_sec=clamped, keep_paused=was_paused)

    def set_volume(self, vc: Any, vol: int) -> None:
        self.volume = min(100, max(0, int(round(vol))))
        src = getattr(vc, "source", None) if vc else None
        if src is not None and hasattr(src, "volume"):
            src.volume = self.volume / 100.0

    def set_shuffle(self, enabled: bool | None = None) -> None:
        target = (not self.shuffle) if enabled is None else bool(enabled)
        self.shuffle = target
        if target:
            random.shuffle(self.queue)
        else:
            self.queue.sort(key=lambda t: int(t.get("orig_index", 0)))

    def cycle_repeat(self, mode: str | None = None) -> None:
        if mode in {"off", "all", "one"}:
            self.repeat_mode = mode
            return
        order = ["off", "all", "one"]
        idx = order.index(self.repeat_mode) if self.repeat_mode in order else 0
        self.repeat_mode = order[(idx + 1) % len(order)]

    def set_autoplay(self, enabled: bool | None = None) -> None:
        self.autoplay = (not self.autoplay) if enabled is None else bool(enabled)

    async def jump_to(self, vc: Any, track_id: str) -> bool:
        idx = next((i for i, t in enumerate(self.queue) if t.get("id") == track_id), -1)
        if idx < 0:
            return False
        if self.current_track:
            self._push_history(self.current_track)
        target = self.queue[idx]
        self.queue = self.queue[idx + 1 :]
        await self._start_playback(vc, target, start_sec=0.0)
        return True

    def remove_track(self, track_id: str) -> bool:
        before = len(self.queue)
        self.queue = [t for t in self.queue if t.get("id") != track_id]
        return len(self.queue) < before

    def reorder_queue(self, from_idx: int, to_idx: int) -> bool:
        if not (0 <= from_idx < len(self.queue) and 0 <= to_idx < len(self.queue)):
            return False
        item = self.queue.pop(from_idx)
        self.queue.insert(to_idx, item)
        return True

    def clear_queue(self) -> None:
        self.queue.clear()

    async def stop(self, vc: Any) -> None:
        self._cancel_prefetch()
        self._stop_vc_silently(vc)
        self.current_track = None
        self.queue.clear()
        self.playlist_name = None
        self.playlist_url = None
        self.position_sec = 0.0
        self.position_updated_at = None
        self.status = "idle"
        self._clear_error()

    def reset_on_disconnect(self) -> None:
        self._cancel_prefetch()
        self._play_generation += 1
        self.current_track = None
        self.queue.clear()
        self.playlist_name = None
        self.playlist_url = None
        self.position_sec = 0.0
        self.position_updated_at = None
        self.status = "idle"
