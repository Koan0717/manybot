/**
 * RPG の各カードが読み込み失敗時に無限ロードにならず、エラー表示と「再読み込み」で復帰できることを確認する。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

let shouldFail = true;
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string) => {
    if (shouldFail) {
      return { ok: false, status: 502, json: async () => ({ error: 'Discordとの通信に失敗しました' }) } as Response;
    }
    if (path.endsWith('/rpg/shop')) {
      return { ok: true, status: 200, json: async () => ({ listings: [], rank: 'none', balance: 100, currency_name: 'コイン' }) } as Response;
    }
    if (path.endsWith('/rpg/craft')) {
      return { ok: true, status: 200, json: async () => ({ recipes: [], items: {}, have: {}, rank: 'none', balance: 100, currency_name: 'コイン' }) } as Response;
    }
    if (path.endsWith('/rpg/market')) {
      return { ok: true, status: 200, json: async () => ({ listings: [], mine: [], banned: false, fee_pct: 5, days: 7 }) } as Response;
    }
    if (path.endsWith('/rpg/inventory')) {
      return { ok: true, status: 200, json: async () => ({ items: [], profile: null, rank: 'none' }) } as Response;
    }
    if (path.endsWith('/rpg/pvp')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ opt_out: false, record: { wins: 0, losses: 0, draws: 0 }, opponents: [], ranking: [], active: null, daily_limit: 3 }),
      } as Response;
    }
    if (path.endsWith('/rpg/staff')) {
      return { ok: true, status: 200, json: async () => ({ role: 'employee', shop: [], items: [], listings: [], market_log: [], bans: [] }) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({}) } as Response;
  },
}));

import RpgShop from './RpgShop';
import RpgCraft from './RpgCraft';
import RpgMarket from './RpgMarket';
import RpgArena from './RpgArena';
import RpgItems from './RpgItems';
import RpgStaff from './RpgStaff';

describe('RPGカード読み込み失敗時の復帰', () => {
  beforeEach(() => {
    shouldFail = true;
  });
  afterEach(cleanup);

  it.each([
    ['サーバーショップ', <RpgShop key="shop" guildId="1" />, /まだ何も並んでいません/],
    ['工房', <RpgCraft key="craft" guildId="1" />, /今は作れるレシピがありません/],
    ['市場', <RpgMarket key="market" guildId="1" currencyName="コイン" />, /いまは出品がありません/],
    ['闘技場', <RpgArena key="arena" guildId="1" />, /まだ誰も戦っていません/],
    ['持ち物', <RpgItems key="items" guildId="1" />, /まだ何も持っていません/],
    ['ショップ管理', <RpgStaff key="staff" guildId="1" currencyName="コイン" />, /運営ショップ/],
  ])('%s: 失敗時にエラーと再読み込みボタンを出し、再読み込みで復帰する', async (_name, node, okText) => {
    await act(async () => {
      render(node);
    });
    expect(screen.getByText(/Discordとの通信に失敗しました/)).toBeTruthy();
    const retry = screen.getByRole('button', { name: '再読み込み' });
    shouldFail = false;
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(screen.getByText(okText)).toBeTruthy();
  });
});
