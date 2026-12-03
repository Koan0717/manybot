/**
 * 招待と評価期間ページのテスト。設定の表示と保存（登録のしかた・性別ロール・日数）、パネル設置、
 * 招待の一覧（絞り込み・取り消し）と、送る内容・エラー表示を確かめる。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';
import { DEFAULT_REFERRAL_SETTINGS } from '@/lib/referral';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/PageHeader', () => ({ default: ({ title }: any) => <header><h1>{title}</h1></header> }));
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  ),
}));
vi.mock('@/components/RoleSelect', () => ({
  default: ({ label, value, onChange, roles }: any) => (
    <select multiple aria-label={label} value={value} onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))}>
      {roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
  ),
}));

import ReferralPage from './page';

const A = '/api/guilds/55/referral';
const ROLE = { man: '300000000000000001', woman: '300000000000000002' };
const U = { a: '100000000000000001', b: '100000000000000002', c: '100000000000000003' };
const CH = '200000000000000001';
const REFS = [
  { invitee_id: U.a, inviter_id: U.b, status: 'established', gender: 'female', bonus_days: 3, created_at: '2026-12-02' },
  { invitee_id: U.c, inviter_id: U.b, status: 'pending', gender: null, bonus_days: 0, created_at: '2026-12-01' },
];

let calls: ReturnType<typeof mockFetch>;
let data: any;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${A}`]: () => ({ json: data }),
    'GET /api/guilds/55/roles': () => ({ json: [{ id: '55', name: '@everyone' }, { id: ROLE.man, name: '男' }, { id: ROLE.woman, name: '女' }] }),
    'GET /api/guilds/55/channels': () => ({ json: [{ id: CH, name: '招待', type: 0 }, { id: '9', name: 'VC', type: 2 }] }),
    [`POST ${A}`]: () => ({ json: { success: true } }),
    [`PUT ${A}`]: () => ({ json: { success: true } }),
    [`DELETE ${A}?invitee_id=${U.a}`]: () => ({ json: { success: true, reverted_days: 3 } }),
    [`DELETE ${A}?invitee_id=${U.c}`]: () => ({ json: { success: true, reverted_days: 0 } }),
    ...over,
  });
}
const sent = (method: string) => calls.filter((c) => c.method === method).map((c) => c.body);

async function renderPage() {
  const r = render(<ReferralPage params={{ guild_id: '55' }} />);
  await screen.findByText('招待と評価期間');
  return r;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const btn = (name: string) => screen.getByRole('button', { name });
const rows = () => Array.from(document.querySelectorAll('[data-referral]')).map((r) => Array.from(r.querySelectorAll('td')).slice(0, 4).map((td) => td.textContent));

beforeEach(() => {
  toastCalls.length = 0;
  data = { settings: { ...DEFAULT_REFERRAL_SETTINGS, female_role_ids: [ROLE.woman] }, referrals: REFS, names: { [U.a]: 'あい', [U.b]: 'べー' } };
  routes();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('招待と評価期間ページ', () => {
  it('今の設定と招待の一覧を出し、変えて保存する', async () => {
    await renderPage();
    expect((screen.getByRole('radio', { name: /本人が選んで、招待した人が承認/ }) as HTMLInputElement).checked).toBe(true);
    const woman = screen.getByRole('listbox', { name: '女性のロール' }) as HTMLSelectElement;
    expect(Array.from(woman.options).map((o) => [o.textContent, o.selected])).toEqual([['男', false], ['女', true]]);
    expect(rows()).toEqual([['あい', 'べー', '成立（女性）', '+3日'], [U.c, 'べー', '承認待ち', '-']]);

    await click(screen.getByRole('radio', { name: /本人が選ぶだけ/ }));
    await click(screen.getByLabelText('招待の登録を受け付ける'));
    const man = screen.getByRole('listbox', { name: '男性のロール' }) as HTMLSelectElement;
    man.options[0].selected = true;
    await act(async () => { fireEvent.change(man); });
    await change(screen.getByLabelText('男性の日数'), '4');
    await change(screen.getByLabelText('上限の日数'), '20');
    await click(btn('設定を保存'));
    expect(sent('POST')).toEqual([{
      enabled: false, mode: 'select', male_role_ids: [ROLE.man], female_role_ids: [ROLE.woman],
      male_days: 4, female_days: 3, other_days: 0, max_bonus_days: 20,
      reward_enabled: false, reward_mode: 'per_person', reward_per_person: 0, reward_milestones: [],
    }]);
    expect(toastCalls).toEqual(['success:保存しました']);
  });

  it('報酬: 1人ごと', async () => {
    await renderPage();
    expect(screen.queryByRole('radiogroup', { name: '報酬の出し方' })).toBe(null);
    await click(screen.getByLabelText('招待が成立したら、招待した人に通貨を出す'));
    expect((screen.getByRole('radio', { name: /1人ごとに/ }) as HTMLInputElement).checked).toBe(true);
    await change(screen.getByLabelText('1人あたりの報酬'), '500');
    await click(btn('設定を保存'));
    expect(sent('POST')[0]).toMatchObject({ reward_enabled: true, reward_mode: 'per_person', reward_per_person: 500, reward_milestones: [] });
  });

  it('報酬: 人数の達成で（段階を足す・直す・消す）', async () => {
    data.settings = { ...data.settings, reward_enabled: true, reward_mode: 'milestone', reward_milestones: [{ count: 3, amount: 500 }] };
    await renderPage();
    expect(screen.queryByLabelText('1人あたりの報酬')).toBe(null);
    expect((screen.getByLabelText('1段目の人数') as HTMLInputElement).value).toBe('3');
    await click(btn('段階を追加'));
    expect([(screen.getByLabelText('2段目の人数') as HTMLInputElement).value, (screen.getByLabelText('2段目の報酬') as HTMLInputElement).value]).toEqual(['4', '500']);
    await change(screen.getByLabelText('2段目の人数'), '10');
    await change(screen.getByLabelText('2段目の報酬'), '3000');
    expect((screen.getByLabelText('1段目の人数') as HTMLInputElement).value).toBe('3');
    await click(btn('段階を追加'));
    await click(btn('2段目を消す'));
    await click(btn('設定を保存'));
    expect(sent('POST')[0].reward_milestones).toEqual([{ count: 3, amount: 500 }, { count: 11, amount: 3000 }]);
    await click(screen.getByRole('radio', { name: /1人ごとに/ }));
    expect(screen.queryByText('段階を追加')).toBe(null);
  });

  it('報酬: 段階は20個まで。空から足すと1人・100通貨', async () => {
    data.settings = { ...data.settings, reward_enabled: true, reward_mode: 'milestone', reward_milestones: [] };
    await renderPage();
    await click(btn('段階を追加'));
    expect([(screen.getByLabelText('1段目の人数') as HTMLInputElement).value, (screen.getByLabelText('1段目の報酬') as HTMLInputElement).value]).toEqual(['1', '100']);
    for (let i = 0; i < 19; i++) await click(btn('段階を追加'));
    expect(document.querySelectorAll('[data-milestone]').length).toBe(20);
    expect(screen.queryByText('段階を追加')).toBe(null);
  });

  it('招待した人ごと: 人数・内訳・報酬を出し、開くと招待した人が見える。名前で探せる', async () => {
    data.referrals = [...REFS, { invitee_id: U.b, inviter_id: U.a, status: 'approved', gender: null, bonus_days: 0, created_at: '2026-12-03T10:00:00Z' }];
    data.rewards = { [U.b]: 1500 };
    await renderPage();
    const cells = (id: string) => Array.from(document.querySelector(`[data-inviter="${id}"]`)!.querySelectorAll('td')).map((td) => td.textContent);
    expect(Array.from(document.querySelectorAll('[data-inviter]')).map((r) => r.getAttribute('data-inviter'))).toEqual([U.b, U.a]);
    expect(cells(U.b)).toEqual(['べー', '1人', '男0・女1', '1', '0', '+3日', '1,500']);
    expect(cells(U.a)).toEqual(['あい', '0人', '男0・女0', '0', '1', '+0日', '0']);
    expect(document.querySelector('[data-detail]')).toBe(null);
    await click(document.querySelector(`[data-inviter="${U.b}"]`)!);
    const detail = document.querySelector(`[data-detail="${U.b}"]`)!;
    expect(Array.from(detail.querySelectorAll('li')).map((li) => Array.from(li.querySelectorAll('span')).map((x) => x.textContent))).toEqual([
      ['2026/12/02', 'あい', '成立（女性）', '+3日'],
      ['2026/12/01', U.c, '承認待ち', '-'],
    ]);
    await click(document.querySelector(`[data-inviter="${U.a}"]`)!);
    expect(Array.from(document.querySelectorAll('[data-detail]')).map((d) => d.getAttribute('data-detail'))).toEqual([U.a]);
    await click(document.querySelector(`[data-inviter="${U.a}"]`)!);
    expect(document.querySelector('[data-detail]')).toBe(null);

    const search = screen.getByPlaceholderText('名前・IDで探す（招待された人でも）');
    await change(search, 'あい');
    expect(Array.from(document.querySelectorAll('[data-inviter]')).map((r) => r.getAttribute('data-inviter'))).toEqual([U.b, U.a]);
    await change(search, U.c.slice(-3));
    expect(Array.from(document.querySelectorAll('[data-inviter]')).map((r) => r.getAttribute('data-inviter'))).toEqual([U.b]);
    await change(search, 'いない人');
    expect(screen.getByText('見つかりません。')).toBeTruthy();
  });

  it('保存・取得に失敗したとき', async () => {
    routes({ [`POST ${A}`]: () => ({ status: 400, json: { error: '男性の日数は0〜365の整数で入力してください' } }) });
    await renderPage();
    await change(screen.getByLabelText('男性の日数'), '');
    await click(btn('設定を保存'));
    expect(sent('POST')[0].male_days).toBe('');
    expect(toastCalls).toEqual(['error:保存に失敗しました: 男性の日数は0〜365の整数で入力してください']);
    cleanup();
    toastCalls.length = 0;
    routes({ [`GET ${A}`]: () => ({ status: 500, json: { error: 'DB エラー' } }) });
    await renderPage();
    expect(toastCalls).toEqual(['error:設定の取得に失敗しました: DB エラー']);
  });

  it('パネルを設置する（文字チャンネルだけ選べる）', async () => {
    await renderPage();
    const select = screen.getByRole('combobox', { name: '設置するチャンネル' }) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['-', '招待']);
    expect(btn('設置').hasAttribute('disabled')).toBe(true);
    await change(select, CH);
    await click(btn('設置'));
    expect(sent('PUT')).toEqual([{ channel_id: CH }]);
    expect(toastCalls).toEqual(['success:数秒でパネルが設置されます']);
  });

  it('状態で絞り込む', async () => {
    await renderPage();
    const filter = screen.getByRole('combobox', { name: '状態で絞り込む' }) as HTMLSelectElement;
    expect(Array.from(filter.options).map((o) => o.textContent)).toEqual(['すべて（2）', '承認待ち（1）', '入界待ち（0）', '成立（1）']);
    await change(filter, 'pending');
    expect(rows().map((r) => r[0])).toEqual([U.c]);
    await change(filter, 'approved');
    expect(screen.getByText('まだ招待はありません。')).toBeTruthy();
  });

  it('取り消しは確かめてから送り、戻した日数を知らせる', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await renderPage();
    await click(screen.getAllByRole('button', { name: '取り消す' })[0]);
    expect(confirm).toHaveBeenCalledWith('あい さんの招待（招待した人: べー）を取り消しますか？\nべー さんの評価期間から 3日 を戻します。');
    expect(sent('DELETE')).toEqual([]);
    confirm.mockReturnValue(true);
    data = { ...data, referrals: [REFS[1]] };
    await click(screen.getAllByRole('button', { name: '取り消す' })[0]);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${A}?invitee_id=${U.a}`]);
    expect(toastCalls).toEqual(['success:取り消して、評価期間を 3日 戻しました']);
    expect(rows().map((r) => r[0])).toEqual([U.c]);
    await click(screen.getAllByRole('button', { name: '取り消す' })[0]);
    expect(confirm).toHaveBeenLastCalledWith(`${U.c} さんの招待（招待した人: べー）を取り消しますか？`);
    expect(toastCalls[1]).toBe('success:取り消しました');
  });

  it('取り消しに失敗したとき', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    routes({ [`DELETE ${A}?invitee_id=${U.a}`]: () => ({ status: 404, json: { error: '招待が見つかりません' } }) });
    await renderPage();
    await click(screen.getAllByRole('button', { name: '取り消す' })[0]);
    expect(toastCalls).toEqual(['error:取り消しに失敗しました: 招待が見つかりません']);
  });
});
