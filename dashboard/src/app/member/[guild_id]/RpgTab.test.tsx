/**
 * メンバー画面「RPG」タブのテスト。イベント報酬を受け取ったら、持ち物とサーバーショップ（所持金）を読み直す。
 * 工房でレシピから作る・魔導書を使って魔法を覚える。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('./RpgAvatar', () => ({ default: () => null }));
vi.mock('./RpgStats', () => ({ default: () => null }));

const empty = { hp: 0, atk: 0, mag: 0, def: 0 };
const frost = { name: 'フロスト', mp: 5, kind: 'attack', target: 'one', power: 24, desc: '氷のつぶて', color: '#9ad8ff' };
const mk = (id: string, name: string, type: string, extra: any = {}) => ({
  id,
  name,
  type,
  desc: '',
  color: '#aaaaaa',
  stats: empty,
  min_rank: 'none',
  is_active: true,
  ...extra,
});
const tome = mk('tome_frost', 'フロストの書', 'tome', { spell: frost });
const craftData = () => ({
  recipes: [
    {
      id: 'r_sword',
      output: { item_id: 'iron_sword', qty: 1 },
      inputs: [{ item_id: 'iron_ore', qty: 4 }],
      cost: 0,
      min_rank: 'none',
      is_active: true,
      sort: 0,
    },
    {
      id: 'r_frost',
      output: { item_id: 'tome_frost', qty: 1 },
      inputs: [{ item_id: 'magic_crystal', qty: 2 }],
      cost: 100,
      min_rank: 'none',
      is_active: true,
      sort: 1,
    },
  ],
  items: {
    iron_sword: mk('iron_sword', '鉄の剣', 'weapon'),
    iron_ore: mk('iron_ore', '鉄鉱石', 'material'),
    tome_frost: tome,
    magic_crystal: mk('magic_crystal', '魔力の結晶', 'material'),
  },
  have: { iron_ore: 1, magic_crystal: 3 },
  rank: 'none',
  balance: state.balance,
  currency_name: 'コイン',
});
const state = { balance: 0, calls: [] as string[], bodies: [] as any[], inv: [] as any[], spells: [] as any[] };
const profile = () => ({
  vc_level: 1,
  available: 0,
  alloc: empty,
  bonus: empty,
  reset_notice: false,
  equipment: { weapon: null, armor: null, title: null },
  gear_bonus: empty,
  gear_blocked: [],
  spells: state.spells,
});
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    state.calls.push(`${method} ${path}`);
    if (init.body) state.bodies.push({ path, body: JSON.parse(String(init.body)) });
    let json: any = {};
    if (path.endsWith('/rpg/rewards')) {
      state.balance = 500;
      json = { claimed: [{ event_id: '9' }], balance: 500, profile: null, currency_name: 'コイン' };
    } else if (path.endsWith('/rpg/inventory')) json = { items: state.inv, profile: profile(), rank: 'none' };
    else if (path.endsWith('/rpg/craft') && method === 'GET') json = craftData();
    else if (path.endsWith('/rpg/craft')) {
      state.balance = 900;
      state.inv = [...state.inv, { inv_id: '55', item: tome, qty: 1, equipped: false }];
      json = { success: true, item: tome, qty: 1, balance: 900 };
    } else if (path.endsWith('/rpg/learn')) {
      state.inv = state.inv.filter((o) => o.inv_id !== '55');
      state.spells = [{ id: 'srv_tome_frost', ...frost }];
      json = { success: true, spell: state.spells[0], profile: profile() };
    } else if (path.endsWith('/rpg/shop')) json = { listings: [], balance: state.balance, rank: 'none', currency_name: 'コイン' };
    return { ok: true, status: 200, json: async () => json } as Response;
  },
}));

import RpgTab from './RpgTab';
import { normalizeRpgSettings } from '@/lib/rpg/shared';

const info: any = {
  enabled: true,
  currency_name: 'コイン',
  settings: normalizeRpgSettings({ is_enabled: true }),
  save: null,
  claimed: [],
  profile: null,
  pending_rewards: [{ event_id: '9', name: '夏祭り', description: '', rewards: { items: [], currency: 500 }, item_labels: [] }],
};

describe('RPGタブのイベント報酬', () => {
  beforeEach(() => {
    state.balance = 0;
    state.calls = [];
    state.bodies = [];
    state.inv = [];
    state.spells = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(cleanup);

  it('受け取ったら、サーバーショップの所持金を読み直す', async () => {
    await act(async () => {
      render(<RpgTab guildId="1" info={info} />);
    });
    for (const el of screen.getAllByText(/所持/)) expect(el.textContent).toContain('0');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /受け取る/ }));
    });
    expect(state.calls.filter((c) => c === 'GET /api/member/guilds/1/rpg/shop').length).toBe(2);
    // ショップも工房も、新しい所持金を出す
    for (const el of screen.getAllByText(/所持/)) expect(el.textContent).toContain('500');
  });
});

describe('工房と魔導書', () => {
  beforeEach(() => {
    state.balance = 1000;
    state.calls = [];
    state.bodies = [];
    state.inv = [];
    state.spells = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(cleanup);
  const count = (c: string) => state.calls.filter((x) => x === c).length;

  it('素材が足りないレシピは押せず、理由が出る', async () => {
    await act(async () => {
      render(<RpgTab guildId="1" info={{ ...info, pending_rewards: [] }} />);
    });
    const btn = screen.getByRole('button', { name: /鉄の剣を作る/ });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('1/4')).toBeTruthy();
    expect(screen.getAllByText(/素材が足りません/).length).toBeGreaterThan(0);
  });

  it('作ると POST し、持ち物とショップを読み直す。魔導書を使うと覚えた魔法に出る', async () => {
    await act(async () => {
      render(<RpgTab guildId="1" info={{ ...info, pending_rewards: [] }} />);
    });
    const inv0 = count('GET /api/member/guilds/1/rpg/inventory');
    const shop0 = count('GET /api/member/guilds/1/rpg/shop');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /フロストの書/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /フロストの書を作る/ }));
    });
    expect(state.bodies).toContainEqual({ path: '/api/member/guilds/1/rpg/craft', body: { recipe_id: 'r_frost' } });
    // 持ち物カードが読み直す
    expect(count('GET /api/member/guilds/1/rpg/inventory')).toBe(inv0 + 1);
    expect(count('GET /api/member/guilds/1/rpg/shop')).toBe(shop0 + 1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /使って覚える/ }));
    });
    expect(state.bodies).toContainEqual({ path: '/api/member/guilds/1/rpg/learn', body: { inv_id: '55' } });
    expect(screen.queryByRole('button', { name: /使って覚える/ })).toBeNull();
    expect(screen.getByText(/覚えた魔法/).parentElement!.textContent).toContain('フロスト');
  });
});
