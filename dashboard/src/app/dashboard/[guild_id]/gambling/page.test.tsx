/**
 * ギャンブル設定ページのテスト。各タブの表示・グラフに渡す確率・保存で送る内容・パネル送信を確かめる。
 * ファイルを分けるなどのリファクタリングの前後で、描画される HTML と送る内容が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

vi.mock('next/navigation', () => ({ useParams: () => ({ guild_id: '123' }) }));
vi.mock('framer-motion', async () => (await import('@/test/mocks')).framerMotion());
vi.mock('recharts', async () => (await import('@/test/mocks')).recharts());
vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ value, onChange, channels }: any) => (
    <select data-testid="channel-select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ),
}));

import GamblingSettingsPage from './page';

const SAVED = {
  GAMBLE_MAX_PLAYS: 20,
  GAMBLE_TAX_ENABLED: true,
  GAMBLE_TAX_RATE: 0.1,
  GAMBLE_CHINCHIRO_MUL_PINZORO: 7,
  GAMBLE_SLOT_RATE_7: 0.01,
  GAMBLE_ROULETTE_WIN_RATE_36X: 0.03,
  GAMBLE_HORSE_RATE_WIN_TAN: 0.25,
  GAMBLE_HIGHLOW_MAX_STREAK: 4,
  GAMBLE_HIGHLOW_STREAK_MULS: '2,,5',
  GAMBLE_HIGHLOW_STREAK_WIN_RATES: '0.5,,0.3',
  GAMBLE_COINFLIP_SHOW_STATS: false,
};
const CHANNELS = [
  { id: '1', name: 'カジノ', type: 0 },
  { id: '2', name: 'ボイス', type: 2 },
  { id: '3', name: 'フォーラム', type: 15 },
];

let calls: ReturnType<typeof mockFetch>;

function setup(overrides: Record<string, any> = {}) {
  calls = mockFetch({
    'GET /api/guilds/123/gambling': () => ({ json: SAVED }),
    'GET /api/guilds/123/channels': () => ({ json: CHANNELS }),
    'POST /api/guilds/123/gambling': () => ({ json: { success: true } }),
    'POST /api/guilds/123/gambling/panel': () => ({ json: { success: true } }),
    ...overrides,
  });
}

async function renderPage() {
  const view = render(<GamblingSettingsPage />);
  await screen.findByText('ギャンブル設定');
  return view;
}

async function openTab(label: string) {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: label })));
}

beforeEach(() => {
  toastCalls.length = 0;
  setup();
});
afterEach(cleanup);

const TABS = ['共通設定', 'チンチロ', 'コイントス', 'スロット', 'ブラックジャック', 'ルーレット', '競馬', 'High & Low'];

describe('ギャンブル設定ページ', () => {
  it.each(TABS)('%s タブの表示', async (label) => {
    const { container } = await renderPage();
    await openTab(label);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it.each(['3倍賭け', '1点賭け'])('ルーレットのグラフ切り替え (%s)', async (label) => {
    const { container } = await renderPage();
    await openTab('ルーレット');
    await openTab(label);
    expect(container.querySelector('[data-recharts="pie"]')?.getAttribute('data-values')).toMatchSnapshot();
  });

  it('競馬のグラフ切り替え (複勝)', async () => {
    const { container } = await renderPage();
    await openTab('競馬');
    await openTab('🥉 複勝');
    expect(container.querySelector('[data-recharts="pie"]')?.getAttribute('data-values')).toMatchSnapshot();
  });

  it('読み込んだ設定をそのまま保存すると、連勝ごとの表を埋めて送る', async () => {
    await renderPage();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '設定を保存' })));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchSnapshot();
    expect(toastCalls).toEqual(['success:設定を保存しました！']);
  });

  it('入力を変えて保存する', async () => {
    const { container } = await renderPage();
    await openTab('共通設定');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '有効 (ON)' })));
    const maxPlays = container.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => fireEvent.change(maxPlays, { target: { value: '35' } }));
    await openTab('High & Low');
    const inputs = container.querySelectorAll('input[type="number"]');
    await act(async () => fireEvent.change(inputs[inputs.length - 1], { target: { value: '12' } }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '設定を保存' })));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body.GAMBLE_MAX_PLAYS).toBe(35);
    expect(post?.body.GAMBLE_TAX_ENABLED).toBe(false);
    expect(post?.body).toMatchSnapshot();
  });

  it('保存に失敗したらエラーを出す', async () => {
    setup({ 'POST /api/guilds/123/gambling': () => ({ status: 500, json: { error: 'DB が落ちています' } }) });
    await renderPage();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '設定を保存' })));
    expect(screen.getByText('設定の保存に失敗しました: DB が落ちています')).toBeTruthy();
    expect(toastCalls).toEqual(['error:保存に失敗しました: DB が落ちています']);
  });

  it('読み込みに失敗したら既定値で表示する', async () => {
    setup({ 'GET /api/guilds/123/gambling': () => ({ status: 500, json: {} }) });
    const { container } = await renderPage();
    await openTab('スロット');
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('パネルを送信する（文字・フォーラムなどのチャンネルだけを選べる）', async () => {
    await renderPage();
    const select = screen.getByTestId('channel-select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', 'カジノ', 'フォーラム']);
    await act(async () => fireEvent.change(screen.getByDisplayValue('🎲 チンチロリン'), { target: { value: 'horse' } }));
    await act(async () => fireEvent.change(select, { target: { value: '3' } }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'パネルを送信' })));
    expect(calls.find((c) => c.url.endsWith('/panel'))?.body).toEqual({ channel_id: '3', channel_type: 15, game_type: 'horse' });
    expect(toastCalls).toEqual(['success:ギャンブルパネルを送信しました！']);
  });
});
