/**
 * マイクラ連携の設定画面（接続状況・APIキー・ログ送信・通貨・ロビー・メンバー）のテスト。
 * 画面ごとの表示と、保存・キー発行・テスト送信で送る内容を確かめる。メンバー一覧は別ファイルなので差し替える。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ),
}));
vi.mock('@/components/minecraft/MinecraftMembers', () => ({ default: ({ guildId }: any) => <div data-stub="MinecraftMembers">{guildId}</div> }));

import MinecraftSettings, { MinecraftView } from './MinecraftSettings';

const NOW = new Date('2026-03-01T12:00:00Z');
const ago = (sec: number) => new Date(NOW.getTime() - sec * 1000).toISOString();
const U = '/api/guilds/77/minecraft';
const CHANNELS = [{ id: 'c1', name: 'マイクラ', type: 0 }, { id: 'c2', name: 'ボイス', type: 2 }, { id: 'c3', name: 'お知らせ', type: 5 }];

const DATA = {
  configured: true,
  has_api_key: true,
  settings: {
    is_enabled: true,
    join_leave_channel_id: 'c1',
    trade_log_channel_id: '',
    allow_pay: true,
    allow_sell: false,
    allow_market: undefined as any,
    lobby: { x: 100.5, y: 64, z: -20, dimension: 'minecraft:nether' },
    sell_prices: [{ item: 'minecraft:diamond', price: 50, label: 'ダイヤ' }, { item: 'minecraft:dirt', price: 1 }],
    api_key_hint: 'abcd',
  },
  status: {
    online: true, server_name: 'テスト鯖', addon_version: '1.4.0', addon_info: { server_net: true, server_admin: false, script_api: '1.11.0' },
    online_players: ['Steve', 'alex'], max_players: 10, last_heartbeat_at: ago(30), last_event_at: ago(600),
  },
  latest_addon_version: '1.4.0',
  currency_name: 'ゴールド',
  links: [{ user_id: '9', mc_name: 'Alex', linked_at: ago(9000), display_name: 'あれっくす' }],
  events: [{ id: 'e1', kind: 'join', mc_name: 'Steve', created_at: ago(60) }, { id: 'e2', kind: 'leave', mc_name: 'alex', created_at: ago(7200) }],
  transactions: [
    { id: 't1', user_id: '9', mc_name: 'Alex', kind: 'sell', amount: '150', detail: 'ダイヤ×3', balance_after: '1150', created_at: ago(100) },
    { id: 't2', user_id: '9', mc_name: 'Alex', kind: 'pay_out', amount: '-20', detail: null, balance_after: null, created_at: ago(200) },
    { id: 't3', user_id: '9', mc_name: 'Alex', kind: 'mystery', amount: '0', detail: null, balance_after: null, created_at: ago(300) },
  ],
  listings: [{ id: 'l1', seller_user_id: '9', seller_mc_name: 'Alex', item: 'minecraft:iron_ingot', quantity: 1200, unit_price: 3, created_at: ago(50) }],
};

let calls: ReturnType<typeof mockFetch>;
function routes(data: any = DATA, over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${U}`]: () => ({ json: data }),
    'GET /api/guilds/77/channels': () => ({ json: CHANNELS }),
    [`POST ${U}`]: (b) => ({ json: b.action === 'regenerate_key' ? { api_key: 'NEW-KEY-123' } : { success: true } }),
    ...over,
  });
}
const posts = () => calls.filter((c) => c.method === 'POST').map((c) => c.body);

async function renderView(view: MinecraftView) {
  const r = render(<MinecraftSettings guildId="77" view={view} />);
  await act(async () => {});
  return r;
}
const clickText = async (text: string | RegExp) => {
  await act(async () => { fireEvent.click(screen.getByText(text).closest('button')!); });
};
const toggles = () => Array.from(document.querySelectorAll('input[type=checkbox]')) as HTMLInputElement[];
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };

let clipboard: string[];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  toastCalls.length = 0;
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { clipboard.push(t); } } });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  routes();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const cardTexts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.grid.lg\\:grid-cols-4 > div')).map((d) => d.textContent);

describe('マイクラ連携の設定', () => {
  it.each(['status', 'setup', 'logs', 'currency', 'lobby', 'members'] as MinecraftView[])('画面: %s', async (view) => {
    const { container } = await renderView(view);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('接続状況のカード（状態ごと）', async () => {
    const st = DATA.status;
    const cases: Record<string, any> = {
      キーなし: { ...DATA, has_api_key: false, status: null, settings: null, links: [] },
      未接続: { ...DATA, status: { ...st, online: false, last_heartbeat_at: null, addon_version: null } },
      オフライン: { ...DATA, status: { ...st, online: false, last_heartbeat_at: ago(90000) }, settings: { ...DATA.settings, join_leave_channel_id: 'zz' } },
      更新あり: { ...DATA, status: { ...st, addon_version: '1.3.0', last_heartbeat_at: ago(4000) }, settings: { ...DATA.settings, is_enabled: false } },
      ちょうど1時間前: { ...DATA, status: { ...st, last_heartbeat_at: ago(3600) } },
      '59分59秒前': { ...DATA, status: { ...st, last_heartbeat_at: ago(3599) } },
      ログ未設定: { ...DATA, status: { ...st, addon_info: {}, online_players: [], max_players: null }, settings: { ...DATA.settings, join_leave_channel_id: '' }, links: [] },
    };
    const out: Record<string, any> = {};
    for (const [name, data] of Object.entries(cases)) {
      routes(data);
      const { container, unmount } = await renderView('status');
      out[name] = { cards: cardTexts(container), players: container.querySelector('.mecha-clip')!.textContent };
      unmount();
    }
    expect(out).toMatchSnapshot();
  });

  it('読み込みに失敗したとき', async () => {
    routes(DATA, { [`GET ${U}`]: () => ({ status: 500, json: { error: 'DBエラー' } }) });
    await renderView('status');
    expect(toastCalls).toEqual(['error:読み込みに失敗しました: DBエラー']);
  });

  it('状況を更新', async () => {
    await renderView('status');
    const before = calls.filter((c) => c.url === U).length;
    await clickText('状況を更新');
    expect(calls.filter((c) => c.url === U).length).toBe(before + 1);
  });

  it('APIキーの発行とコピー', async () => {
    const { container } = await renderView('setup');
    await clickText('APIキーを再発行');
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(posts()).toEqual([{ action: 'regenerate_key' }]);
    expect(toastCalls).toEqual(['success:APIキーを発行しました。この画面を閉じると二度と表示されません。']);
    expect(container.innerHTML).toMatchSnapshot();
    await act(async () => { fireEvent.click(screen.getAllByTitle('コピー')[0]); });
    await act(async () => { fireEvent.click(screen.getAllByTitle('コピー')[2]); });
    expect(clipboard).toEqual(['NEW-KEY-123', JSON.stringify({ manybot_api_key: 'NEW-KEY-123' }, null, 2)]);
  });

  it('再発行をやめたら送らない・初めての発行は確認しない', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    await renderView('setup');
    await clickText('APIキーを再発行');
    expect(posts()).toEqual([]);
    cleanup();
    routes({ ...DATA, has_api_key: false });
    await renderView('setup');
    await clickText('APIキーを発行');
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(posts()).toEqual([{ action: 'regenerate_key' }]);
  });

  it('連携の ON/OFF を保存', async () => {
    await renderView('setup');
    await act(async () => { fireEvent.click(toggles()[0]); });
    await clickText('設定を保存する');
    expect(posts()).toMatchSnapshot();
    expect(toastCalls).toEqual(['success:マイクラ連携の設定を保存しました（アドオンには次のハートビートで反映されます）']);
  });

  it('ログ送信: チャンネルとテスト送信', async () => {
    await renderView('logs');
    expect(screen.getByLabelText('入退出ログチャンネル').querySelectorAll('option').length).toBe(3);
    await change(screen.getByLabelText('取引ログチャンネル'), 'c3');
    await clickText('テスト送信');
    await change(screen.getByLabelText('入退出ログチャンネル'), '');
    await clickText('テスト送信');
    await clickText('設定を保存する');
    expect(posts()).toMatchSnapshot();
    expect(toastCalls).toEqual(['success:テストメッセージを送信しました', 'error:チャンネルを選択してください',
      'success:マイクラ連携の設定を保存しました（アドオンには次のハートビートで反映されます）']);
  });

  it('保存・テスト送信の失敗', async () => {
    routes(DATA, { [`POST ${U}`]: () => ({ status: 400, json: { error: '権限がありません' } }) });
    await renderView('logs');
    await clickText('テスト送信');
    await clickText('設定を保存する');
    expect(toastCalls).toEqual(['error:権限がありません', 'error:保存に失敗しました: 権限がありません']);
  });

  it('通貨: 切り替えと売却価格の編集', async () => {
    await renderView('currency');
    await act(async () => { toggles().forEach((t) => fireEvent.click(t)); });
    const items = () => screen.getAllByPlaceholderText('minecraft:diamond');
    await clickText('アイテムを追加');
    await change(items()[2], ' minecraft:emerald ');
    await change(screen.getAllByPlaceholderText('表示名（例: ダイヤモンド）')[2], ' エメ ');
    await change(screen.getAllByPlaceholderText('価格')[2], '1a.2');
    await clickText('アイテムを追加');
    await act(async () => { fireEvent.click(screen.getAllByTitle('削除')[1]); });
    await clickText('設定を保存する');
    expect(posts()).toMatchSnapshot();
  });

  it('ロビー: 座標が数値でなければ保存しない', async () => {
    await renderView('lobby');
    await change(screen.getAllByPlaceholderText('0.5')[0], '');
    await clickText('設定を保存する');
    expect(toastCalls).toEqual(['error:ロビーの座標は X・Y・Z すべてを数値で入力してください']);
    expect(posts()).toEqual([]);
    await change(screen.getAllByPlaceholderText('0.5')[0], '-1x2.5');
    await change(screen.getByRole('combobox'), 'minecraft:the_end');
    await clickText('設定を保存する');
    await act(async () => { fireEvent.click(toggles()[0]); });
    await change(screen.getByPlaceholderText('64'), 'abc');
    await clickText('設定を保存する');
    expect(posts()).toMatchSnapshot();
  });
});
