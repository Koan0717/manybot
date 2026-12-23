import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FactionRoles from './FactionRoles';

afterEach(cleanup);

const G = '100000000000000001';
const roles = [
  { id: G, name: '@everyone' },
  { id: '100000000000000002', name: 'Bot管理', managed: true },
  { id: '100000000000000003', name: '光の導き手' },
  { id: '100000000000000004', name: '炎の騎士' },
  { id: '100000000000000005', name: '無色の庭' },
  { id: '100000000000000006', name: '妖聖' },
];

describe('派閥とロールの対応（運営）', () => {
  it('@everyone と managed ロールを除き、提案の一括適用と個別変更ができる', () => {
    const onChange = vi.fn();
    render(<FactionRoles guildId={G} roles={roles} value={{ '100000000000000003': 'light' }} onChange={onChange} />);

    expect(screen.queryByText('@everyone')).toBeNull();
    expect(screen.queryByText('Bot管理')).toBeNull();
    expect(screen.getByText(/案: 炎・情熱/)).toBeTruthy();
    expect(screen.getByText(/案: 無色の庭/)).toBeTruthy();
    expect(screen.getByText(/案: 妖聖/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /案を当てはめる（3）/ }));
    expect(onChange).toHaveBeenCalledWith({
      '100000000000000003': 'light',
      '100000000000000004': 'fire',
      '100000000000000005': 'colorless',
      '100000000000000006': 'fairy',
    });

    const select = screen.getByLabelText('炎の騎士 の派閥') as HTMLSelectElement;
    expect(select.innerHTML).toContain('Ⅷ. 無色の派閥｜無色の庭（基本能力準備中）');
    expect(select.innerHTML).toContain('Ⅸ. 妖聖の派閥');

    fireEvent.change(select, { target: { value: 'ice' } });
    expect(onChange).toHaveBeenLastCalledWith({
      '100000000000000003': 'light',
      '100000000000000004': 'ice',
    });
  });
});
