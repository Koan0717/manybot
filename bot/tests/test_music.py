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


# ───────────── Task 7: Cog / access / VC 制御テスト ─────────────


def _make_guild_member(user_id, role_ids=(), voice_channel=None, is_bot=False):
    roles = [types.SimpleNamespace(id=r) for r in role_ids]
    voice = types.SimpleNamespace(channel=voice_channel) if voice_channel is not None else None
    return types.SimpleNamespace(id=user_id, roles=roles, voice=voice, bot=is_bot, edit=None)


def _make_vc_channel(channel_id, name, perms_connect=True, perms_speak=True, members=()):
    class _Chan:
        def __init__(self):
            self.id = channel_id
            self.name = name
            self.members = list(members)

        def permissions_for(self, _member):
            return types.SimpleNamespace(connect=perms_connect, speak=perms_speak)

        async def connect(self, reconnect=True):
            return FakeVoiceClient(channel_id=self.id, channel_name=self.name)

    return _Chan()


def test_access_miss_reloads_settings_once(monkeypatch):
    import discord
    import database
    from cogs.music import Music, access, store

    reloads = []
    saved = []

    async def fake_load_settings():
        reloads.append(1)
        return {55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": ["100"], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}}

    async def fake_save_state(_guild_id, state):
        saved.append(state)

    async def fake_finish(_guild_id, _cmd_id, status, result):
        saved.append((status, result))

    monkeypatch.setattr(database, "load_settings", fake_load_settings)
    monkeypatch.setattr(store, "save_state", fake_save_state)
    monkeypatch.setattr(store, "finish_command", fake_finish)

    vc_chan = _make_vc_channel(200, "イベント会場")
    member_ok = _make_guild_member(100, voice_channel=vc_chan)
    member_ng = _make_guild_member(999, voice_channel=vc_chan)
    me = types.SimpleNamespace(id=1, edit=None)
    guild = types.SimpleNamespace(
        id=55,
        name="テスト鯖",
        me=me,
        voice_client=None,
        get_member=lambda uid: member_ok if uid == 100 else (member_ng if uid == 999 else None),
        get_channel=lambda cid: vc_chan if cid == 200 else None,
    )
    bot = types.SimpleNamespace(
        bot_settings={55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": [], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}},
        user=me,
        guilds=[guild],
        get_guild=lambda gid: guild if gid == 55 else None,
        loop=None,
    )

    cog = Music(bot, start_tasks=False)
    # キャッシュ未更新でも再読込1回で許可される
    run(cog._execute_command(guild, {"id": 1, "user_id": 100, "action": "join", "payload": {}}))
    assert len(reloads) == 1
    assert access.is_music_allowed(bot, guild, 100) is True
    assert ("done", {"joined": True, "channel_id": "200", "channel_name": "イベント会場"}) in saved

    # 本当に許可外のユーザーは拒否される
    saved.clear()
    cog._last_settings_reload.clear()
    run(cog._execute_command(guild, {"id": 2, "user_id": 999, "action": "play", "payload": {}}))
    assert saved and saved[-1][0] == "error"
    assert "権限" in saved[-1][1]["error"]


def test_join_requires_move_confirm_when_in_other_vc_and_moves_with_force(monkeypatch):
    import database
    from cogs.music import Music, store

    finished = []
    monkeypatch.setattr(store, "save_state", lambda *a, **kw: asyncio.sleep(0))

    async def fake_finish(_gid, _cid, status, result):
        finished.append((status, result))

    monkeypatch.setattr(store, "finish_command", fake_finish)

    other_vc = FakeVoiceClient(channel_id=101, channel_name="雑談VC")
    target_vc = _make_vc_channel(200, "イベント会場")
    member = _make_guild_member(100, voice_channel=target_vc)
    me = types.SimpleNamespace(id=1, edit=None)
    guild = types.SimpleNamespace(
        id=55,
        name="テスト鯖",
        me=me,
        voice_client=other_vc,
        get_member=lambda uid: member if uid == 100 else None,
        get_channel=lambda cid: target_vc if cid == 200 else None,
    )
    bot = types.SimpleNamespace(
        bot_settings={55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": ["100"], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}},
        user=me,
        guilds=[guild],
        get_guild=lambda gid: guild if gid == 55 else None,
    )
    cog = Music(bot, start_tasks=False)

    run(cog._execute_command(guild, {"id": 1, "user_id": 100, "action": "join", "payload": {}}))
    assert finished[-1] == ("done", {"needs_move_confirm": True, "current_channel_name": "雑談VC"})
    assert other_vc.move_calls == []

    run(cog._execute_command(guild, {"id": 2, "user_id": 100, "action": "join", "payload": {"force_move": True}}))
    assert other_vc.move_calls == [target_vc]
    assert finished[-1][0] == "done" and finished[-1][1]["joined"] is True


def test_join_errors_when_user_not_in_vc(monkeypatch):
    from cogs.music import Music, store

    finished = []
    monkeypatch.setattr(store, "save_state", lambda *a, **kw: asyncio.sleep(0))

    async def fake_finish(_gid, _cid, status, result):
        finished.append((status, result))

    monkeypatch.setattr(store, "finish_command", fake_finish)

    member = _make_guild_member(100, voice_channel=None)
    me = types.SimpleNamespace(id=1, edit=None)
    guild = types.SimpleNamespace(
        id=55,
        me=me,
        voice_client=None,
        get_member=lambda uid: member if uid == 100 else None,
        get_channel=lambda _cid: None,
    )
    bot = types.SimpleNamespace(
        bot_settings={55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": ["100"], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}},
        user=me,
        guilds=[guild],
        get_guild=lambda gid: guild if gid == 55 else None,
    )
    cog = Music(bot, start_tasks=False)
    run(cog._execute_command(guild, {"id": 1, "user_id": 100, "action": "join", "payload": {}}))
    assert finished[-1][0] == "error"
    assert "VC" in finished[-1][1]["error"]


def test_voice_state_disconnect_and_auto_leave_timer(monkeypatch):
    from cogs.music import Music, store

    saved = []

    async def fake_save_state(_gid, state):
        saved.append(state)

    monkeypatch.setattr(store, "save_state", fake_save_state)

    async def scenario():
        me_member = _make_guild_member(1, is_bot=True)
        human = _make_guild_member(100, is_bot=False)
        vc_chan = _make_vc_channel(200, "イベント会場", members=[me_member])
        vc = FakeVoiceClient(channel_id=200, channel_name="イベント会場")
        guild = types.SimpleNamespace(id=55, me=me_member, voice_client=vc)
        bot = types.SimpleNamespace(bot_settings={}, user=me_member, guilds=[guild])

        cog = Music(bot, start_tasks=False, auto_leave_seconds=0.05)
        pl = cog.get_player(55)
        pl.current_track = make_track(0)
        pl.queue = [make_track(1)]

        # 人間がいなくなると自動退出タスクが動いて切断・初期化される
        await cog.on_voice_state_update(human, types.SimpleNamespace(channel=vc_chan), types.SimpleNamespace(channel=None))
        await asyncio.sleep(0.1)
        assert vc.disconnect_calls == 1
        assert pl.current_track is None

        # 人間が入室すると予約済みタスクはキャンセルされる
        vc2 = FakeVoiceClient(channel_id=200, channel_name="イベント会場")
        guild.voice_client = vc2
        await cog.on_voice_state_update(human, types.SimpleNamespace(channel=vc_chan), types.SimpleNamespace(channel=None))
        vc_chan.members.append(human)
        await cog.on_voice_state_update(human, types.SimpleNamespace(channel=None), types.SimpleNamespace(channel=vc_chan))
        await asyncio.sleep(0.1)
        assert vc2.disconnect_calls == 0

        # Bot自身が切断されたら即座にリセット
        pl.current_track = make_track(0)
        await cog.on_voice_state_update(me_member, types.SimpleNamespace(channel=vc_chan), types.SimpleNamespace(channel=None))
        assert pl.current_track is None
        assert saved

    run(scenario())


def test_music_cog_registers_expected_listeners():
    import discord
    from discord.ext import commands

    async def scenario():
        bot = commands.Bot(command_prefix="!", intents=discord.Intents.none())
        await bot.load_extension("cogs.music")
        try:
            cog = bot.cogs["Music"]
            listeners = sorted(f"{ev}:{fn.__name__}" for ev, fn in cog.get_listeners())
            assert listeners == ["on_voice_state_update:on_voice_state_update"]
        finally:
            await bot.unload_extension("cogs.music")

    run(scenario())


def test_join_works_with_readonly_voice_client_property(monkeypatch):
    from cogs.music import Music, store

    saved_states = []
    finished = []

    async def fake_save_state(_gid, state):
        saved_states.append(state)

    async def fake_finish(_gid, _cid, status, result):
        finished.append((status, result))

    monkeypatch.setattr(store, "save_state", fake_save_state)
    monkeypatch.setattr(store, "finish_command", fake_finish)

    class _ReadOnlyGuild:
        def __init__(self, member, chan):
            self.id = 55
            self.name = "テスト鯖"
            self.me = types.SimpleNamespace(id=1, edit=None)
            self._vc = None
            self._member = member
            self._chan = chan

        @property
        def voice_client(self):
            return self._vc

        def get_member(self, uid):
            return self._member if uid == self._member.id else None

        def get_channel(self, cid):
            return self._chan if cid == self._chan.id else None

    class _ConnectingChan:
        def __init__(self, guild_ref):
            self.id = 200
            self.name = "イベント会場"
            self.members = []
            self._guild_ref = guild_ref

        def permissions_for(self, _m):
            return types.SimpleNamespace(connect=True, speak=True)

        async def connect(self, reconnect=True):
            vc = FakeVoiceClient(channel_id=self.id, channel_name=self.name)
            self._guild_ref[0]._vc = vc
            return vc

    g_ref = []
    chan = _ConnectingChan(g_ref)
    member = _make_guild_member(100, voice_channel=chan)
    guild = _ReadOnlyGuild(member, chan)
    g_ref.append(guild)

    bot = types.SimpleNamespace(
        bot_settings={55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": ["100"], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}},
        user=guild.me,
        guilds=[guild],
        get_guild=lambda gid: guild if gid == 55 else None,
        loop=None,
    )
    cog = Music(bot, start_tasks=False)
    run(cog._execute_command(guild, {"id": 1, "user_id": 100, "action": "join", "payload": {}}))

    assert finished[-1] == ("done", {"joined": True, "channel_id": "200", "channel_name": "イベント会場"})
    assert saved_states[-1]["connected"] is True
    assert saved_states[-1]["channel_name"] == "イベント会場"


def test_load_command_executes_youtube_and_apple_async(monkeypatch):
    from cogs.music import Music, extractors, store

    finished = []
    monkeypatch.setattr(store, "save_state", lambda *a, **kw: asyncio.sleep(0))

    async def fake_finish(_gid, _cid, status, result):
        finished.append((status, result))

    async def fake_yt(url):
        assert "youtube.com" in url
        return "YT List", [make_track(0, title="YT Song")]

    async def fake_apple(url):
        assert "music.apple.com" in url
        return "Apple List", [make_track(1, title="Apple Song", source="apple_music")]

    monkeypatch.setattr(store, "finish_command", fake_finish)
    monkeypatch.setattr(extractors, "fetch_youtube_playlist_async", fake_yt)
    monkeypatch.setattr(extractors, "fetch_apple_music", fake_apple)

    vc = FakeVoiceClient(channel_id=200, channel_name="イベント会場")
    me = types.SimpleNamespace(id=1, edit=None)
    guild = types.SimpleNamespace(id=55, name="テスト鯖", me=me, voice_client=vc, get_member=lambda _u: None, get_channel=lambda _c: None)
    bot = types.SimpleNamespace(
        bot_settings={55: {"ACTIVITY_MUSIC_ALLOWED_USER_IDS": ["100"], "ACTIVITY_MUSIC_ALLOWED_ROLE_IDS": []}},
        user=me,
        guilds=[guild],
        get_guild=lambda gid: guild if gid == 55 else None,
        loop=None,
    )
    cog = Music(bot, start_tasks=False)
    cog.players[55] = make_player()

    run(
        cog._execute_command(
            guild,
            {"id": 1, "user_id": 100, "action": "load", "payload": {"url": "https://www.youtube.com/playlist?list=PL1", "mode": "replace"}},
        )
    )
    assert finished[-1] == ("done", {"added_count": 1, "playlist_name": "YT List"})
    assert cog.get_player(55).current_track["title"] == "YT Song"

    run(
        cog._execute_command(
            guild,
            {"id": 2, "user_id": 100, "action": "load", "payload": {"url": "https://music.apple.com/jp/playlist/test/pl.1", "mode": "append"}},
        )
    )
    assert finished[-1] == ("done", {"added_count": 1, "playlist_name": "Apple List"})
    assert cog.get_player(55).queue[0]["title"] == "Apple Song"


