/**
 * メンバー画面「市場」カード: プレイヤー検索→一覧→購入モーダル、自分の出品の編集・取り下げ、新規出品。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const herb = { id: 'herb', name: '薬草', type: 'material', color: '#22c55e', rank: 'common', stats: { hp: 0, atk: 0, mag: 0, def: 0 }, desc: '', hidden: false };
const sword = { ...herb, id: 'sword', name: '銅の剣', type: 'weapon', color: '#f59e0b' };
const title = { ...herb, id: 'hero', name: '勇者', type: 'title', color: '#a855f7' };
const calls: { path: string; method: string; body: any }[] = [];
let market: any;

vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body ? JSON.parse(String(init.body)) : null });
    const ok = (d: any) => ({ ok: true, status: 200, json: async () => ({ success: true, ...d }) }) as Response;
    if (path.endsWith('/rpg/market') && method === 'GET') return ok(market);
    if (path.endsWith('/rpg/inventory'))
      return ok({
        items: [
          { inv_id: '5', item: herb, qty: 3, equipped: false },
          { inv_id: '6', item: sword, qty: 1, equipped: true },
          { inv_id: '7', item: title, qty: 1, equipped: false },
        ],
      });
    return ok({ id: '99', balance: 100 });
  },
}));

import RpgMarket from './RpgMarket';

const listing = (id: string, item: any, seller: string, price: number) => ({
  id,
  seller_id: seller,
  seller_name: seller === '1' ? 'わたし' : 'ミナ',
  item,
  qty: 2,
  price,
  expires_at: '2026-12-10T00:00:00.000Z',
});

describe('市場カード', () => {
  beforeEach(() => {
    calls.length = 0;
    market = { listings: [listing('30', herb, '2', 500)], mine: [listing('31', sword, '1', 900)], banned: false, fee_pct: 5, days: 7 };
  });
  afterEach(cleanup);

  it('出品者一覧・自分の出品・手数料を出す', async () => {
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" />);
    });
    expect(screen.getByText('ミナ')).toBeTruthy();
    expect(screen.getByText(/銅の剣/)).toBeTruthy();
    expect(screen.getByText(/手数料 5%/)).toBeTruthy();
  });

  it('プレイヤーを選んで買い、自分の出品を編集・取り下げする', async () => {
    const onChanged = vi.fn();
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" onChanged={onChanged} />);
    });
    // 出品者を開く
    await act(async () => {
      fireEvent.click(screen.getByText('ミナ'));
    });
    // 商品マスを押して詳細モーダルから購入
    await act(async () => {
      fireEvent.click(screen.getByText('薬草'));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /500 コイン で買う/ }));
    });
    expect(calls.find((c) => c.path.endsWith('/market/buy'))?.body).toEqual({ id: '30' });

    // 自分の出品を編集して値段変更
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '編集' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('銅の剣 の出品価格'), { target: { value: '1200' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
    });
    expect(calls.find((c) => c.path.endsWith('/market/update'))?.body).toEqual({ id: '31', price: 1200 });

    // 取り下げ
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '編集' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '取り下げ' }));
    });
    expect(calls.find((c) => c.path.endsWith('/market/cancel'))?.body).toEqual({ id: '31' });
    expect(onChanged).toHaveBeenCalled();
  });

  it('出品モーダルでマス目から選ぶ（称号・装備中は出ない）', async () => {
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /出品する/ }));
    });
    const modal = screen.getByText('出品するアイテムを選ぶ').closest('div.max-w-lg') as HTMLElement;
    expect(modal.textContent).toContain('薬草');
    expect(modal.textContent).not.toContain('銅の剣');
    expect(modal.textContent).not.toContain('勇者');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /薬草/ }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('出品する個数'), { target: { value: '2' } });
      fireEvent.change(screen.getByLabelText('出品する値段'), { target: { value: '300' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /選択リストに入れる/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /出品する（1 件）/ }));
    });
    expect(calls.find((c) => c.path.endsWith('/rpg/market') && c.method === 'POST')?.body).toEqual({ inv_id: '5', qty: 2, price: 300 });
  });

  it('利用停止中は出品も購入もできない', async () => {
    market.banned = true;
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" />);
    });
    expect(screen.getByText(/利用が止められています/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /買う/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /出品する/ })).toBeNull();
  });
});
