import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = { bodies: [] as { path: string; body: any }[], nextProfile: null as any };
const clearCache = vi.fn();

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/lib/rpg/clientCache', () => ({ clearRpgInfoCache: (...args: any[]) => clearCache(...args) }));
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    state.bodies.push({ path, body });
    return new Response(JSON.stringify({ success: true, profile: state.nextProfile }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  },
}));

import RpgFaction from './RpgFaction';

beforeEach(() => {
  state.bodies = [];
  state.nextProfile = null;
  clearCache.mockClear();
});
afterEach(cleanup);

describe('メンバー画面「派閥」カード', () => {
  it('light 派閥: 名称・象徴・基本能力・第1弾効果・特典4件（第2/3弾予定バッジ）が出る', () => {
    render(<RpgFaction guildId="1" profile={{ faction: 'light', faction_options: ['light'], dark_style: 'offense' }} />);
    expect(screen.getByText('Ⅰ. 光属性｜導きの派閥')).toBeTruthy();
    expect(screen.getByText(/人を照らし、導く力/)).toBeTruthy();
    expect(screen.getByText(/バフ＋ヒール/)).toBeTruthy();
    expect(screen.getByText(/導きの光/)).toBeTruthy();
    expect(screen.getAllByText('第2弾予定')).toHaveLength(2);
    expect(screen.getAllByText('第3弾予定')).toHaveLength(2);
  });

  it('colorless 派閥: 象徴と特典4件が出て、基本能力欄に準備中バッジが出る', () => {
    render(<RpgFaction guildId="1" profile={{ faction: 'colorless', faction_options: ['colorless'], dark_style: 'offense' }} />);
    expect(screen.getByText('Ⅷ. 無色の派閥｜無色の庭')).toBeTruthy();
    expect(screen.getByText(/静かに秘めたる力/)).toBeTruthy();
    expect(screen.getByText('準備中')).toBeTruthy();
    expect(screen.getAllByText('第2弾予定')).toHaveLength(4);
  });

  it('fairy 派閥: 名称・象徴・基本能力・第1弾効果・専用購買特権4件が出る', () => {
    render(<RpgFaction guildId="1" profile={{ faction: 'fairy', faction_options: ['fairy'], dark_style: 'offense' }} />);
    expect(screen.getByText('Ⅸ. 妖聖の派閥')).toBeTruthy();
    expect(screen.getByText(/幻想・自然・精霊・調和/)).toBeTruthy();
    expect(screen.getByText(/ヒール＋サポ/)).toBeTruthy();
    expect(screen.getByText(/妖聖の祈り/)).toBeTruthy();
    expect(screen.getAllByText('第2弾予定')).toHaveLength(4);
  });

  it('dark 派閥: 戦闘スタイルを切り替えられ、POST /rpg/faction とキャッシュクリア・onChange が呼ばれる', async () => {
    const updated = { faction: 'dark', faction_options: ['dark'], dark_style: 'magic' };
    state.nextProfile = updated;
    const onChange = vi.fn();
    render(<RpgFaction guildId="g1" profile={{ faction: 'dark', faction_options: ['dark'], dark_style: 'offense' }} onChange={onChange} />);

    expect(screen.getByRole('button', { name: /剛撃/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /深淵/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /影守/ })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /深淵/ }));
    });
    expect(state.bodies).toEqual([{ path: '/api/member/guilds/g1/rpg/faction', body: { dark_style: 'magic' } }]);
    expect(clearCache).toHaveBeenCalledWith('g1');
    expect(onChange).toHaveBeenCalledWith(updated);
  });

  it('複数派閥ロール所持時はプルダウンで切り替えられる', async () => {
    const updated = { faction: 'ice', faction_options: ['fire', 'ice'], dark_style: 'offense' };
    state.nextProfile = updated;
    const onChange = vi.fn();
    render(<RpgFaction guildId="g1" profile={{ faction: 'fire', faction_options: ['fire', 'ice'], dark_style: 'offense' }} onChange={onChange} />);

    await act(async () => {
      fireEvent.change(screen.getByLabelText('派閥を選ぶ'), { target: { value: 'ice' } });
    });
    expect(state.bodies).toEqual([{ path: '/api/member/guilds/g1/rpg/faction', body: { faction: 'ice' } }]);
    expect(clearCache).toHaveBeenCalledWith('g1');
    expect(onChange).toHaveBeenCalledWith(updated);
  });

  it('none と旧キャッシュ（undefined）でも安全に未所属（学生）と表示される', () => {
    const { rerender } = render(<RpgFaction guildId="1" profile={{ faction: 'none', faction_options: ['none'], dark_style: 'offense' }} />);
    expect(screen.getByText(/現在は未所属（学生）です/)).toBeTruthy();

    rerender(<RpgFaction guildId="1" profile={{} as any} />);
    expect(screen.getByText(/現在は未所属（学生）です/)).toBeTruthy();
  });
});
