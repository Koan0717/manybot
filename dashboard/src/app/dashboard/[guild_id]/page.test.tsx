import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hotToast, mockFetch, toastCalls } from '@/test/mocks';

vi.mock('next/navigation', () => ({
  useParams: () => ({ guild_id: '55' }),
}));
vi.mock('react-hot-toast', async () => hotToast());

import GeneralSettings from './page';

const U1 = '100000000000000001';
const U2 = '100000000000000002';
const R1 = '200000000000000001';
const R2 = '200000000000000002';

describe('基本・評価設定（アクティビティ音楽再生可能者）', () => {
  beforeEach(() => {
    toastCalls.length = 0;
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('アクティビティ音楽再生可能者のメンバーとロールを選んで保存できる', async () => {
    const calls = mockFetch({
      'GET /api/guilds/55/roles': () => ({
        json: [
          { id: '55', name: '@everyone', color: 0 },
          { id: R1, name: 'イベント運営', color: 0xff0000 },
          { id: R2, name: '一般', color: 0x00ff00 },
        ],
      }),
      'GET /api/guilds/55/settings': () => ({
        json: {
          ACTIVITY_MUSIC_ALLOWED_USER_IDS: [],
          ACTIVITY_MUSIC_ALLOWED_ROLE_IDS: [],
        },
      }),
      'GET /api/guilds/55/member-list': () => ({
        json: {
          members: [
            { id: U1, display_name: 'たろう', username: 'taro', avatar_url: '' },
            { id: U2, display_name: 'はなこ', username: 'hanako', avatar_url: '' },
          ],
        },
      }),
      'POST /api/guilds/55/settings': () => ({
        json: { success: true, sync_request_id: null },
      }),
    });

    render(<GeneralSettings params={{ guild_id: '55' }} />);

    expect(await screen.findByText('アクティビティ音楽再生可能者')).toBeTruthy();

    // メンバー選択
    const memberInput = await screen.findByPlaceholderText('名前・IDで検索...');
    fireEvent.focus(memberInput);
    const taroBtn = await screen.findByRole('button', { name: /たろう/ });
    fireEvent.click(taroBtn);

    // ロール選択（RoleSelect のモーダルを開いて選択）
    const roleSection = screen.getByTestId('activity-music-role-select');
    fireEvent.click(roleSection.querySelector('.cursor-pointer')!);
    const roleOption = await screen.findByText('@イベント運営');
    fireEvent.click(roleOption);
    fireEvent.click(screen.getByRole('button', { name: '決定して閉じる' }));

    fireEvent.click(screen.getByRole('button', { name: '設定を保存する' }));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/55/settings');
      expect(post).toBeTruthy();
      expect(post!.body.ACTIVITY_MUSIC_ALLOWED_USER_IDS).toEqual([U1]);
      expect(post!.body.ACTIVITY_MUSIC_ALLOWED_ROLE_IDS).toEqual([R1]);
    });
  });

  it('test_basic_settings_saves_empty_music_allowlists', async () => {
    const calls = mockFetch({
      'GET /api/guilds/55/roles': () => ({
        json: [{ id: R1, name: 'イベント運営', color: 0xff0000 }],
      }),
      'GET /api/guilds/55/settings': () => ({
        json: {
          ACTIVITY_MUSIC_ALLOWED_USER_IDS: [U1],
          ACTIVITY_MUSIC_ALLOWED_ROLE_IDS: [R1],
        },
      }),
      'GET /api/guilds/55/member-list': () => ({
        json: {
          members: [{ id: U1, display_name: 'たろう', username: 'taro', avatar_url: '' }],
        },
      }),
      'POST /api/guilds/55/settings': () => ({
        json: { success: true, sync_request_id: null },
      }),
    });

    render(<GeneralSettings params={{ guild_id: '55' }} />);

    await screen.findByText('たろう');
    const userSection = screen.getByTestId('activity-music-user-select');
    const removeUserBtn = userSection.querySelector('button[aria-label="選択を解除"]')!;
    fireEvent.click(removeUserBtn);

    const roleSection = screen.getByTestId('activity-music-role-select');
    const removeRoleBtn = roleSection.querySelector('button[aria-label="選択を解除"]')!;
    fireEvent.click(removeRoleBtn);

    fireEvent.click(screen.getByRole('button', { name: '設定を保存する' }));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/55/settings');
      expect(post).toBeTruthy();
      expect(post!.body.ACTIVITY_MUSIC_ALLOWED_USER_IDS).toEqual([]);
      expect(post!.body.ACTIVITY_MUSIC_ALLOWED_ROLE_IDS).toEqual([]);
    });
  });
});
