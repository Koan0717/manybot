/**
 * メンバー画面（サーバーごと）のテスト。プロフィール・送金・役職のタブと、機能が OFF のときのタブの出し分けを確かめる。
 * カジノ・ショップなど別ファイルの画面は、受け取った値が分かる簡単な部品に差し替えている。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toastCalls } from '@/test/mocks';

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock('next/navigation', () => ({ useParams: () => ({ guild_id: '55' }), useRouter: () => router }));
vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const state = { loggedIn: true, routes: {} as Record<string, (body: any) => { status?: number; json: any }>, calls: [] as any[] };
vi.mock('@/lib/memberClient', async (importOriginal) => ({
  ...(await importOriginal<any>()),
  loadMemberState: () => (state.loggedIn ? { guilds: [{ id: '55', name: 'テスト鯖', icon: null }] } : null),
  keepMemberSessionAlive: async () => {},
  getActivityContext: () => null,
  isDiscordActivity: () => false,
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    const handler = state.routes[`${method} ${path}`];
    const { status = 200, json } = handler ? handler(body) : { status: 404, json: {} };
    return { ok: status < 400, status, json: async () => json } as Response;
  },
}));

const { stub } = vi.hoisted(() => ({ stub: (name: string) => ({
  default: (props: any) => (
    <div data-stub={name} data-props={JSON.stringify(props, (k, v) => (typeof v === 'function' ? undefined : v))} />
  ),
}) }));
vi.mock('./Casino', () => stub('Casino'));
vi.mock('./Shop', () => stub('Shop'));
vi.mock('./Gacha', () => stub('Gacha'));
vi.mock('./Games', () => stub('Games'));
vi.mock('./Minecraft', () => stub('Minecraft'));
vi.mock('./ApiSettings', () => stub('ApiSettings'));
vi.mock('./MusicPlayer', () => stub('MusicPlayer'));

import MemberGuildPage from './page';

const tag = (id: string, name: string, color: string | null = '#ff0000') => ({ id, name, color });
const PROFILE = {
  guild: { id: '55', name: 'テスト鯖', icon: null },
  member: { id: '1', display_name: 'たろう', avatar_url: 'https://cdn/a.png', joined_at: '2024-03-04T10:00:00Z' },
  currency_name: 'ゴールド',
  allow_bot_transfer: false,
  stats: { balance: 12345, event_points: 7, tc: { level: 3, xp: 50, next_xp: 200 }, vc: { level: 1, xp: 0, next_xp: 100 } },
  roles: [
    { id: 'r1', name: '本メン', color: '#ffcc00', granted_at: '2024-05-01T00:00:00Z', kind: 'main', shop_item: null },
    { id: 'r2', name: '準メン', color: null, granted_at: '2024-04-01T00:00:00Z', kind: 'sub', shop_item: null },
    { id: 'r3', name: '評価落ち', color: '#ff0000', granted_at: null, kind: 'downgrade', shop_item: null },
    { id: 'r4', name: '違反者', color: '#ff0000', granted_at: '2024-01-01T00:00:00Z', kind: 'violator', shop_item: null },
    { id: 'r5', name: 'VIP', color: '#ff8800', granted_at: '2024-06-01T00:00:00Z', kind: null, shop_item: 'VIPパス' },
    { id: 'r6', name: '雑談', color: '#00aaff', granted_at: '2024-02-01T00:00:00Z', kind: null, shop_item: null },
  ],
  role_settings: { new: [tag('n', '研修生')], sub: [tag('s', '準メン')], main: [] },
};
const TRANSFERS = [
  { id: 't1', direction: 'sent', counterpart: { id: '2', display_name: 'はなこ' }, amount: 500, source: 'web', created_at: '2024-07-01T03:04:00Z' },
  { id: 't2', direction: 'received', counterpart: { id: '3', display_name: 'じろう' }, amount: 1200, source: 'othello', created_at: '2024-07-02T15:30:00Z' },
  { id: 't3', direction: 'received', counterpart: { id: '4', display_name: 'さぶろう' }, amount: 10, source: 'unknown', created_at: '2024-07-03T00:00:00Z' },
];

function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  state.routes = {
    'GET /api/member/guilds/55/profile': () => ({ json: PROFILE }),
    'GET /api/member/guilds/55/casino': () => ({ json: { games: ['slot'], status: { balance: 12345, plays_today: 0, bet_today: 0 } } }),
    'GET /api/member/guilds/55/shop': () => ({ json: { enabled: true, items: [] } }),
    'GET /api/member/guilds/55/gacha': () => ({ json: { enabled: true, history: [] } }),
    'GET /api/member/guilds/55/boardgames': () => ({ json: { enabled: true, mine: [] } }),
    'GET /api/member/guilds/55/api-notify': () => ({ json: { has_key: true } }),
    'GET /api/member/guilds/55/transfers': () => ({ json: { transfers: TRANSFERS } }),
    ...over,
  };
}

async function renderPage() {
  const view = render(<MemberGuildPage />);
  await screen.findByText('たろう');
  return view;
}

async function openTab(label: string) {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: label })));
}

const navLabels = (container: HTMLElement) => Array.from(container.querySelectorAll('nav button')).map((b) => b.textContent);

beforeEach(() => {
  toastCalls.length = 0;
  state.loggedIn = true;
  state.calls = [];
  router.push.mockReset();
  router.replace.mockReset();
  routes();
});
afterEach(cleanup);

describe('メンバー画面', () => {
  it('プロフィールタブ', async () => {
    const { container } = await renderPage();
    expect(navLabels(container)).toEqual(['プロフィール', '送金', 'カジノ', 'ショップ', 'ガチャ', 'ゲーム', '役職', 'API設定']);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('OFF の機能のタブは出さない', async () => {
    routes({
      'GET /api/member/guilds/55/casino': () => ({ json: { games: [] } }),
      'GET /api/member/guilds/55/shop': () => ({ json: { enabled: false } }),
      'GET /api/member/guilds/55/gacha': () => ({ status: 500, json: {} }),
      'GET /api/member/guilds/55/boardgames': () => ({ json: { enabled: false } }),
      'GET /api/member/guilds/55/api-notify': () => ({ json: { has_key: false } }),
    });
    const { container } = await renderPage();
    expect(navLabels(container)).toEqual(['プロフィール', '送金', '役職']);
  });

  it('役職タブ（種類ごとのお知らせ）', async () => {
    const { container } = await renderPage();
    await openTab('役職');
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('役職がないとき', async () => {
    routes({ 'GET /api/member/guilds/55/profile': () => ({ json: { ...PROFILE, roles: [] } }) });
    await renderPage();
    await openTab('役職');
    expect(screen.getByText('役職はありません')).toBeTruthy();
  });

  it('ほかの機能のタブには必要な値を渡す', async () => {
    const { container } = await renderPage();
    const props: Record<string, any> = {};
    for (const label of ['カジノ', 'ショップ', 'ガチャ', 'ゲーム', 'API設定']) {
      await openTab(label);
      const el = container.querySelector('[data-stub]')!;
      props[el.getAttribute('data-stub')!] = JSON.parse(el.getAttribute('data-props')!);
    }
    expect(props).toMatchSnapshot();
  });

  it('送金タブ: 履歴の表示', async () => {
    const { container } = await renderPage();
    await openTab('送金');
    await screen.findByText('はなこ');
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('送金する', async () => {
    routes({
      'GET /api/member/guilds/55/members?q=%E3%81%AF': () => ({
        json: { members: [{ id: '2', display_name: 'はなこ', username: 'hana', avatar_url: 'https://cdn/h.png', is_bot: false },
                         { id: '9', display_name: 'ボット', username: 'bot', avatar_url: 'https://cdn/b.png', is_bot: true }] },
      }),
      'POST /api/member/guilds/55/transfer': () => ({
        json: { success: true, to: { display_name: 'はなこ' }, amount: 300, currency_name: 'ゴールド', balance: 12045 },
      }),
    });
    const { container } = await renderPage();
    await openTab('送金');
    await act(async () => fireEvent.change(screen.getByPlaceholderText('ユーザー名で検索'), { target: { value: 'は' } }));
    await screen.findByText('@bot');
    expect(container.innerHTML).toMatchSnapshot('検索結果');
    await act(async () => fireEvent.click(screen.getByText('@hana').closest('button')!));
    await act(async () => fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '99999' } }));
    expect(screen.getByText('1〜12,345 の整数で入力してください')).toBeTruthy();
    await act(async () => fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '3a00' } }));
    await openTab('確認へ進む');
    expect(container.innerHTML).toMatchSnapshot('確認');
    const historyCalls = () => state.calls.filter((c) => c.path.endsWith('/transfers')).length;
    const before = historyCalls();
    await openTab('送金する');
    expect(state.calls.find((c) => c.method === 'POST')?.body).toEqual({ to: '2', amount: 300, via: 'web' });
    expect(toastCalls).toEqual(['success:はなこ に 300 ゴールド を送金しました']);
    await waitFor(() => expect(historyCalls()).toBe(before + 1));
    expect(screen.getAllByText(/12,045/).length).toBeGreaterThan(0);
  });

  it('送金に失敗したらエラーを出す', async () => {
    routes({
      'GET /api/member/guilds/55/members?q=x': () => ({ json: { members: [{ id: '2', display_name: 'はなこ', username: 'hana', avatar_url: '', is_bot: false }] } }),
      'POST /api/member/guilds/55/transfer': () => ({ status: 400, json: { error: '残高が足りません' } }),
    });
    await renderPage();
    await openTab('送金');
    await act(async () => fireEvent.change(screen.getByPlaceholderText('ユーザー名で検索'), { target: { value: 'x' } }));
    const hana = await screen.findByText('@hana');
    await act(async () => fireEvent.click(hana.closest('button')!));
    await act(async () => fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '5' } }));
    await openTab('確認へ進む');
    await openTab('送金する');
    expect(toastCalls).toEqual(['error:残高が足りません']);
  });

  it('送金履歴を取れなかったとき', async () => {
    routes({ 'GET /api/member/guilds/55/transfers': () => ({ status: 500, json: { error: '取得できません' } }) });
    await renderPage();
    await openTab('送金');
    expect(await screen.findByText('取得できません')).toBeTruthy();
  });

  it('プロフィールを取れなかったとき', async () => {
    routes({ 'GET /api/member/guilds/55/profile': () => ({ status: 403, json: { error: 'このサーバーのメンバーではありません' } }) });
    render(<MemberGuildPage />);
    expect(await screen.findByText('このサーバーのメンバーではありません')).toBeTruthy();
  });

  it('ログインしていなければログイン画面へ', async () => {
    state.loggedIn = false;
    render(<MemberGuildPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(router.replace.mock.calls[0][0]).toMatch(/^\/login/);
  });

  it('音楽タブは allowed: false のとき隠れ、allowed: true のとき表示されて開ける', async () => {
    routes({ 'GET /api/member/guilds/55/music': () => ({ json: { allowed: false } }) });
    const denied = await renderPage();
    expect(navLabels(denied.container)).not.toContain('音楽');
    denied.unmount();

    routes({
      'GET /api/member/guilds/55/music': () => ({
        json: { allowed: true, state: { connected: false }, playlists: [], bot_online: true, server_time: '2026-12-31T12:00:00Z' },
      }),
    });
    const allowed = await renderPage();
    await waitFor(() => expect(navLabels(allowed.container)).toContain('音楽'));
    await openTab('音楽');
    expect(await screen.findByText((_, el) => el?.getAttribute('data-stub') === 'MusicPlayer')).toBeTruthy();
  });
});
