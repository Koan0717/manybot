import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RPG_SETTINGS } from '@/lib/rpg/shared';
import { mockFetch } from '@/test/mocks';

vi.mock('next/navigation', () => ({ useParams: () => ({ guild_id: '55' }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }));
vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

import RpgSettingsPage from './page';

async function renderSettings() {
  const view = render(<RpgSettingsPage />);
  await screen.findByText('RPG設定');
  return view;
}

describe('RPG設定画面', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(cleanup);

  it('全体管理者(can_toggle_enabled: true)は公開トグルが表示され、切り替えて保存できる', async () => {
    const calls = mockFetch({
      'GET /api/guilds/55/rpg': () => ({
        json: { settings: { ...DEFAULT_RPG_SETTINGS, is_enabled: false }, currency_name: 'コイン', can_toggle_enabled: true },
      }),
      'GET /api/guilds/55/roles': () => ({ json: [] }),
      'POST /api/guilds/55/rpg': (body) => ({ json: { success: true, settings: body } }),
    });

    await renderSettings();
    expect(screen.getByText('公開')).toBeTruthy();
    expect(screen.getByText('RPGゲームを公開する')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: /RPGゲームを公開する/ });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /保存する/ }));
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/55/rpg');
    expect(post?.body.is_enabled).toBe(true);
  });

  it('運営(can_toggle_enabled: false)は公開トグルが非表示になり、見出しが基本設定になる', async () => {
    mockFetch({
      'GET /api/guilds/55/rpg': () => ({
        json: { settings: { ...DEFAULT_RPG_SETTINGS, is_enabled: true }, currency_name: 'コイン', can_toggle_enabled: false },
      }),
      'GET /api/guilds/55/roles': () => ({ json: [] }),
    });

    await renderSettings();
    expect(screen.getByText('基本設定')).toBeTruthy();
    expect(screen.queryByText('公開')).toBeNull();
    expect(screen.queryByText('RPGゲームを公開する')).toBeNull();
    expect(screen.getByText('プレイヤーが最初からやり直せる')).toBeTruthy();
  });

  it('敵の強さの倍率(%)を変更して保存できる', async () => {
    const calls = mockFetch({
      'GET /api/guilds/55/rpg': () => ({
        json: { settings: { ...DEFAULT_RPG_SETTINGS, enemy_rate: 100 }, currency_name: 'コイン', can_toggle_enabled: false },
      }),
      'GET /api/guilds/55/roles': () => ({ json: [] }),
      'POST /api/guilds/55/rpg': (body) => ({ json: { success: true, settings: body } }),
    });

    await renderSettings();
    const input = screen.getByLabelText(/敵の強さの倍率/) as HTMLInputElement;
    expect(input.value).toBe('100');

    await act(async () => {
      fireEvent.change(input, { target: { value: '85' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /保存する/ }));
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/55/rpg');
    expect(post?.body.enemy_rate).toBe(85);
  });

  it('派閥魔法一覧に光・炎の習得魔法と準備中派閥が表示される', async () => {
    mockFetch({
      'GET /api/guilds/55/rpg': () => ({
        json: { settings: { ...DEFAULT_RPG_SETTINGS }, currency_name: 'コイン', can_toggle_enabled: false },
      }),
      'GET /api/guilds/55/roles': () => ({ json: [] }),
    });

    await renderSettings();
    expect(screen.getByText('派閥魔法一覧（レベル到達で習得）')).toBeTruthy();
    expect(screen.getByText('ルクス・ベネディクション')).toBeTruthy();
    expect(screen.getByText('エデン・オブ・エタニティ')).toBeTruthy();
    expect(screen.getByText('フレア')).toBeTruthy();
    expect(screen.getByText('カリオン・プロミネンス')).toBeTruthy();
    expect(screen.getAllByText('準備中').length).toBeGreaterThanOrEqual(7);
  });

  it('VC・RPGレベル連動とVC経験値→RPG経験値(%)を切り替えて保存できる', async () => {
    const calls = mockFetch({
      'GET /api/guilds/55/rpg': () => ({
        json: { settings: { ...DEFAULT_RPG_SETTINGS }, currency_name: 'コイン', can_toggle_enabled: false },
      }),
      'GET /api/guilds/55/roles': () => ({ json: [] }),
      'POST /api/guilds/55/rpg': (body) => ({ json: { success: true, settings: body } }),
    });

    await renderSettings();
    expect(screen.getByText('VC・RPGレベル連動')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByLabelText(/VCランク（レベル）とRPGランク（レベル）を同期する/));
      fireEvent.click(screen.getByLabelText(/VC経験値を獲得した際にRPG経験値も付与する/));
    });
    const pctInput = screen.getByLabelText(/RPG経験値の付与率/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(pctInput, { target: { value: '150' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /保存する/ }));
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/55/rpg');
    expect(post?.body.sync_vc_rpg_level).toBe(true);
    expect(post?.body.vc_exp_to_rpg_enabled).toBe(true);
    expect(post?.body.vc_exp_to_rpg_pct).toBe(150);
  });
});
