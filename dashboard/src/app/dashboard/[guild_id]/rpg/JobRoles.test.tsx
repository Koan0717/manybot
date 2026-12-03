import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobRoles from './JobRoles';

const roles = [
  { id: '100000000000000001', name: '@everyone', managed: false },
  { id: '100000000000000002', name: 'パティシエ', managed: false },
  { id: '100000000000000003', name: '司祭', managed: false },
  { id: '100000000000000004', name: '本メンバー', managed: false },
  { id: '100000000000000005', name: 'Bot', managed: true },
];

describe('職業とロールの対応（運営）', () => {
  afterEach(cleanup);
  it('ロールごとに職業を選べ、名前から作った案をまとめて当てはめられる', async () => {
    const onChange = vi.fn();
    render(<JobRoles guildId="100000000000000001" roles={roles} value={{ '100000000000000003': 'mage' }} onChange={onChange} />);
    expect(screen.queryByText('@everyone')).toBeNull();
    expect(screen.queryByText('Bot')).toBeNull();
    expect(screen.getByText(/案: 鍛冶師/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /案を当てはめる/ }));
    });
    // 運営が決めたもの（司祭→魔導士）は変えない
    expect(onChange).toHaveBeenLastCalledWith({ '100000000000000003': 'mage', '100000000000000002': 'smith' });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('本メンバー の職業'), { target: { value: 'bard' } });
    });
    expect(onChange).toHaveBeenLastCalledWith({ '100000000000000003': 'mage', '100000000000000004': 'bard' });
  });
});
