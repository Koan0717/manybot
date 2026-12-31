import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MUSIC_STATE, type MusicState } from '@/lib/music';

const G = '555555555555555555';
const VC1 = '300000000000000001';

const api = vi.hoisted(() => ({
  calls: [] as { method: string; path: string; body?: any }[],
  handler: null as null | ((method: string, path: string, body?: any) => { status?: number; json: any }),
  activityChannelId: '300000000000000001' as string | null,
}));

vi.mock('@/lib/memberClient', () => ({
  getActivityContext: () => (api.activityChannelId ? { guildId: G, channelId: api.activityChannelId } : null),
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    api.calls.push({ method, path, body });
    const res = api.handler ? api.handler(method, path, body) : { status: 200, json: {} };
    const status = res.status ?? 200;
    return { ok: status < 400, status, json: async () => res.json } as Response;
  },
}));

import MusicPlayer from './MusicPlayer';

function sampleState(over: Partial<MusicState> = {}): MusicState {
  return {
    ...DEFAULT_MUSIC_STATE,
    connected: true,
    channel_id: VC1,
    channel_name: 'イベント会場',
    status: 'playing',
    current_track: {
      id: 't1',
      title: '君セン!',
      artist: 'iLIFE!',
      duration: 249,
      artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/cover.jpg',
      source: 'apple_music',
      source_url: 'https://music.apple.com/jp/song/1',
      youtube_id: 'yt1',
      orig_index: 0,
      requested_by: '1',
    },
    queue: [
      {
        id: 't2',
        title: 'Partner',
        artist: '有華',
        duration: 200,
        artwork_url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
        source: 'youtube',
        source_url: 'https://youtu.be/abc',
        youtube_id: 'abc',
        orig_index: 1,
        requested_by: '1',
      },
    ],
    playlist_name: '2026',
    playlist_url: 'https://music.apple.com/jp/playlist/2026/pl.1',
    position_sec: 98,
    position_updated_at: new Date().toISOString(),
    volume: 60,
    shuffle: false,
    repeat_mode: 'off',
    autoplay: false,
    ...over,
  };
}

beforeEach(() => {
  api.calls = [];
  api.handler = null;
  api.activityChannelId = VC1;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('MusicPlayer', () => {
  it('Bot加入・別VC移動確認ダイアログを正しく送信する', async () => {
    const initial = {
      allowed: true as const,
      state: { ...DEFAULT_MUSIC_STATE, connected: false },
      playlists: [],
      bot_online: true,
      server_time: new Date().toISOString(),
    };

    api.handler = (method, path, body) => {
      if (method === 'POST' && path.endsWith('/music/command')) {
        if (body.action === 'join' && !body.payload?.force_move) {
          return {
            json: {
              ok: true,
              pending: false,
              command_id: 1,
              result: { needs_move_confirm: true, current_channel_name: '雑談VC' },
              state: { ...DEFAULT_MUSIC_STATE, connected: true, channel_name: '雑談VC' },
              server_time: new Date().toISOString(),
            },
          };
        }
        if (body.action === 'join' && body.payload?.force_move) {
          return {
            json: {
              ok: true,
              pending: false,
              command_id: 2,
              result: { joined: true },
              state: { ...DEFAULT_MUSIC_STATE, connected: true, channel_id: VC1, channel_name: 'イベント会場' },
              server_time: new Date().toISOString(),
            },
          };
        }
      }
      return { json: initial };
    };

    render(<MusicPlayer guildId={G} initial={initial} />);

    fireEvent.click(screen.getByRole('button', { name: /Bot加入/ }));
    await waitFor(() => {
      expect(api.calls[0]).toEqual({
        method: 'POST',
        path: `/api/member/guilds/${G}/music/command`,
        body: { action: 'join', payload: { channel_id: VC1 } },
      });
    });

    expect(await screen.findByText(/Botは現在「雑談VC」に接続中です/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'このVCへ移動' }));

    await waitFor(() => {
      expect(api.calls[1]).toEqual({
        method: 'POST',
        path: `/api/member/guilds/${G}/music/command`,
        body: { action: 'join', payload: { channel_id: VC1, force_move: true } },
      });
    });
  });

  it('現在曲・キュー・プロキシ経由ジャケット・操作ボタン・保存済みプレイリスト再生を描画する', async () => {
    const st = sampleState();
    const initial = {
      allowed: true as const,
      state: st,
      playlists: [
        {
          id: 10,
          guild_id: G,
          owner_user_id: '1',
          scope: 'guild' as const,
          name: '開会式BGM',
          url: 'https://www.youtube.com/playlist?list=PL_OPEN',
          source: 'youtube' as const,
          artwork_url: 'https://i.ytimg.com/vi/open/hqdefault.jpg',
          track_count: 12,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
      bot_online: true,
      server_time: new Date().toISOString(),
    };

    api.handler = (method, path, body) => {
      if (method === 'POST' && path.endsWith('/music/command')) {
        return {
          json: {
            ok: true,
            pending: false,
            command_id: 9,
            result: {},
            state: st,
            server_time: new Date().toISOString(),
          },
        };
      }
      return { json: initial };
    };

    render(<MusicPlayer guildId={G} initial={initial} />);

    expect(screen.getByText('君セン!')).toBeTruthy();
    expect(screen.getByText('iLIFE!')).toBeTruthy();
    expect(screen.getByText('再生を続ける')).toBeTruthy();
    expect(screen.getByText('再生元: 2026')).toBeTruthy();
    expect(screen.getByText('Partner')).toBeTruthy();

    const imgs = Array.from(document.querySelectorAll('img')).map((el) => el.getAttribute('src') || '');
    expect(imgs.some((src) => src.startsWith('/api/member/music-artwork?url='))).toBe(true);
    expect(imgs.every((src) => src.startsWith('/api/member/music-artwork?url='))).toBe(true);

    // トグル & トランスポートボタン
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'シャッフル' }));
      fireEvent.click(screen.getByRole('button', { name: 'リピート' }));
      fireEvent.click(screen.getByRole('button', { name: '自動再生' }));
      fireEvent.click(screen.getByRole('button', { name: '前の曲' }));
      fireEvent.click(screen.getByRole('button', { name: '再生 / 一時停止' }));
      fireEvent.click(screen.getByRole('button', { name: '次の曲' }));
      fireEvent.click(screen.getByRole('button', { name: '停止' }));
    });

    const actions = api.calls.filter((c) => c.path.endsWith('/music/command')).map((c) => c.body.action);
    expect(actions).toEqual(['shuffle', 'repeat', 'autoplay', 'prev', 'toggle_pause', 'next', 'stop']);

    // 保存済みプレイリスト引き出しからワンタップ再生
    fireEvent.click(screen.getByRole('button', { name: /プレイリスト/ }));
    fireEvent.click(screen.getByRole('button', { name: 'サーバー共有' }));
    expect(await screen.findByText('開会式BGM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '開会式BGMを再生' }));

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) =>
            c.path.endsWith('/music/command') &&
            c.body.action === 'load' &&
            c.body.payload?.url === 'https://www.youtube.com/playlist?list=PL_OPEN' &&
            c.body.payload?.mode === 'replace'
        )
      ).toBe(true);
    });
  });
});
