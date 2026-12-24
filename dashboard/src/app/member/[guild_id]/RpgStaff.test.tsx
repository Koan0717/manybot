/**
 * メンバー画面「ショップ管理」タブ: 従業員は運営ショップと市場の取り下げ、統括はさらに取引の取り消しと利用停止。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const herb = { id: 'herb', name: '薬草', type: 'material', rank: 'common', stats: { hp: 0, atk: 0, mag: 0, def: 0 }, desc: '', is_active: true };
const posts: any[] = [];
let view: any;
let status = 200;

vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (_path: string, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      posts.push(JSON.parse(String(init.body)));
      return { ok: true, status: 200, json: async () => ({ success: true }) } as Response;
    }
    if (status !== 200) return { ok: false, status, json: async () => ({ error: 'ショップの従業員・統括だけが使えます' }) } as Response;
    return { ok: true, status: 200, json: async () => ({ success: true, ...view }) } as Response;
  },
}));

import RpgStaff from './RpgStaff';

const row = (id: string, st: string) => ({
  id,
  status: st,
  seller_id: '7',
  seller_name: 'ミナ',
  buyer_id: st === 'sold' ? '8' : null,
  buyer_name: st === 'sold' ? 'リオ' : null,
  item_id: 'herb',
  item_name: '薬草',
  qty: 2,
  price: 500,
  created_at: '2026-12-01T00:00:00.000Z',
  closed_at: null,
});

describe('ショップ管理タブ', () => {
  beforeEach(() => {
    posts.length = 0;
    status = 200;
    vi.stubGlobal('confirm', () => true);
    view = {
      role: 'employee',
      shop: [{ id: '9', item: herb, price: 10, stock: null, min_rank: 'none', sort: 0, is_active: true }],
      items: [herb],
      listings: [row('30', 'active'), row('31', 'sold')],
      market_log: [
        { id: '1', action: 'buy', actor_id: '8', actor_name: 'リオ', listing_id: '31', data: { price: 500 }, created_at: '2026-12-01T00:00:00.000Z' },
      ],
      bans: [],
    };
  });
  afterEach(cleanup);

  it('従業員: 運営ショップ・市場の取り下げは出るが、取り消しと利用停止は出ない', async () => {
    await act(async () => {
      render(<RpgStaff guildId="1" currencyName="コイン" />);
    });
    expect(screen.getByText(/運営ショップ/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '取り下げ' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '取り消し' })).toBeNull();
    expect(screen.queryByText(/利用停止/)).toBeNull();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('理由'), { target: { value: '規約違反' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '取り下げ' }));
    });
    expect(posts).toContainEqual({ action: 'market_remove', id: '30', reason: '規約違反' });
  });

  it('統括: 取引の取り消しと利用停止ができる', async () => {
    view.role = 'manager';
    view.bans = [{ user_id: '888888888888888888', name: 'ずる', by_id: '5', reason: '詐欺', created_at: '2026-12-01T00:00:00.000Z' }];
    await act(async () => {
      render(<RpgStaff guildId="1" currencyName="コイン" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '取り消し' }));
    });
    expect(posts).toContainEqual({ action: 'market_revert', id: '31', reason: '' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '解除' }));
    });
    expect(posts).toContainEqual({ action: 'unban', user_id: '888888888888888888' });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('止めるユーザーの ID'), { target: { value: '999999999999999999' } });
      fireEvent.change(screen.getByLabelText('理由'), { target: { value: '迷惑' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '利用を止める' }));
    });
    expect(posts).toContainEqual({ action: 'ban', user_id: '999999999999999999', reason: '迷惑' });
  });

  it('運営ショップの値段を変えて保存・やめる', async () => {
    await act(async () => {
      render(<RpgStaff guildId="1" currencyName="コイン" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '編集' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('薬草 の値段'), { target: { value: '25' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
    });
    expect(posts).toContainEqual({
      action: 'shop_save',
      id: '9',
      listing: { item_id: 'herb', shop_id: 'crystal_vein', faction_only: null, price: 25, stock: null, min_rank: 'none', sort: 0, is_active: true },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '編集' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'やめる' }));
    });
    expect(posts).toContainEqual({ action: 'shop_delete', id: '9' });
  });

  it('追加するボタンからマス目で複数選び、まとめて追加できる', async () => {
    const sword = { id: 'iron_sword', name: '鉄の剣', type: 'weapon', rank: 'common', stats: { hp: 0, atk: 5, mag: 0, def: 0 }, desc: '', is_active: true };
    view.items = [herb, sword];
    await act(async () => {
      render(<RpgStaff guildId="1" currencyName="コイン" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /追加する/ }));
    });
    const modal = screen.getByText('運営ショップにアイテムを追加').closest('div.max-w-lg') as HTMLElement;
    expect(modal.textContent).toContain('鉄の剣');
    expect(modal.textContent).toContain('薬草');

    // 鉄の剣を選んで個数3・値段240で選択リストに入れる
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /鉄の剣/ }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('足す品物の値段'), { target: { value: '240' } });
      fireEvent.click(screen.getByLabelText('無制限'));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('足す品物の個数'), { target: { value: '3' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /選択リストに入れる/ }));
    });

    // 続けて薬草も無制限・値段80で選択リストに入れる
    await act(async () => {
      fireEvent.click(modal.querySelector('button:has(> span:nth-of-type(1))') ? screen.getAllByRole('button', { name: /薬草/ })[0] : screen.getByRole('button', { name: /薬草/ }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('足す品物の値段'), { target: { value: '80' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /選択リストに入れる/ }));
    });

    // 2件まとめて追加
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /追加する（2 件）/ }));
    });

    expect(posts).toContainEqual({
      action: 'shop_save',
      id: null,
      listing: { item_id: 'iron_sword', shop_id: 'arms_forge', faction_only: null, price: 240, stock: 3, min_rank: 'none', sort: 0, is_active: true },
    });
    expect(posts).toContainEqual({
      action: 'shop_save',
      id: null,
      listing: { item_id: 'herb', shop_id: 'crystal_vein', faction_only: null, price: 80, stock: null, min_rank: 'none', sort: 0, is_active: true },
    });
  });

  it('従業員でなければ断りの文言', async () => {
    status = 403;
    await act(async () => {
      render(<RpgStaff guildId="1" currencyName="コイン" />);
    });
    expect(screen.getByText(/従業員・統括だけ/)).toBeTruthy();
  });
});
