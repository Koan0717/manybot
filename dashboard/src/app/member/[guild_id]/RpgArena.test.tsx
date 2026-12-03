/**
 * メンバー画面「闘技場」カード: 戦績・ランキングを出し、「挑戦を受けない」を切りかえる。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const state = { optOut: false, bodies: [] as any[] };
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    let json: any = {};
    if (path.endsWith('/rpg/pvp') && init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      state.bodies.push(body);
      state.optOut = body.opt_out;
      json = { success: true, opt_out: state.optOut };
    } else if (path.endsWith('/rpg/pvp')) {
      json = {
        opt_out: state.optOut,
        record: { wins: 3, losses: 1, draws: 0 },
        opponents: [],
        ranking: [
          { user_id: '2', name: 'ボブ', wins: 5, losses: 0, rate: 100 },
          { user_id: '1', name: 'アリス', wins: 3, losses: 1, rate: 75 },
        ],
        active: null,
        daily_limit: 3,
      };
    }
    return { ok: true, status: 200, json: async () => json } as Response;
  },
}));

import RpgArena from './RpgArena';

describe('闘技場カード', () => {
  beforeEach(() => {
    state.optOut = false;
    state.bodies = [];
  });
  afterEach(cleanup);

  it('自分の戦績とランキングを出す', async () => {
    await act(async () => {
      render(<RpgArena guildId="1" />);
    });
    expect(screen.getByText(/あなたの戦績/).textContent).toContain('3勝 1敗');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('ボブ');
    expect(rows[0]).toContain('5勝');
    expect(rows[0]).toContain('100%');
    expect(rows[1]).toContain('アリス');
  });

  it('「挑戦を受けない」を切りかえて保存する', async () => {
    await act(async () => {
      render(<RpgArena guildId="1" />);
    });
    const box = screen.getByRole('checkbox', { name: /挑戦を受けない/ }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => {
      fireEvent.click(box);
    });
    expect(state.bodies).toEqual([{ opt_out: true }]);
    expect((screen.getByRole('checkbox', { name: /挑戦を受けない/ }) as HTMLInputElement).checked).toBe(true);
  });
});
