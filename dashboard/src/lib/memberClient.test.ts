import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMemberState, loadMemberState, memberFetch, saveMemberState } from './memberClient';

describe('memberFetch', () => {
  const replaceSpy = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    replaceSpy.mockReset();
    clearMemberState();
    saveMemberState({ token: 'tok', user: { id: '1', name: 'alice', avatar_url: '' }, guilds: [] });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { replace: replaceSpy, search: '' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('GET の 502 / 429 を自動リトライして成功する', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const p = memberFetch('/api/member/guilds/1/rpg');
    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('POST は 502 でもリトライしない', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('bad gateway', { status: 502 }));

    const res = await memberFetch('/api/member/guilds/1/rpg/shop', { method: 'POST', body: '{}' });
    expect(res.status).toBe(502);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('401 はリトライせずセッションを破棄して /login に戻す', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('unauth', { status: 401 }));

    const res = await memberFetch('/api/member/guilds/1/rpg');
    expect(res.status).toBe(401);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(loadMemberState()).toBeNull();
    expect(replaceSpy).toHaveBeenCalledWith('/login');
  });
});
