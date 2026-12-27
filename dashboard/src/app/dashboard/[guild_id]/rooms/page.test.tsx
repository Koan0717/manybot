/**
 * VCルーム・宿設定ページのテスト。表示（読み込んだ設定の反映）・時間ボタンの切り替え・料金の入力・保存で送る内容・
 * パネル設置を確かめる。ファイルを分けるなどのリファクタリングの前後で、描画と送る内容が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/PageHeader', () => ({ default: ({ title, subtitle }: any) => <header><h1>{title}</h1><p>{subtitle}</p></header> }));
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ),
}));

import RoomsSettingsPage from './page';

const U = '/api/guilds/55/rooms';
const CHANNELS = [{ id: 't1', name: '雑談', type: 0 }, { id: 'v1', name: 'ボイス', type: 2 }, { id: 'k1', name: '宿カテゴリ', type: 4 }];
const SAVED = {
  ROOM_PRICES: { 宿: { '12': { price: 111, duration_hours: 12 } }, 不明な部屋: { '1': { price: 1 } }, ゲームVC: { '99': { price: 5 } } },
  toggles: { ENABLE_PRICE_NEW_MEMBER: true, DISABLE_12H_INN: true, ROOM_STREAM_GAME_VC: false, ROOM_STREAM_INN: null as any },
  roomPanelConfigs: { inn: { allowTemp: false, allowMainSub: true, categoryId: 'k1' } },
  role_prices: [
    { role_key: 'NEW_MEMBER_ROLE', room_type: '高級宿', duration: '24', price: 4321 },
    { role_key: 'NEW_MEMBER_ROLE', room_type: '高級宿', duration: '6', price: 1 },
    { role_key: 'UNKNOWN', room_type: '宿', duration: '12', price: 1 },
  ],
};

let calls: ReturnType<typeof mockFetch>;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${U}`]: () => ({ json: SAVED }),
    'GET /api/guilds/55/channels': () => ({ json: CHANNELS }),
    [`POST ${U}`]: () => ({ json: { success: true } }),
    ...over,
  });
}
const posts = () => calls.filter((c) => c.method === 'POST').map((c) => c.body);

async function renderPage() {
  const r = render(<RoomsSettingsPage params={{ guild_id: '55' }} />);
  await screen.findByText('VCルーム・宿設定');
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const durationToggle = (label: string, hours: number) => {
  const h3 = screen.getByText(`${label}の時間ボタン設定`, { exact: false }).closest('div')!;
  const card = Array.from(h3.querySelectorAll('h4')).find((h) => h.textContent!.startsWith(`${hours}時間ボタンをOFF`))!.closest('.rounded-lg')!;
  return card.querySelector('input[type=checkbox]') as HTMLInputElement;
};
const panelRow = (name: string) => screen.getByText(name, { selector: 'h3' }).closest('.rounded.border')! as HTMLElement;

beforeEach(() => {
  toastCalls.length = 0;
  routes();
});
afterEach(cleanup);

describe('VCルーム・宿設定ページ', () => {
  it('読み込んだ設定を反映して表示する', async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('読み込み中の表示', () => {
    (globalThis as any).fetch = () => new Promise(() => {});
    const { container } = render(<RoomsSettingsPage params={{ guild_id: '55' }} />);
    expect(container.textContent).toBe('読み込み中...');
  });

  it('読み込みに失敗したらエラーを出し、既定値で表示する', async () => {
    (globalThis as any).fetch = async () => { throw new Error('offline'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = await renderPage();
    spy.mockRestore();
    expect(screen.getByText('データの取得に失敗しました')).toBeTruthy();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('読み込んだ設定をそのまま保存する', async () => {
    await renderPage();
    await click(screen.getByRole('button', { name: '価格設定を保存' }));
    expect(posts()).toMatchSnapshot();
    expect(toastCalls).toEqual(['success:価格設定を保存しました']);
  });

  it('時間ボタンは両方OFFにできない', async () => {
    await renderPage();
    await click(durationToggle('一般宿', 24));
    expect(toastCalls).toEqual(['toast:両方をOFFにすることは出来ません。もう一方のOFF設定を解除しました。']);
    expect(durationToggle('一般宿', 12).checked).toBe(false);
    expect(durationToggle('一般宿', 24).checked).toBe(true);
    await click(durationToggle('ゲームVC', 6));
    await click(durationToggle('一般宿', 24));
    await click(screen.getByRole('button', { name: '設定を保存' }));
    const t = posts()[0].toggles;
    expect([t.DISABLE_12H_INN, t.DISABLE_24H_INN, t.DISABLE_2H_GAMEVC, t.DISABLE_6H_GAMEVC, t.DISABLE_12H_GAMEVC]).toEqual([false, false, false, true, false]);
  });

  it('料金・ロール別料金・スイッチを変えて保存する', async () => {
    const { container } = await renderPage();
    const priceInputs = () => Array.from(container.querySelectorAll('input[type=number]')) as HTMLInputElement[];
    await change(priceInputs()[0], '2222');
    await change(priceInputs()[1], 'abc');
    // 仮メンバーの特別料金は有効なので入力欄が出ている。本・準メンバーを有効にすると入力欄が増える
    const before = priceInputs().length;
    const mainSub = screen.getByText('本・準メンバーロール 特別料金').closest('.rounded-lg')!.querySelector('input')!;
    await click(mainSub);
    expect(priceInputs().length).toBe(before + 10);
    const newMemberCard = screen.getByText('仮メンバーロール 特別料金').closest('.rounded-lg')!;
    await change(newMemberCard.querySelector('input[type=number]')!, '77');
    const mainSubCard = screen.getByText('本・準メンバーロール 特別料金').closest('.rounded-lg')!;
    await change(mainSubCard.querySelectorAll('input[type=number]')[3], '55');
    await click(screen.getByText('本・準メンバーの宿無料化').closest('.rounded-lg')!.querySelector('input')!);
    await click(screen.getByText('評価落ちの宿VCテキスト書き込み許可').closest('.rounded-lg')!.querySelector('input')!);
    await click(screen.getByText('カスタムVC', { selector: 'span.text-white' }).closest('label')!.querySelector('input')!);
    await click(screen.getByRole('button', { name: '価格設定を保存' }));
    expect(posts()).toMatchSnapshot();
  });

  it('保存に失敗したらエラーを出す', async () => {
    routes({ [`POST ${U}`]: () => ({ status: 500, json: { error: 'DB が落ちています' } }) });
    await renderPage();
    await click(screen.getByRole('button', { name: '価格設定を保存' }));
    expect(screen.getByText('価格設定の保存に失敗しました: DB が落ちています')).toBeTruthy();
    expect(toastCalls).toEqual(['error:保存に失敗しました: DB が落ちています']);
  });

  it('パネルごとの設定を開いて変え、保存する', async () => {
    const { container } = await renderPage();
    const inn = panelRow('一般宿作成パネル');
    await click(inn.querySelector('button')!);
    expect(inn.innerHTML).toMatchSnapshot();
    const [allowTemp] = Array.from(inn.querySelectorAll('input[type=checkbox]'));
    await click(allowTemp);
    await change(screen.getByRole('combobox', { name: '作成先のカテゴリー' }), '');
    const game = panelRow('ゲームVC作成パネル');
    await click(game.querySelector('button')!);
    await click(game.querySelector('input[type=checkbox]')!);
    expect(panelRow('賭博VC作成パネル').querySelector('button')!.textContent).toBe('パネルを設置');
    await click(Array.from(game.querySelectorAll('button')).find((b) => b.textContent === '設定を保存')!);
    const body = posts()[0];
    expect(body.ROOM_PANEL_CONFIGS.inn).toEqual({ allowTemp: true, allowMainSub: true, categoryId: '' });
    expect(body.toggles.ENABLE_GAME_VC_HOURLY).toBe(false);
    await click(inn.querySelector('button')!);
    expect(inn.textContent).toContain('設定を開く');
    expect(container.querySelectorAll('h4').length).toBeGreaterThan(0);
  });

  it('パネルを設置する（文字チャンネルだけ選べる）', async () => {
    await renderPage();
    const row = panelRow('カスタムVC作成パネル');
    const select = row.querySelector('select')!;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', '雑談']);
    const deploy = Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'パネルを設置')!;
    expect(deploy.disabled).toBe(true);
    await change(select, 't1');
    await click(deploy);
    expect(posts()).toEqual([{ action: 'deploy_panel', channel_id: 't1', panel_type: 'custom_vc' }]);
    expect(toastCalls).toEqual(['success:Botにパネル設置をリクエストしました！数秒以内にDiscordにパネルが送信されます。']);
  });

  it('パネル設置に失敗したらエラーを出す', async () => {
    routes({ [`POST ${U}`]: () => ({ status: 400, json: { error: 'Bot がオフライン' } }) });
    await renderPage();
    const row = panelRow('賭博VC作成パネル');
    await change(row.querySelector('select')!, 't1');
    await click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'パネルを設置')!);
    expect(toastCalls).toEqual(['error:パネルの設置リクエストに失敗しました: Bot がオフライン']);
  });
});
