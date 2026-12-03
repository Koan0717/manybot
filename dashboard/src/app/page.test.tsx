/**
 * トップページ（サーバー選択）のテスト。接続状況・招待リンク・サーバー一覧と検索・サブアカウントの転送・
 * マイクラ / サークル / API設定 / どう森の各セクションの表示と移動先を確かめる。
 * ファイルを分けるなどのリファクタリングの前後で、描画と移動先が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/mocks';

const nav = vi.hoisted(() => {
  const pushed: string[] = [];
  return { pushed, router: { push: (u: string) => { pushed.push(u); } } };
});
vi.mock('next/navigation', () => ({ useRouter: () => nav.router }));
vi.mock('@discord/embedded-app-sdk', () => ({ DiscordSDK: class {} }));

import Home from './page';

const GUILDS = [
  { id: '100', name: 'ねこ鯖', icon: 'abc' },
  { id: '200', name: 'いぬ鯖', icon: null },
  { id: '300', name: 'Bird Server', icon: null },
];
const STATUS = { supabase: { ok: true, latencyMs: 12 }, render: { ok: true, configured: true, latencyMs: 34 }, clientId: 'CID' };
const MC = {
  latest_addon_version: '1.3.3',
  servers: [
    { guild_id: '100', is_enabled: true, has_api_key: true, online: true, server_name: 'ねこBDS', addon_version: '1.3.3',
      online_players: ['a', 'b'], max_players: 10, last_heartbeat_at: null, join_leave_log: true },
    { guild_id: '999', is_enabled: true, has_api_key: true, online: false, server_name: null, addon_version: '1.2.0',
      online_players: [], max_players: null, last_heartbeat_at: null, join_leave_log: false },
    { guild_id: '200', is_enabled: true, has_api_key: false, online: false, server_name: null, addon_version: null,
      online_players: [], max_players: null, last_heartbeat_at: null, join_leave_log: false },
  ],
};

let calls: ReturnType<typeof mockFetch>;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    'GET /api/system/status': () => ({ json: STATUS }),
    'GET /api/auth/check': () => ({ json: { authenticated: true, user: { id: 'admin' } } }),
    'GET /api/guilds': () => ({ json: GUILDS }),
    'GET /api/minecraft-overview': () => ({ json: MC }),
    'GET /api/doumori-overview': () => ({ json: { dedicated_db_guild_ids: ['300'] } }),
    ...over,
  });
}

async function renderPage() {
  const r = render(<Home />);
  await act(async () => {});
  await act(async () => {});
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await act(async () => {}); };
const sectionButton = (title: string) => screen.getByText(title).closest('button')!;

beforeEach(() => {
  nav.pushed.length = 0;
  routes();
});
afterEach(cleanup);

describe('トップページ', () => {
  it('接続状況・招待リンク・サーバー一覧の表示', async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('サーバーを選ぶとそのダッシュボードへ移る', async () => {
    await renderPage();
    await click(screen.getByText('いぬ鯖').closest('button')!);
    expect(nav.pushed).toEqual(['/dashboard/200']);
  });

  it('サーバー名・ID で絞り込み、✕ で戻す', async () => {
    await renderPage();
    const input = screen.getByPlaceholderText('🔍 サーバー名 / IDで検索...');
    await act(async () => { fireEvent.change(input, { target: { value: 'bird' } }); });
    expect(screen.getByText('サーバー一覧 (1/3)', { exact: false })).toBeTruthy();
    await act(async () => { fireEvent.change(input, { target: { value: '20' } }); });
    expect(screen.getByText('いぬ鯖')).toBeTruthy();
    expect(screen.queryByText('ねこ鯖')).toBe(null);
    await act(async () => { fireEvent.change(input, { target: { value: 'zzz' } }); });
    expect(screen.getByText('「zzz」に一致するサーバーは見つかりませんでした。')).toBeTruthy();
    await click(screen.getByText('✕'));
    expect(screen.getByText('サーバー一覧 (3/3)', { exact: false })).toBeTruthy();
  });

  it.each([
    [{ guild_id: '55', bot_id: 'b1' }, '/dashboard/bot/b1/55'],
    [{ guild_id: '55' }, '/dashboard/55'],
  ])('サブアカウントは担当のサーバーへ転送する (%j)', async (user, to) => {
    routes({ 'GET /api/auth/check': () => ({ json: { authenticated: true, user } }) });
    await renderPage();
    expect(nav.pushed).toEqual([to]);
    expect(calls.some((c) => c.url === '/api/guilds')).toBe(false);
  });

  it('取得に失敗したときの表示', async () => {
    routes({
      'GET /api/system/status': () => ({ status: 401, json: { error: 'unauthorized' } }),
      'GET /api/guilds': () => ({ json: { error: 'Bot トークンが無効です' } }),
    });
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('VPS が未設定・接続エラーのときの表示', async () => {
    routes({ 'GET /api/system/status': () => ({ json: { supabase: { ok: false, error: 'timeout' }, render: { ok: false, configured: false }, clientId: null } }) });
    await renderPage();
    expect(screen.getByText('未設定')).toBeTruthy();
    expect(screen.getAllByText('接続エラー').length).toBe(1);
    cleanup();
    routes({ 'GET /api/system/status': () => ({ json: { supabase: { ok: true }, render: { ok: false, configured: true, error: 'refused' }, clientId: null } }) });
    await renderPage();
    expect(screen.getByText('接続エラー').closest('div')!.getAttribute('title')).toBe('refused');
  });

  it('マイクラシステム: 開くと接続状況を表示し、サーバーを選ぶと設定へ移る', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { container } = await renderPage();
      await click(sectionButton('マイクラシステム（統合版 BDS 連携）'));
      const section = screen.getByText('マイクラシステム（統合版 BDS 連携）').closest('.mt-8')!;
      expect(section.innerHTML).toMatchSnapshot();
      await click(screen.getByText('ねこBDS').closest('button')!);
      await click(screen.getByText('+ Bird Server'));
      await click(screen.getByTitle('更新'));
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(nav.pushed).toEqual(['/dashboard/100/minecraft', '/dashboard/300/minecraft']);
      expect(calls.filter((c) => c.url === '/api/minecraft-overview').length).toBe(3);
      await click(sectionButton('マイクラシステム（統合版 BDS 連携）'));
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(calls.filter((c) => c.url === '/api/minecraft-overview').length).toBe(3);
      expect(container.querySelector('[title="更新"]')).toBe(null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('マイクラシステム: 連携が無いとき・取得に失敗したとき', async () => {
    routes({ 'GET /api/minecraft-overview': () => ({ json: { latest_addon_version: '1', servers: [] } }) });
    await renderPage();
    await click(sectionButton('マイクラシステム（統合版 BDS 連携）'));
    expect(screen.getByText('まだマイクラ連携しているサーバーはありません。下からサーバーを選んで設定してください。')).toBeTruthy();
    cleanup();
    routes({ 'GET /api/minecraft-overview': () => ({ status: 500, json: { error: 'DB エラー' } }) });
    await renderPage();
    await click(sectionButton('マイクラシステム（統合版 BDS 連携）'));
    expect(screen.getByText('接続状況を取得できませんでした: DB エラー')).toBeTruthy();
  });

  it('大学サークル用・API設定: 開いてサーバーを選ぶ', async () => {
    await renderPage();
    await click(sectionButton('サークル報告書ダッシュボード'));
    await click(sectionButton('API設定'));
    const circle = screen.getByText('サークルのサーバーを選んでください').parentElement!;
    expect(circle.innerHTML).toMatchSnapshot();
    await click(circle.querySelectorAll('button')[0]);
    const api = screen.getByText('APIを設定するサーバーを選んでください（キーはそのサーバーでだけ使えます）').parentElement!;
    await click(api.querySelectorAll('button')[2]);
    expect(nav.pushed).toEqual(['/circle/100', '/api-settings/300']);
    await click(sectionButton('サークル報告書ダッシュボード'));
    expect(screen.queryByText('サークルのサーバーを選んでください')).toBe(null);
  });

  it('大学サークル用・API設定: サーバーが無いとき', async () => {
    routes({ 'GET /api/guilds': () => ({ json: [] }) });
    await renderPage();
    await click(sectionButton('サークル報告書ダッシュボード'));
    await click(sectionButton('API設定'));
    expect(screen.getAllByText('参加しているサーバーが見つかりません。').length).toBe(3);
  });

  it('どう森BOT: 専用DBのあるサーバーを先に並べる', async () => {
    await renderPage();
    await click(sectionButton('どう森BOT ダッシュボード'));
    const section = screen.getByText('どう森BOT ダッシュボード').closest('.mt-8')!;
    expect(section.innerHTML).toMatchSnapshot();
    await click(screen.getAllByText('Bird Server').map((e) => e.closest('button')!).find((b) => b.textContent!.includes('専用DB'))!);
    expect(nav.pushed).toEqual(['/doumori/300']);
    // 2回目に開いたときは取得し直さない
    await click(sectionButton('どう森BOT ダッシュボード'));
    await click(sectionButton('どう森BOT ダッシュボード'));
    expect(calls.filter((c) => c.url === '/api/doumori-overview').length).toBe(1);
  });

  it('どう森BOT: 取得に失敗したとき', async () => {
    routes({ 'GET /api/doumori-overview': () => ({ status: 403, json: {} }) });
    await renderPage();
    await click(sectionButton('どう森BOT ダッシュボード'));
    expect(screen.getByText('設定状況を取得できませんでした: HTTP 403')).toBeTruthy();
  });
});
