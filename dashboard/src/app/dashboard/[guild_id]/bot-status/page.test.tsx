/**
 * BOT機能接続状況ページのテスト。コアシステム（DB・VPS・Discord）とサーバー情報・同期キュー・全モジュールの表示、
 * 手動の再診断・15秒ごとの自動診断・強制再同期を確かめる。
 * ファイルを分けるなどのリファクタリングの前後で、描画と送る内容が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/PageHeader', () => ({ default: ({ title, subtitle }: any) => <header><h1>{title}</h1><p>{subtitle}</p></header> }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }));

import BotStatusPage from './page';

const U = '/api/guilds/55/bot-status';
const DATA = {
  db: { ok: true, latencyMs: 21, isDedicated: true, databaseUrlMasked: 'postgres://***', error: null },
  bot: { ok: true, latencyMs: 8, secondsAgo: 3, lastSeenAt: null, renderConfigured: true },
  discord: { ok: true, guildName: 'ねこ鯖', guildIcon: null, memberCount: 10, botInGuild: true, latencyMs: 40, error: null },
  modules: {
    general: { configured: true, summary: '役職 3件' },
    rooms: { configured: false, summary: '' },
    shop: { configured: true, summary: '商品 2件', error: 'テーブルがありません' },
    gambling: { configured: true, summary: '' },
  },
  ipc: { pendingCount: 2, synchronized: false },
  checkedAt: '',
};
const DOWN = {
  db: { ok: false, latencyMs: 0, isDedicated: false, error: 'timeout' },
  bot: { ok: false, latencyMs: null, secondsAgo: null, lastSeenAt: null, renderConfigured: false },
  discord: { ok: false, guildName: null, guildIcon: null, memberCount: null, botInGuild: false, latencyMs: 0, error: 'Missing Access' },
  modules: { shop: { configured: false, summary: '', error: '' } },
  ipc: { pendingCount: 0, synchronized: true },
  checkedAt: '',
};

let calls: ReturnType<typeof mockFetch>;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${U}`]: () => ({ json: DATA }),
    'POST /api/guilds/55/settings': () => ({ json: { success: true } }),
    ...over,
  });
}
const gets = () => calls.filter((c) => c.url === U).length;

async function renderPage() {
  const r = render(<BotStatusPage params={{ guild_id: '55' }} />);
  await act(async () => {});
  await act(async () => {});
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await act(async () => {}); };
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  toastCalls.length = 0;
  routes();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('BOT機能接続状況ページ', () => {
  it('読み込み中の表示', () => {
    (globalThis as any).fetch = () => new Promise(() => {});
    const { container } = render(<BotStatusPage params={{ guild_id: '55' }} />);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('接続状況と全モジュールを表示する', async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('止まっている・エラーのときの表示', async () => {
    routes({ [`GET ${U}`]: () => ({ json: DOWN }) });
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('VPS は応答遅延が無ければ何秒前かを出す。最終診断の時刻を出す', async () => {
    routes({ [`GET ${U}`]: () => ({ json: { ...DATA, bot: { ...DATA.bot, latencyMs: null, secondsAgo: 7 }, checkedAt: '2026-01-01T00:00:00Z' } }) });
    await renderPage();
    expect(screen.getByText('(7秒前)')).toBeTruthy();
    expect(screen.getByText('正常受信中 (7秒前)', { exact: false })).toBeTruthy();
    expect(screen.getByText('最終診断:', { exact: false }).textContent).toBe(`最終診断: ${new Date('2026-01-01T00:00:00Z').toLocaleTimeString()}`);
    cleanup();
    routes({ [`GET ${U}`]: () => ({ json: { ...DATA, bot: { ...DATA.bot, latencyMs: null, secondsAgo: null } } }) });
    await renderPage();
    expect(screen.getByText('稼働中', { exact: false }).textContent).toBe('稼働中 ');
    expect(screen.getByText('正常受信中 (0秒前)', { exact: false })).toBeTruthy();
  });

  it('取得に失敗しても読み込み中のままにしない', async () => {
    routes({ [`GET ${U}`]: () => ({ status: 500, json: {} }) });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderPage();
    spy.mockRestore();
    expect(screen.queryByText('診断中...')).toBe(null);
    expect(toastCalls).toEqual([]);
  });

  it('15秒ごとに自動で診断し、離れたら止める', async () => {
    const { unmount } = await renderPage();
    expect(gets()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(15_000); });
    expect(gets()).toBe(2);
    await act(async () => { vi.advanceTimersByTime(14_999); });
    expect(gets()).toBe(2);
    unmount();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(gets()).toBe(2);
    expect(toastCalls).toEqual([]);
  });

  it('上と下のボタンで手動で再診断する', async () => {
    await renderPage();
    await click(button('状況を再診断・更新'));
    await click(button('接続状況を再更新'));
    expect(gets()).toBe(3);
    expect(toastCalls).toEqual(['success:最新の接続状況を取得しました！', 'success:最新の接続状況を取得しました！']);
    routes({ [`GET ${U}`]: () => ({ status: 503, json: {} }) });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await click(button('状況を再診断・更新'));
    spy.mockRestore();
    expect(toastCalls.at(-1)).toBe('error:接続状況の取得に失敗しました。');
    expect(button('状況を再診断・更新').hasAttribute('disabled')).toBe(false);
  });

  it('再診断中はボタンを止めて表示を変える', async () => {
    await renderPage();
    let resolve!: () => void;
    (globalThis as any).fetch = () => new Promise((r) => { resolve = () => r({ ok: true, status: 200, json: async () => DATA }); });
    await click(button('状況を再診断・更新'));
    expect(button('診断中...').hasAttribute('disabled')).toBe(true);
    expect(button('接続状況を更新中...').hasAttribute('disabled')).toBe(true);
    await act(async () => { resolve(); });
    expect(button('状況を再診断・更新').hasAttribute('disabled')).toBe(false);
  });

  it('強制再同期: 設定の保存を空で送り、3秒後に診断し直す', async () => {
    await renderPage();
    await click(button('Botへ全設定の強制再同期を要求'));
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: '/api/guilds/55/settings', body: {} }]);
    expect(toastCalls).toEqual(['success:Botへ設定の強制再同期リクエストを送信しました！数秒内に反映されます。']);
    await act(async () => { vi.advanceTimersByTime(2_999); });
    expect(gets()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(gets()).toBe(2);
    expect(toastCalls.length).toBe(1);
  });

  it('強制再同期に失敗したとき', async () => {
    routes({ 'POST /api/guilds/55/settings': () => ({ status: 500, json: {} }) });
    await renderPage();
    await click(button('Botへ全設定の強制再同期を要求'));
    (globalThis as any).fetch = async () => { throw new Error('offline'); };
    await click(button('Botへ全設定の強制再同期を要求'));
    expect(toastCalls).toEqual(['error:再同期リクエストの送信に失敗しました。', 'error:通信エラーが発生しました。']);
    expect(button('Botへ全設定の強制再同期を要求').hasAttribute('disabled')).toBe(false);
  });
});
