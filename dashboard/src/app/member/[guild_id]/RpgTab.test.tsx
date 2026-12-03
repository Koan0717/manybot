/**
 * メンバー画面「RPG」タブのテスト。イベント報酬を受け取ったら、持ち物とサーバーショップ（所持金）を読み直す。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('./RpgAvatar', () => ({ default: () => null }));
vi.mock('./RpgStats', () => ({ default: () => null }));

const state = { balance: 0, calls: [] as string[] };
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    state.calls.push(`${method} ${path}`);
    let json: any = {};
    if (path.endsWith('/rpg/rewards')) {
      state.balance = 500;
      json = { claimed: [{ event_id: '9' }], balance: 500, profile: null, currency_name: 'コイン' };
    } else if (path.endsWith('/rpg/inventory')) json = { items: [], profile: null, rank: 'none' };
    else if (path.endsWith('/rpg/shop')) json = { listings: [], balance: state.balance, rank: 'none', currency_name: 'コイン' };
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
  });
  afterEach(cleanup);

  it('受け取ったら、サーバーショップの所持金を読み直す', async () => {
    await act(async () => {
      render(<RpgTab guildId="1" info={info} />);
    });
    expect(screen.getByText(/所持/).textContent).toContain('0');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /受け取る/ }));
    });
    expect(state.calls.filter((c) => c === 'GET /api/member/guilds/1/rpg/shop').length).toBe(2);
    expect(screen.getByText(/所持/).textContent).toContain('500');
  });
});
