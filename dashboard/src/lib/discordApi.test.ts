import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscordApiError,
  botRequest,
  clearDiscordCaches,
  fetchGuildMemberCached,
  fetchGuildRolesCached,
  fetchGuildSummaryCached,
  listBotGuildsCached,
} from './discordApi';

describe('discordApi', () => {
  const origToken = process.env.DISCORD_BOT_TOKEN;

  beforeEach(() => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    clearDiscordCaches();
    vi.useFakeTimers();
  });

  afterEach(() => {
    process.env.DISCORD_BOT_TOKEN = origToken;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('429 を Retry-After 後にリトライして成功する', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ retry_after: 0.1 }), {
          status: 429,
          headers: { 'Retry-After': '0.1' },
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: '123', name: 'guild' }), { status: 200 }));

    const p = botRequest<{ id: string }>('/guilds/123');
    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.id).toBe('123');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('429 が上限を超えて続いたら DiscordApiError(429) を投げる', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ retry_after: 0.1 }), { status: 429 })
    );

    const p = botRequest('/guilds/123');
    const expectation = expect(p).rejects.toMatchObject({ status: 429 });
    await vi.runAllTimersAsync();
    await expectation;
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('fetchGuildMemberCached は同時呼び出しを1回に統合し、TTL(60秒)内はキャッシュを返す', async () => {
    const member = { user: { id: '2', username: 'alice' }, roles: [] };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify(member), { status: 200 }));

    const [a, b, c] = await Promise.all([
      fetchGuildMemberCached('1', '2'),
      fetchGuildMemberCached('1', '2'),
      fetchGuildMemberCached('1', '2'),
    ]);
    expect(a).toEqual(member);
    expect(b).toEqual(member);
    expect(c).toEqual(member);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(59_000);
    const d = await fetchGuildMemberCached('1', '2');
    expect(d).toEqual(member);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // TTL（60秒）経過後は再取得する
    vi.advanceTimersByTime(2_000);
    await fetchGuildMemberCached('1', '2');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('fetchGuildMemberCached はエラー時はキャッシュしない', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: '2', username: 'alice' }, roles: [] }), { status: 200 }));

    await expect(fetchGuildMemberCached('1', '2')).rejects.toBeInstanceOf(DiscordApiError);
    const res = await fetchGuildMemberCached('1', '2');
    expect(res.user.username).toBe('alice');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('fetchGuildSummaryCached / fetchGuildRolesCached / listBotGuildsCached は並列統合・TTLキャッシュされる', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/guilds/1/roles')) {
        return new Response(JSON.stringify([{ id: 'r1', name: 'Role', color: 0, position: 1 }]), { status: 200 });
      }
      if (url.endsWith('/guilds/1')) {
        return new Response(JSON.stringify({ id: '1', name: 'Guild', icon: null }), { status: 200 });
      }
      return new Response(JSON.stringify([{ id: '1', name: 'Guild', icon: null }]), { status: 200 });
    });

    const [s1, s2] = await Promise.all([fetchGuildSummaryCached('1'), fetchGuildSummaryCached('1')]);
    const [r1, r2] = await Promise.all([fetchGuildRolesCached('1'), fetchGuildRolesCached('1')]);
    const [b1, b2] = await Promise.all([listBotGuildsCached(), listBotGuildsCached()]);
    expect(s1).toEqual(s2);
    expect(r1).toEqual(r2);
    expect(b1).toEqual(b2);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    await fetchGuildSummaryCached('1');
    await fetchGuildRolesCached('1');
    await listBotGuildsCached();
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(61_000);
    await fetchGuildSummaryCached('1');
    await fetchGuildRolesCached('1');
    await listBotGuildsCached();
    expect(fetchSpy).toHaveBeenCalledTimes(6);
  });
});
