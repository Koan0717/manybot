/**
 * テンプレ設定ページのテスト。一覧（説明パネルとテンプレートの見本）・新規作成・編集（チャンネル変更を含む）・削除と、
 * 送る内容・エラー表示を確かめる。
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

import StickyTemplatesPage from './page';

const A = '/api/guilds/55/sticky-templates';
const CH = { tensei: '100000000000000001', jikan: '100000000000000002', zatsu: '100000000000000003', vc: '100000000000000004' };
const CHANNELS = [
  { id: CH.tensei, name: '転生依頼', type: 0 },
  { id: CH.jikan, name: '時間外転生依頼', type: 0 },
  { id: CH.zatsu, name: '雑談', type: 0 },
  { id: CH.vc, name: 'ボイス', type: 2 },
];
const TENSEI = {
  channel_id: CH.tensei,
  content: '名前：\n希望日程：',
  title: '転生について',
  panel_description: `固定時間は**21時22時23時**です。\n時間外は <#${CH.jikan}> から。`,
  panel_color: '#f1c40f',
};
const PLAIN = { channel_id: CH.jikan, content: '時間外テンプレ', title: '', panel_description: '', panel_color: '' };

let calls: ReturnType<typeof mockFetch>;
let list: any[];
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${A}`]: () => ({ json: { templates: list } }),
    'GET /api/guilds/55/channels': () => ({ json: CHANNELS }),
    [`POST ${A}`]: () => ({ json: { success: true } }),
    [`DELETE ${A}?channel_id=${CH.tensei}`]: () => ({ json: { success: true } }),
    ...over,
  });
}
const posts = () => calls.filter((c) => c.method === 'POST').map((c) => c.body);

async function renderPage() {
  const r = render(<StickyTemplatesPage params={{ guild_id: '55' }} />);
  await screen.findByText('テンプレ設定');
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const btn = (name: string) => screen.getByRole('button', { name });
const card = (channelId: string) => document.querySelector(`[data-template="${channelId}"]`) as HTMLElement;

beforeEach(() => {
  toastCalls.length = 0;
  list = [TENSEI, PLAIN];
  routes();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('テンプレ設定ページ', () => {
  it('一覧に説明パネルとテンプレートの見本を出す', async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).toMatchSnapshot();
    const preview = card(CH.tensei).querySelector('[data-testid=preview]')!;
    expect(preview.querySelector('strong')!.textContent).toBe('21時22時23時');
    expect(preview.textContent).toContain('# 時間外転生依頼');
    expect((preview.firstElementChild as HTMLElement).style.borderLeftColor).toBe('rgb(241, 196, 15)');
    expect(card(CH.jikan).querySelectorAll('[data-testid=preview] > div').length).toBe(1);
  });

  it('テンプレートが無いとき・取得に失敗したとき', async () => {
    list = [];
    await renderPage();
    expect(screen.getByText('まだテンプレートはありません。')).toBeTruthy();
    cleanup();
    routes({ [`GET ${A}`]: () => ({ status: 500, json: { error: 'DB エラー' } }) });
    await renderPage();
    expect(toastCalls).toEqual(['error:テンプレートの取得に失敗しました: DB エラー']);
  });

  it('新しく作る: 説明パネル付きで保存する。テンプレートがあるチャンネルは選べない', async () => {
    await renderPage();
    await click(btn('新しいテンプレートを作る'));
    const select = screen.getByRole('combobox', { name: '表示するチャンネル' }) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', '雑談']);
    expect(btn('保存してチャンネルに表示').hasAttribute('disabled')).toBe(true);
    await change(select, CH.zatsu);
    expect(btn('保存してチャンネルに表示').hasAttribute('disabled')).toBe(true);
    await click(screen.getByLabelText('説明パネルを表示する（テンプレートの上に出す枠付きの説明）'));
    await change(screen.getByPlaceholderText('例: 転生について'), '雑談のルール');
    const body = screen.getByPlaceholderText(/例: 転生説明会の固定時間は/);
    await change(body, '詳細は');
    await change(screen.getByRole('combobox', { name: 'チャンネルを本文に入れる' }), CH.tensei);
    expect((body as HTMLTextAreaElement).value).toBe(`詳細は<#${CH.tensei}>`);
    await click(btn('色 #e74c3c'));
    await change(screen.getByPlaceholderText(/^例: 名前：/), '話題：');
    expect(screen.getAllByTestId('preview')[0].textContent).toContain('# 転生依頼');
    await click(btn('保存してチャンネルに表示'));
    expect(posts()).toEqual([{
      channel_id: CH.zatsu, content: '話題：', title: '雑談のルール', panel_description: `詳細は<#${CH.tensei}>`,
      panel_color: '#e74c3c', original_channel_id: null,
    }]);
    expect(toastCalls).toEqual(['success:保存しました。数秒でチャンネルに表示されます']);
    expect(screen.queryByText('新しいテンプレート')).toBe(null);
    expect(calls.filter((c) => c.url === A && c.method === 'GET').length).toBe(2);
  });

  it('編集: 今の内容が入っていて、説明パネルを外して別のチャンネルへ移せる', async () => {
    await renderPage();
    await click(card(CH.tensei).querySelector('button')!);
    expect(screen.getByText('テンプレートを編集')).toBeTruthy();
    expect((screen.getByPlaceholderText('例: 転生について') as HTMLInputElement).value).toBe('転生について');
    const select = screen.getByRole('combobox', { name: '表示するチャンネル' }) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', '転生依頼', '雑談']);
    await change(select, CH.zatsu);
    expect(screen.getByText('保存すると、前のチャンネルのテンプレートは消えます。')).toBeTruthy();
    await click(screen.getByLabelText('説明パネルを表示する（テンプレートの上に出す枠付きの説明）'));
    await click(btn('保存してチャンネルに表示'));
    expect(posts()).toEqual([{
      channel_id: CH.zatsu, content: '名前：\n希望日程：', title: '', panel_description: '', panel_color: '#f1c40f', original_channel_id: CH.tensei,
    }]);
  });

  it('編集をやめる・保存に失敗したとき', async () => {
    routes({ [`POST ${A}`]: () => ({ status: 400, json: { error: 'そのチャンネルには既にテンプレートがあります' } }) });
    await renderPage();
    await click(card(CH.jikan).querySelector('button')!);
    expect(screen.getByLabelText('説明パネルを表示する（テンプレートの上に出す枠付きの説明）')).toHaveProperty('checked', false);
    await click(btn('保存してチャンネルに表示'));
    expect(toastCalls).toEqual(['error:保存に失敗しました: そのチャンネルには既にテンプレートがあります']);
    expect(screen.getByText('テンプレートを編集')).toBeTruthy();
    await click(btn('キャンセル'));
    expect(screen.queryByText('テンプレートを編集')).toBe(null);
  });

  it('削除は確かめてから送る', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await renderPage();
    const del = card(CH.tensei).querySelectorAll('button')[1];
    await click(del);
    expect(confirm).toHaveBeenCalledWith('#転生依頼 のテンプレートを削除しますか？（チャンネルに出ているものも消えます）');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    confirm.mockReturnValue(true);
    list = [PLAIN];
    await click(del);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${A}?channel_id=${CH.tensei}`]);
    expect(toastCalls).toEqual(['success:削除しました']);
    expect(card(CH.tensei)).toBe(null);
  });

  it('削除に失敗したとき', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    routes({ [`DELETE ${A}?channel_id=${CH.tensei}`]: () => ({ status: 404, json: { error: 'テンプレートが見つかりません' } }) });
    await renderPage();
    await click(card(CH.tensei).querySelectorAll('button')[1]);
    expect(toastCalls).toEqual(['error:削除に失敗しました: テンプレートが見つかりません']);
  });
});
