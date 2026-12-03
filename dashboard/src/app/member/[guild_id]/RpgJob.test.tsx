/**
 * メンバー画面「職業」カード: 今の職業と得意を出し、複数あるときは選べる。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
const bodies: any[] = [];
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (_path: string, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body));
    bodies.push(body);
    return { ok: true, status: 200, json: async () => ({ success: true, profile: { ...base, job: body.job } }) } as Response;
  },
}));

import RpgJob from './RpgJob';
const empty = { hp: 0, atk: 0, mag: 0, def: 0 };
const base: any = { job: 'smith', job_options: ['smith', 'priest'], job_bonus: empty, heal_rate: 1 };

describe('職業カード', () => {
  afterEach(cleanup);
  it('職業と得意を出す（1つだけなら選べない）', () => {
    render(<RpgJob guildId="1" profile={{ ...base, job_options: ['smith'] }} />);
    expect(screen.getByText(/鍛冶師/)).toBeTruthy();
    expect(screen.getByText(/2割少なく/)).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it('複数あるときは選んで保存する', async () => {
    const onChange = vi.fn();
    render(<RpgJob guildId="1" profile={base} onChange={onChange} />);
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'priest' } });
    });
    expect(bodies).toEqual([{ job: 'priest' }]);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ job: 'priest' }));
  });
});
