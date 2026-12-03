/**
 * メンバー画面「市場」カード: 出品中の一覧・買う・自分の出品の取り下げ・持ち物から出品する。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const herb = { id: 'herb', name: '薬草', type: 'material', rank: 'common', stats: { hp: 0, atk: 0, mag: 0, def: 0 }, desc: '', hidden: false };
const sword = { ...herb, id: 'sword', name: '銅の剣', type: 'weapon' };
const title = { ...herb, id: 'hero', name: '勇者', type: 'title' };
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

  it('出品中の品物と値段、自分の出品を出す', async () => {
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" />);
    });
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toMatch(/薬草.*ミナ.*500 コイン/);
    expect(rows[1]).toMatch(/銅の剣.*自分の出品.*900/);
    expect(screen.getByText(/手数料 5%/)).toBeTruthy();
  });

  it('買う・取り下げるを送る', async () => {
    const onChanged = vi.fn();
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" onChanged={onChanged} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /買う/ }));
    });
    expect(calls.find((c) => c.path.endsWith('/market/buy'))?.body).toEqual({ id: '30' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /取り下げ/ }));
    });
    expect(calls.find((c) => c.path.endsWith('/market/cancel'))?.body).toEqual({ id: '31' });
    expect(onChanged).toHaveBeenCalled();
  });

  it('出品は持ち物から選ぶ（称号・装備中は出ない）', async () => {
    await act(async () => {
      render(<RpgMarket guildId="1" currencyName="コイン" />);
    });
    const sel = screen.getByLabelText('出品する品物') as HTMLSelectElement;
    const labels = Array.from(sel.options).map((o) => o.textContent);
    expect(labels.some((l) => l?.includes('薬草'))).toBe(true);
    expect(labels.some((l) => l?.includes('銅の剣'))).toBe(false);
    expect(labels.some((l) => l?.includes('勇者'))).toBe(false);
    await act(async () => {
      fireEvent.change(sel, { target: { value: '5' } });
      fireEvent.change(screen.getByLabelText('数'), { target: { value: '2' } });
      fireEvent.change(screen.getByLabelText('値段'), { target: { value: '300' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /出品する/ }));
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
