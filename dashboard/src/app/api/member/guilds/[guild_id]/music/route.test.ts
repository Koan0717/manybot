import { beforeEach, describe, expect, it, vi } from 'vitest';

const G = '555555555555555555';
const U1 = '100000000000000001';
const U2 = '100000000000000002';
const R1 = '200000000000000001';

const state = vi.hoisted(() => ({
  userId: '100000000000000001',
  roles: [] as string[],
  allowedUsers: [] as string[],
  allowedRoles: [] as string[],
  musicState: null as any,
  playlists: [] as any[],
  commands: [] as any[],
  nextCommandId: 1,
  nextPlaylistId: 1,
  heartbeatAt: new Date() as Date | null,
  autoResolve: null as null | ((cmd: any) => void),
}));

vi.mock('@/lib/memberAuth', () => ({
  jsonError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { 'Content-Type': 'application/json' } }),
  requireGuildMember: async (_req: Request, guildId: string) => ({
    ok: true,
    guildId,
    session: { role: 'member', discord_id: state.userId, username: 'tester' },
    member: { user: { id: state.userId, username: 'tester' }, roles: state.roles },
  }),
}));

vi.mock('@/lib/db', () => ({
  getPool: async () => ({
    query: async (sql: string, params: any[] = []) => {
      if (/^\s*CREATE\s+(TABLE|INDEX)/i.test(sql)) return { rows: [] };
      if (sql.includes('FROM bot_settings')) {
        return {
          rows: [
            { setting_key: 'ACTIVITY_MUSIC_ALLOWED_USER_IDS', setting_value: JSON.stringify(state.allowedUsers) },
            { setting_key: 'ACTIVITY_MUSIC_ALLOWED_ROLE_IDS', setting_value: JSON.stringify(state.allowedRoles) },
          ],
        };
      }
      if (sql.includes('FROM bot_heartbeat')) {
        return { rows: state.heartbeatAt ? [{ last_seen_at: state.heartbeatAt }] : [] };
      }
      if (sql.includes('FROM music_state')) {
        return { rows: state.musicState ? [state.musicState] : [] };
      }
      if (sql.startsWith('SELECT COUNT(*) FROM music_playlists')) {
        const [, scope, owner] = params;
        const count =
          scope === 'guild'
            ? state.playlists.filter((p) => p.scope === 'guild').length
            : state.playlists.filter((p) => p.scope === 'personal' && p.owner_user_id === owner).length;
        return { rows: [{ count: String(count) }] };
      }
      if (sql.trim().startsWith('SELECT * FROM music_playlists')) {
        const [, owner] = params;
        const rows = state.playlists.filter((p) => p.scope === 'guild' || p.owner_user_id === owner);
        return { rows };
      }
      if (sql.startsWith('INSERT INTO music_playlists')) {
        const [guild_id, owner_user_id, scope, name, url, source, artwork_url, track_count] = params;
        const row = {
          id: state.nextPlaylistId++,
          guild_id,
          owner_user_id,
          scope,
          name,
          url,
          source,
          artwork_url,
          track_count,
          created_at: new Date(),
          updated_at: new Date(),
        };
        state.playlists.push(row);
        return { rows: [row] };
      }
      if (sql.startsWith('DELETE FROM music_playlists')) {
        const [id, guild_id, owner_user_id] = params;
        const idx = state.playlists.findIndex(
          (p) => String(p.id) === String(id) && p.guild_id === guild_id && (p.scope === 'guild' || p.owner_user_id === owner_user_id)
        );
        if (idx === -1) return { rows: [] };
        const [deleted] = state.playlists.splice(idx, 1);
        return { rows: [deleted] };
      }
      if (sql.startsWith('INSERT INTO music_commands')) {
        const [guild_id, user_id, action, payload] = params;
        const cmd = {
          id: state.nextCommandId++,
          guild_id,
          user_id,
          action,
          payload: JSON.parse(payload),
          status: 'pending',
          result: null,
        };
        state.commands.push(cmd);
        state.autoResolve?.(cmd);
        return { rows: [{ id: cmd.id }] };
      }
      if (sql.includes('FROM music_commands WHERE id = $1')) {
        const cmd = state.commands.find((c) => c.id === params[0]);
        return { rows: cmd ? [{ status: cmd.status, result: cmd.result }] : [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  }),
}));

import { GET as getMusic } from './route';
import { POST as postCommand } from './command/route';
import { DELETE as deletePlaylist, GET as getPlaylists, POST as postPlaylist } from './playlists/route';

const ctx = { params: { guild_id: G } };
const makeReq = (method: string, path: string, body?: any) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

beforeEach(() => {
  state.userId = U1;
  state.roles = [];
  state.allowedUsers = [U1];
  state.allowedRoles = [R1];
  state.musicState = null;
  state.playlists = [];
  state.commands = [];
  state.nextCommandId = 1;
  state.nextPlaylistId = 1;
  state.heartbeatAt = new Date();
  state.autoResolve = null;
});

describe('GET /api/member/guilds/[guild_id]/music', () => {
  it('許可外ユーザーには allowed: false を返す', async () => {
    state.userId = U2;
    state.roles = [];
    const res = await getMusic(makeReq('GET', `/api/member/guilds/${G}/music`), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allowed: false });
  });

  it('許可ユーザーには状態・プレイリスト・Bot稼働状況を返す', async () => {
    state.userId = U2;
    state.roles = [R1];
    state.playlists = [
      { id: 1, guild_id: G, owner_user_id: U1, scope: 'guild', name: 'イベント用', url: 'https://youtu.be/abc', source: 'youtube', artwork_url: null, track_count: 10, created_at: new Date(), updated_at: new Date() },
      { id: 2, guild_id: G, owner_user_id: U1, scope: 'personal', name: '他人のリスト', url: 'https://youtu.be/xyz', source: 'youtube', artwork_url: null, track_count: 2, created_at: new Date(), updated_at: new Date() },
    ];
    const res = await getMusic(makeReq('GET', `/api/member/guilds/${G}/music`), ctx);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.allowed).toBe(true);
    expect(data.bot_online).toBe(true);
    expect(data.playlists).toHaveLength(1);
    expect(data.playlists[0].name).toBe('イベント用');
    expect(typeof data.server_time).toBe('string');
  });
});

describe('POST /api/member/guilds/[guild_id]/music/command', () => {
  it('許可外ユーザーは 403、不正な操作や URL は 400 を返す', async () => {
    state.userId = U2;
    const forbidden = await postCommand(makeReq('POST', `/api/member/guilds/${G}/music/command`, { action: 'play' }), ctx);
    expect(forbidden.status).toBe(403);

    state.userId = U1;
    const bad = await postCommand(
      makeReq('POST', `/api/member/guilds/${G}/music/command`, { action: 'load', payload: { url: 'https://evil.com/x', mode: 'replace' } }),
      ctx
    );
    expect(bad.status).toBe(400);
  });

  it('Bot が完了したとき done とエラー応答をそのまま返す', async () => {
    state.autoResolve = (cmd) => {
      cmd.status = 'done';
      cmd.result = { needs_move_confirm: true, current_channel_name: '雑談VC' };
    };
    const okRes = await postCommand(makeReq('POST', `/api/member/guilds/${G}/music/command`, { action: 'join', payload: {} }), ctx);
    const okData = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okData).toMatchObject({ ok: true, pending: false, result: { needs_move_confirm: true, current_channel_name: '雑談VC' } });

    state.autoResolve = (cmd) => {
      cmd.status = 'error';
      cmd.result = { error: '先にVCへ参加してください' };
    };
    const errRes = await postCommand(makeReq('POST', `/api/member/guilds/${G}/music/command`, { action: 'join', payload: {} }), ctx);
    const errData = await errRes.json();
    expect(errRes.status).toBe(200);
    expect(errData).toMatchObject({ ok: false, pending: false, error: '先にVCへ参加してください' });
  });

  it('時間内に終わらないときは 202 pending: true を返す', async () => {
    const res = await postCommand(
      makeReq('POST', `/api/member/guilds/${G}/music/command`, { action: 'load', payload: { url: 'https://youtu.be/abc', mode: 'replace' } }),
      ctx
    );
    const data = await res.json();
    expect(res.status).toBe(202);
    expect(data).toMatchObject({ ok: true, pending: true });
  });
});

describe('GET / POST / DELETE /api/member/guilds/[guild_id]/music/playlists', () => {
  it('URL検証・上限50件・他人の個人リスト削除禁止を守る', async () => {
    const badUrl = await postPlaylist(
      makeReq('POST', `/api/member/guilds/${G}/music/playlists`, { name: 'Bad', url: 'http://evil.com/x', scope: 'personal' }),
      ctx
    );
    expect(badUrl.status).toBe(400);

    const created = await postPlaylist(
      makeReq('POST', `/api/member/guilds/${G}/music/playlists`, { name: 'マイリスト1', url: 'https://music.apple.com/jp/playlist/a/pl.1', scope: 'personal' }),
      ctx
    );
    expect(created.status).toBe(200);
    const { playlist } = await created.json();
    expect(playlist.source).toBe('apple_music');

    // 他人（U2, ロール一致で許可あり）は U1 の個人リストを削除できない
    state.userId = U2;
    state.roles = [R1];
    const delOther = await deletePlaylist(makeReq('DELETE', `/api/member/guilds/${G}/music/playlists?id=${playlist.id}`), ctx);
    expect(delOther.status).toBe(404);

    // 本人は削除できる
    state.userId = U1;
    state.roles = [];
    const delOwn = await deletePlaylist(makeReq('DELETE', `/api/member/guilds/${G}/music/playlists?id=${playlist.id}`), ctx);
    expect(delOwn.status).toBe(200);

    // 50件上限
    for (let i = 0; i < 50; i++) {
      state.playlists.push({
        id: 100 + i,
        guild_id: G,
        owner_user_id: U1,
        scope: 'guild',
        name: `L${i}`,
        url: `https://youtu.be/${i}`,
        source: 'youtube',
        artwork_url: null,
        track_count: 1,
        created_at: new Date(),
        updated_at: new Date(),
      });
    }
    const overCap = await postPlaylist(
      makeReq('POST', `/api/member/guilds/${G}/music/playlists`, { name: 'Overflow', url: 'https://youtu.be/over', scope: 'guild' }),
      ctx
    );
    expect(overCap.status).toBe(400);

    const listed = await getPlaylists(makeReq('GET', `/api/member/guilds/${G}/music/playlists`), ctx);
    expect((await listed.json()).playlists).toHaveLength(50);
  });
});
