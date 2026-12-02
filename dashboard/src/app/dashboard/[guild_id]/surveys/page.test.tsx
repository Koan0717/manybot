/**
 * アンケートページのテスト。一覧・作成と編集・結果と投稿の3つの画面の表示と、保存・削除・投稿・CSV で送る内容を確かめる。
 * ファイルを分けるなどのリファクタリングの前後で、描画と送る内容が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

const sync = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('next/navigation', () => ({ useParams: () => ({ guild_id: '42' }) }));
vi.mock('framer-motion', async () => (await import('@/test/mocks')).framerMotion());
vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/lib/useSyncStatus', () => ({
  useSyncStatus: () => ({
    state: 'idle', botOnline: true,
    reset: () => sync.calls.push('reset'),
    startPolling: (id: any) => sync.calls.push(['poll', id]),
  }),
  SyncBadge: ({ state }: any) => <span data-stub="SyncBadge">{state}</span>,
  SyncStatusCards: () => <div data-stub="SyncStatusCards" />,
}));
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ),
}));

import SurveysPage from './page';

const B = '/api/guilds/42/surveys';
const CHANNELS = [{ id: 'c0', name: '雑談', type: 0 }, { id: 'c2', name: 'ボイス', type: 2 }, { id: 'c5', name: 'お知らせ', type: 5 }, { id: 'c15', name: 'フォーラム', type: 15 }];
const Q = [
  { id: 'q1', type: 'single', title: '好きな色', description: '', required: true, options: ['赤', '青', '緑'] },
  { id: 'q2', type: 'multi', title: '参加できる曜日', description: '複数可', required: false, options: ['土', '日'] },
  { id: 'q3', type: 'text', title: 'ひとこと', description: '', required: false },
];
const SURVEYS = [
  { id: 1, title: '色のアンケート', description: '説明文\n2行目', questions: Q, is_anonymous: false, allow_edit: true, is_open: true,
    closes_at: '2099-01-02T03:04:00Z', button_label: '答える', channel_id: 'c5', message_id: 'm1', response_count: 3 },
  { id: 2, title: '終わったアンケート', description: '', questions: [Q[0]], is_anonymous: true, allow_edit: false, is_open: true,
    closes_at: '2000-01-01T00:00:00Z', button_label: '回答する', channel_id: null, message_id: null },
];
const RESPONSES = [
  { id: 11, user_id: '900', user_name: 'たろう', answers: { q1: '赤', q2: ['土', '日'], q3: 'たのしみ "です"' }, created_at: '2026-01-01T00:00:00Z', updated_at: null },
  { id: 12, user_id: '901', user_name: 'はなこ', answers: { q1: '青', q2: ['日'], q3: '  ' }, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T12:00:00Z' },
  { id: 13, user_id: null, user_name: 'じろう', answers: { q1: '赤' }, created_at: null, updated_at: null },
];

let calls: ReturnType<typeof mockFetch>;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${B}`]: () => ({ json: SURVEYS }),
    'GET /api/guilds/42/channels': () => ({ json: CHANNELS }),
    [`GET ${B}/1`]: () => ({ json: { survey: SURVEYS[0], responses: RESPONSES } }),
    [`GET ${B}/7`]: () => ({ json: { survey: { ...SURVEYS[0], id: 7 }, responses: [] } }),
    [`POST ${B}`]: (b) => ({ json: { success: true, survey: { id: b.id ?? 7 }, sync_request_id: 99 } }),
    [`POST ${B}/1`]: (b) => ({ json: { success: true, ...(b.action === 'post_panel' ? { sync_request_id: 5 } : {}) } }),
    [`DELETE ${B}/1`]: () => ({ json: { success: true } }),
    ...over,
  });
}
const sent = (method = 'POST') => calls.filter((c) => c.method === method).map((c) => [c.url, c.body]);

async function renderPage() {
  const r = render(<SurveysPage />);
  await screen.findByText('アンケート');
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };

let confirmAnswer = true;
beforeEach(() => {
  toastCalls.length = 0;
  sync.calls.length = 0;
  confirmAnswer = true;
  (window as any).confirm = vi.fn(() => confirmAnswer);
  let n = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000 + n++);
  vi.spyOn(Math, 'random').mockImplementation(() => 0.5);
  routes();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('アンケートページ', () => {
  it('一覧の表示', async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('アンケートが無いとき・取得に失敗したとき', async () => {
    routes({ [`GET ${B}`]: () => ({ json: [] }) });
    await renderPage();
    expect(screen.getByText('アンケートがありません。「新規作成」から作成してください。')).toBeTruthy();
    cleanup();
    routes({ [`GET ${B}`]: () => ({ status: 500, json: { error: 'DB エラー' } }) });
    await renderPage();
    expect(toastCalls).toEqual(['error:DB エラー']);
  });

  it('新規作成して保存すると結果画面に移る', async () => {
    const { container } = await renderPage();
    await click(button(/新規作成/));
    expect(sync.calls).toEqual(['reset']);
    expect(container.innerHTML).toMatchSnapshot('空の編集画面');
    const inputs = () => Array.from(container.querySelectorAll('input[type=text]')) as HTMLInputElement[];
    await change(inputs()[0], '新しいアンケート');
    await change(container.querySelector('textarea')!, '説明');
    await change(inputs()[1], '送信');
    await change(container.querySelector('input[type=datetime-local]')!, '2030-05-06T07:08');
    // Q1（単一選択）: 質問文と選択肢
    await change(screen.getByPlaceholderText('質問文'), '好きな果物');
    await change(screen.getByPlaceholderText('選択肢1'), 'りんご');
    await change(screen.getByPlaceholderText('選択肢2'), 'みかん');
    await click(button(/選択肢を追加/));
    await change(screen.getByPlaceholderText('選択肢3'), 'ぶどう');
    await click(screen.getAllByTitle('選択肢を削除')[1]);
    // 複数選択・自由記述を足し、並べ替え・種類の変更・削除をする
    await click(button(/複数選択を追加/));
    await click(button(/自由記述を追加/));
    await change(screen.getAllByPlaceholderText('質問文')[2], '感想');
    await click(screen.getAllByTitle('上へ')[2]);
    await change(container.querySelectorAll('select')[2], 'single');
    await click(screen.getAllByTitle('削除')[1]);
    await click(container.querySelectorAll('input[type=checkbox]')[3]);
    const toggles = container.querySelectorAll('input.sr-only');
    await click(toggles[1]);
    await click(toggles[2]);
    expect(screen.getByText('質問（2 / 25）')).toBeTruthy();
    await click(button('保存'));
    expect(sent()).toMatchSnapshot('保存で送る内容');
    expect(toastCalls).toEqual(['success:アンケートを作成しました']);
    expect(sync.calls).toEqual(['reset', 'reset', ['poll', 99]]);
    expect(screen.getByRole('heading', { level: 2, name: '色のアンケート' })).toBeTruthy();
  });

  it('締切を消す・保存に失敗する', async () => {
    routes({ [`POST ${B}`]: () => ({ status: 400, json: { error: 'タイトルが空です' } }) });
    const { container } = await renderPage();
    await click(screen.getAllByRole('button', { name: /編集/ })[0]);
    expect(screen.getByText(/すでに回答があります/)).toBeTruthy();
    await click(screen.getByTitle('締切をなくす'));
    expect((container.querySelector('input[type=datetime-local]') as HTMLInputElement).value).toBe('');
    await click(button('保存'));
    expect(sent()[0][1].closes_at).toBe(null);
    expect(sent()[0][1].id).toBe(1);
    expect(toastCalls).toEqual(['error:タイトルが空です']);
    await click(screen.getByText(/一覧に戻る/));
    expect(screen.getByText('終わったアンケート')).toBeTruthy();
  });

  it('結果画面の表示', async () => {
    const { container } = await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    expect(container.innerHTML).toMatchSnapshot();
    const select = screen.getByRole('combobox', { name: '送信先チャンネル' }) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', '雑談', 'お知らせ', 'フォーラム']);
    expect(select.value).toBe('c5');
  });

  it('結果画面: 回答が無いときと取得の失敗', async () => {
    routes({ [`GET ${B}/1`]: () => ({ status: 404, json: { error: '見つかりません' } }) });
    await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    expect(toastCalls).toEqual(['error:見つかりません']);
    cleanup();
    routes({ [`GET ${B}/1`]: () => ({ json: { survey: SURVEYS[0], responses: [] } }) });
    const { container } = await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    expect(screen.getAllByText('まだ回答がありません。').length).toBe(2);
    expect((button(/CSVダウンロード/) as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('table')).toBe(null);
  });

  it('Discordに投稿する', async () => {
    await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    await change(screen.getByRole('combobox', { name: '送信先チャンネル' }), '');
    await click(button(/回答パネルを投稿/));
    expect(toastCalls).toEqual(['error:送信先チャンネルを選択してください']);
    await change(screen.getByRole('combobox', { name: '送信先チャンネル' }), 'c15');
    await click(button(/回答パネルを投稿/));
    await click(button(/集計結果を投稿/));
    expect(sent()).toEqual([[`${B}/1`, { action: 'post_panel', channel_id: 'c15' }], [`${B}/1`, { action: 'post_results', channel_id: 'c15' }]]);
    expect(toastCalls.slice(1)).toEqual(['success:回答パネルの投稿をBotに依頼しました', 'success:集計結果の投稿をBotに依頼しました']);
    expect(sync.calls).toEqual(['reset', ['poll', 5], 'reset', ['poll', null]]);
  });

  it('受付の終了・回答のリセット・削除', async () => {
    await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    await click(button(/受付を終了/));
    expect(sent()[0]).toEqual([B, { ...SURVEYS[0], is_open: false }]);
    expect(toastCalls).toEqual(['success:受付を終了しました']);
    confirmAnswer = false;
    await click(button(/回答をリセット/));
    await click(button(/このアンケートを削除/));
    expect(sent().length).toBe(1);
    expect(sent('DELETE')).toEqual([]);
    confirmAnswer = true;
    await click(button(/回答をリセット/));
    expect(sent()[1]).toEqual([`${B}/1`, { action: 'clear_responses' }]);
    await click(button(/このアンケートを削除/));
    expect(sent('DELETE')).toEqual([[`${B}/1`, undefined]]);
    expect(toastCalls.slice(1)).toEqual(['success:回答を削除しました', 'success:削除しました']);
    expect(screen.getByRole('button', { name: /新規作成/ })).toBeTruthy();
    expect((window.confirm as any).mock.calls.map((c: any) => c[0])).toEqual([
      'このアンケートの回答をすべて削除しますか？（元に戻せません）',
      '「色のアンケート」を削除しますか？\n回答もすべて削除されます。',
      'このアンケートの回答をすべて削除しますか？（元に戻せません）',
      '「色のアンケート」を削除しますか？\n回答もすべて削除されます。',
    ]);
  });

  it('CSV をダウンロードする（匿名なら ID の列を出さない）', async () => {
    const blobs: Blob[] = [];
    (URL as any).createObjectURL = (b: Blob) => { blobs.push(b); return 'blob:x'; };
    (URL as any).revokeObjectURL = () => {};
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download); });
    await renderPage();
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    await click(button(/CSVダウンロード/));
    routes({ [`GET ${B}/1`]: () => ({ json: { survey: { ...SURVEYS[0], is_anonymous: true }, responses: RESPONSES } }) });
    await click(screen.getByText(/一覧に戻る/));
    await click(screen.getAllByRole('button', { name: /結果・投稿/ })[0]);
    await click(button(/CSVダウンロード/));
    expect(clicks).toEqual(['survey_1.csv', 'survey_1.csv']);
    // 先頭の BOM（Excel で文字化けしないため）も確かめるので、バイト列から読む
    const texts = await Promise.all(blobs.map((b) => new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(fr.result as ArrayBuffer));
      fr.readAsArrayBuffer(b);
    })));
    expect(texts.every((t) => t.startsWith('\ufeff'))).toBe(true);
    expect(texts).toMatchSnapshot();
  });
});
