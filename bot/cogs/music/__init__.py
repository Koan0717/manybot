"""アクティビティ連携の音楽再生 Cog（YouTube / Apple Music 対応）。"""
from __future__ import annotations

import asyncio
import time
from typing import Any

import discord
from discord.ext import commands, tasks

import database

from . import access, extractors, player, store

DEFAULT_AUTO_LEAVE_SECONDS = 180.0
ACTIVE_IDLE_WINDOW_SECONDS = 60.0
SETTINGS_RELOAD_THROTTLE_SECONDS = 3.0


class Music(commands.Cog):
    def __init__(
        self,
        bot,
        *,
        start_tasks: bool = True,
        auto_leave_seconds: float = DEFAULT_AUTO_LEAVE_SECONDS,
    ):
        self.bot = bot
        self.auto_leave_seconds = auto_leave_seconds
        self.players: dict[int, player.GuildMusicPlayer] = {}
        self._auto_leave_tasks: dict[int, asyncio.Task] = {}
        self._last_settings_reload: dict[int, float] = {}
        self._last_activity_monotonic: float = 0.0
        self._poll_tick: int = 0

        if start_tasks:
            self.poll_commands.start()
            self.cleanup_commands.start()

    def cog_unload(self) -> None:
        if self.poll_commands.is_running():
            self.poll_commands.cancel()
        if self.cleanup_commands.is_running():
            self.cleanup_commands.cancel()
        for task in self._auto_leave_tasks.values():
            if not task.done():
                task.cancel()
        self._auto_leave_tasks.clear()

    def get_player(self, guild_id: int) -> player.GuildMusicPlayer:
        pl = self.players.get(guild_id)
        if pl is None:
            loop = getattr(self.bot, "loop", None)

            async def _persist(gid=guild_id):
                await self._save_guild_state(gid)

            pl = player.GuildMusicPlayer(guild_id, loop=loop, on_state_change=_persist)
            self.players[guild_id] = pl
        elif pl.loop is None and getattr(self.bot, "loop", None) is not None:
            pl.loop = self.bot.loop
        return pl

    def _get_guild_vc(self, guild):
        return getattr(guild, "voice_client", None)

    async def _save_guild_state(self, guild_id: int) -> None:
        guild = self.bot.get_guild(guild_id) if hasattr(self.bot, "get_guild") else None
        vc = self._get_guild_vc(guild) if guild is not None else None
        pl = self.get_player(guild_id)
        await store.save_state(guild_id, pl.to_state_dict(vc))

    def _has_active_connection(self) -> bool:
        for guild in getattr(self.bot, "guilds", []):
            vc = self._get_guild_vc(guild)
            if vc and vc.is_connected():
                return True
        return False

    @tasks.loop(seconds=0.4)
    async def poll_commands(self) -> None:
        self._poll_tick += 1
        now = time.monotonic()
        is_active = self._has_active_connection() or (now - self._last_activity_monotonic) < ACTIVE_IDLE_WINDOW_SECONDS
        if not is_active and (self._poll_tick % 4 != 0):
            return

        guild_ids = [g.id for g in getattr(self.bot, "guilds", [])]
        if not guild_ids:
            return
        try:
            pools = await database.get_all_configured_pools()
        except Exception as e:
            print(f"[MUSIC] Failed to list DB pools: {e}")
            return

        for pool in pools:
            try:
                commands_list = await store.claim_pending_commands(pool, guild_ids, limit=5)
            except Exception as e:
                print(f"[MUSIC] Command poll error: {e}")
                continue
            for cmd in commands_list:
                self._last_activity_monotonic = time.monotonic()
                guild = self.bot.get_guild(cmd["guild_id"])
                if guild is None:
                    await store.finish_command(cmd["guild_id"], cmd["id"], "error", {"error": "サーバーが見つかりませんでした"})
                    continue
                await self._execute_command(guild, cmd)

    @poll_commands.before_loop
    async def before_poll_commands(self) -> None:
        await self.bot.wait_until_ready()
        guild_ids = [g.id for g in getattr(self.bot, "guilds", [])]
        try:
            pools = await database.get_all_configured_pools()
            for pool in pools:
                await store.ensure_schema_on_pool(pool)
                await store.reset_stale_states(pool, guild_ids)
        except Exception as e:
            print(f"[MUSIC] Failed to initialize music schema/state: {e}")

    @tasks.loop(minutes=15)
    async def cleanup_commands(self) -> None:
        try:
            pools = await database.get_all_configured_pools()
            for pool in pools:
                await store.cleanup_old_commands(pool, older_than_minutes=60)
        except Exception as e:
            print(f"[MUSIC] Cleanup error: {e}")

    @cleanup_commands.before_loop
    async def before_cleanup_commands(self) -> None:
        await self.bot.wait_until_ready()

    async def _check_access_with_reload(self, guild, user_id: int) -> bool:
        if access.is_music_allowed(self.bot, guild, user_id):
            return True
        now = time.monotonic()
        last = self._last_settings_reload.get(guild.id, 0.0)
        if now - last < SETTINGS_RELOAD_THROTTLE_SECONDS:
            return False
        self._last_settings_reload[guild.id] = now
        try:
            self.bot.bot_settings = await database.load_settings()
        except Exception as e:
            print(f"[MUSIC] Failed to reload bot_settings: {e}")
            return False
        return access.is_music_allowed(self.bot, guild, user_id)

    def _resolve_target_channel(self, guild, user_id: int, payload: dict[str, Any]):
        member = guild.get_member(user_id) if hasattr(guild, "get_member") else None
        voice_state = getattr(member, "voice", None) if member is not None else None
        if voice_state is not None and getattr(voice_state, "channel", None) is not None:
            return voice_state.channel
        raw_ch_id = payload.get("channel_id")
        if raw_ch_id and str(raw_ch_id).isdigit():
            ch = guild.get_channel(int(raw_ch_id))
            if ch is not None and hasattr(ch, "connect"):
                return ch
        return None

    async def _join_voice(self, guild, user_id: int, payload: dict[str, Any]) -> tuple[dict[str, Any], Any]:
        target = self._resolve_target_channel(guild, user_id, payload)
        if target is None:
            raise ValueError("先にVCへ参加してから「Bot加入」を押してください")

        me = getattr(guild, "me", None)
        if me is not None and hasattr(target, "permissions_for"):
            perms = target.permissions_for(me)
            if not getattr(perms, "connect", True):
                raise ValueError(f"「{target.name}」への接続権限がありません")
            if not getattr(perms, "speak", True):
                raise ValueError(f"「{target.name}」での発言権限がありません")

        vc = self._get_guild_vc(guild)
        force_move = bool(payload.get("force_move"))
        if vc is not None and vc.is_connected():
            if vc.channel.id == target.id:
                return {"joined": True, "channel_id": str(target.id), "channel_name": target.name}, vc
            if not force_move:
                return {"needs_move_confirm": True, "current_channel_name": vc.channel.name}, vc
            await vc.move_to(target)
        else:
            connected_vc = await target.connect(reconnect=True)
            if not isinstance(guild, discord.Guild):
                try:
                    guild.voice_client = connected_vc
                except AttributeError:
                    pass
            vc = self._get_guild_vc(guild) or connected_vc

        if isinstance(target, discord.StageChannel) and me is not None and hasattr(me, "edit"):
            try:
                await me.edit(suppress=False)
            except Exception:
                pass

        self._cancel_auto_leave(guild.id)
        return {"joined": True, "channel_id": str(target.id), "channel_name": target.name}, vc

    async def _execute_command(self, guild, cmd: dict[str, Any]) -> None:
        cmd_id = cmd["id"]
        user_id = cmd["user_id"]
        action = cmd["action"]
        payload = cmd.get("payload") or {}
        pl = self.get_player(guild.id)

        try:
            allowed = await self._check_access_with_reload(guild, user_id)
            if not allowed:
                await store.finish_command(guild.id, cmd_id, "error", {"error": "音楽プレイヤーを操作する権限がありません"})
                return

            if action == "join":
                result, vc = await self._join_voice(guild, user_id, payload)
                await store.save_state(guild.id, pl.to_state_dict(vc))
                await store.finish_command(guild.id, cmd_id, "done", result)
                return

            if action == "leave":
                vc = self._get_guild_vc(guild)
                self._cancel_auto_leave(guild.id)
                await pl.stop(vc)
                if vc is not None and vc.is_connected():
                    await vc.disconnect(force=False)
                await store.save_state(guild.id, pl.to_state_dict(None))
                await store.finish_command(guild.id, cmd_id, "done", {"left": True})
                return

            if action == "load":
                vc = self._get_guild_vc(guild)
                if (vc is None or not vc.is_connected()) and payload.get("auto_join", True):
                    join_res, vc = await self._join_voice(guild, user_id, payload)
                    if join_res.get("needs_move_confirm"):
                        await store.save_state(guild.id, pl.to_state_dict(vc))
                        await store.finish_command(guild.id, cmd_id, "done", join_res)
                        return
                elif vc is None or not vc.is_connected():
                    raise ValueError("先に「Bot加入」を押してVCへ参加させてください")

                raw_url = str(payload.get("url") or "")
                mode = str(payload.get("mode") or "replace")
                override_name = str(payload.get("playlist_name") or "").strip() or None
                norm_url, source = extractors.validate_music_url(raw_url)

                pl.status = "loading"
                await store.save_state(guild.id, pl.to_state_dict(vc))

                if source == "apple_music":
                    fetched_name, tracks = await extractors.fetch_apple_music(norm_url)
                else:
                    fetched_name, tracks = await extractors.fetch_youtube_playlist_async(norm_url)

                for t in tracks:
                    t["requested_by"] = str(user_id)

                playlist_name = override_name or fetched_name
                added = await pl.load_tracks(vc, tracks, playlist_name, norm_url, mode=mode)
                await store.save_state(guild.id, pl.to_state_dict(vc))
                await store.finish_command(
                    guild.id,
                    cmd_id,
                    "done",
                    {"added_count": added, "playlist_name": playlist_name},
                )
                return

            vc = self._get_guild_vc(guild)
            if action == "play":
                pl.play(vc)
            elif action == "pause":
                pl.pause(vc)
            elif action == "toggle_pause":
                await pl.toggle_pause(vc)
            elif action == "next":
                await pl.next_track(vc)
            elif action == "prev":
                await pl.prev_track(vc)
            elif action == "seek":
                await pl.seek(vc, float(payload.get("position_sec", 0.0)))
            elif action == "volume":
                pl.set_volume(vc, int(payload.get("volume", 50)))
            elif action == "shuffle":
                pl.set_shuffle(payload.get("enabled"))
            elif action == "repeat":
                pl.cycle_repeat(payload.get("mode"))
            elif action == "autoplay":
                pl.set_autoplay(payload.get("enabled"))
            elif action == "jump":
                ok = await pl.jump_to(vc, str(payload.get("track_id") or ""))
                if not ok:
                    raise ValueError("指定された曲がキューに見つかりませんでした")
            elif action == "remove":
                ok = pl.remove_track(str(payload.get("track_id") or ""))
                if not ok:
                    raise ValueError("指定された曲がキューに見つかりませんでした")
            elif action == "reorder":
                ok = pl.reorder_queue(int(payload.get("from_index", -1)), int(payload.get("to_index", -1)))
                if not ok:
                    raise ValueError("並べ替えの位置が不正です")
            elif action == "clear_queue":
                pl.clear_queue()
            elif action == "stop":
                await pl.stop(vc)
            else:
                raise ValueError("未対応の操作です")

            await store.save_state(guild.id, pl.to_state_dict(vc))
            await store.finish_command(guild.id, cmd_id, "done", {"ok": True})
        except Exception as e:
            vc = self._get_guild_vc(guild)
            pl.last_error = str(e)[:300]
            try:
                await store.save_state(guild.id, pl.to_state_dict(vc))
            except Exception:
                pass
            await store.finish_command(guild.id, cmd_id, "error", {"error": str(e)[:300]})

    def _cancel_auto_leave(self, guild_id: int) -> None:
        task = self._auto_leave_tasks.pop(guild_id, None)
        if task and not task.done():
            task.cancel()

    def _schedule_auto_leave(self, guild) -> None:
        self._cancel_auto_leave(guild.id)

        async def _leave_later():
            try:
                await asyncio.sleep(self.auto_leave_seconds)
                vc = self._get_guild_vc(guild)
                if not vc or not vc.is_connected():
                    return
                humans = [m for m in getattr(vc.channel, "members", []) if not getattr(m, "bot", False)]
                if humans:
                    return
                pl = self.get_player(guild.id)
                await pl.stop(vc)
                await vc.disconnect(force=False)
                await store.save_state(guild.id, pl.to_state_dict(None))
            except asyncio.CancelledError:
                pass
            except Exception as e:
                print(f"[MUSIC] Auto-leave error for guild {guild.id}: {e}")
            finally:
                self._auto_leave_tasks.pop(guild.id, None)

        self._auto_leave_tasks[guild.id] = asyncio.create_task(_leave_later())

    @commands.Cog.listener()
    async def on_voice_state_update(self, member, before, after) -> None:
        before_ch = getattr(before, "channel", None)
        after_ch = getattr(after, "channel", None)
        before_ch_id = getattr(before_ch, "id", None)
        after_ch_id = getattr(after_ch, "id", None)

        guild = getattr(member, "guild", None) or getattr(before_ch, "guild", None)
        if guild is None:
            # テスト等で member.guild が省かれている場合、所属 guild を探す
            guild = next(
                (
                    g
                    for g in getattr(self.bot, "guilds", [])
                    if getattr(g, "me", None) is member
                    or (
                        getattr(g, "voice_client", None)
                        and getattr(getattr(g.voice_client, "channel", None), "id", None) in (before_ch_id, after_ch_id)
                        and getattr(getattr(g.voice_client, "channel", None), "id", None) is not None
                    )
                ),
                None,
            )
        if guild is None:
            return

        bot_user = getattr(self.bot, "user", None)
        if bot_user is not None and member.id == bot_user.id:
            pl = self.get_player(guild.id)
            if after_ch is None:
                self._cancel_auto_leave(guild.id)
                pl.reset_on_disconnect()
                await store.save_state(guild.id, pl.to_state_dict(None))
            elif before_ch_id != after_ch_id:
                vc = self._get_guild_vc(guild)
                await store.save_state(guild.id, pl.to_state_dict(vc))
            return

        vc = self._get_guild_vc(guild)
        if not vc or not vc.is_connected():
            return
        bot_ch = vc.channel
        bot_ch_id = getattr(bot_ch, "id", None)
        if bot_ch_id is not None and bot_ch_id in (before_ch_id, after_ch_id):
            ref_ch = before_ch if before_ch_id == bot_ch_id else after_ch
            members = getattr(bot_ch, "members", None)
            if members is None:
                members = getattr(ref_ch, "members", [])
            humans = [m for m in members if not getattr(m, "bot", False)]
            if not humans:
                self._schedule_auto_leave(guild)
            else:
                self._cancel_auto_leave(guild.id)


async def setup(bot):
    await bot.add_cog(Music(bot))
