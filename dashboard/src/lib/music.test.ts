import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY,
  ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY,
  artworkProxyUrl,
  canUseActivityMusic,
  DEFAULT_MUSIC_STATE,
  detectMusicSourceUrl,
  isAllowedArtworkUrl,
  isMusicAccessAllowed,
  rowToMusicState,
  validateCommandInput,
} from './music';

const U1 = '100000000000000001';
const U2 = '100000000000000002';
const R1 = '200000000000000001';
const R2 = '200000000000000002';
const G = '555555555555555555';

describe('isMusicAccessAllowed', () => {
  it('test_empty_allowlist_denies_everyone', () => {
    expect(isMusicAccessAllowed([], [], '111', ['222'])).toBe(false);
  });

  it('ユーザーIDまたはロールIDのいずれかが一致すれば許可する', () => {
    expect(isMusicAccessAllowed([U1], [], U1, [])).toBe(true);
    expect(isMusicAccessAllowed([U1], [], U2, [])).toBe(false);
    expect(isMusicAccessAllowed([], [R1], U2, [R2, R1])).toBe(true);
    expect(isMusicAccessAllowed([], [R1], U2, [R2])).toBe(false);
    expect(isMusicAccessAllowed([U1], [R1], U2, [R1])).toBe(true);
    expect(isMusicAccessAllowed([U1], [R1], U1, [])).toBe(true);
    expect(isMusicAccessAllowed([U1], [R1], U2, [R2])).toBe(false);
  });
});

describe('canUseActivityMusic', () => {
  const member = (userId: string, roles: string[]) => ({
    user: { id: userId, username: 'tester' },
    roles,
  });

  it('bot_settings から18桁Snowflakeを文字列として安全に判定する', async () => {
    const pool: any = {
      query: async () => ({
        rows: [
          { setting_key: ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY, setting_value: `["${U1}"]` },
          { setting_key: ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY, setting_value: `[${R1}]` },
        ],
      }),
    };
    expect(await canUseActivityMusic(pool, G, member(U1, []))).toBe(true);
    expect(await canUseActivityMusic(pool, G, member(U2, [R1]))).toBe(true);
    expect(await canUseActivityMusic(pool, G, member(U2, [R2]))).toBe(false);
  });

  it('bot_settings テーブル未作成(42P01)のときは安全側で false を返す', async () => {
    const pool: any = {
      query: async () => {
        const err: any = new Error('missing table');
        err.code = '42P01';
        throw err;
      },
    };
    expect(await canUseActivityMusic(pool, G, member(U1, [R1]))).toBe(false);
  });
});

describe('detectMusicSourceUrl', () => {
  it('YouTube・YouTube Music・Apple Music の HTTPS URL を受け入れる', () => {
    expect(detectMusicSourceUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      ok: true,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      source: 'youtube',
    });
    expect(detectMusicSourceUrl('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({ ok: true, source: 'youtube' });
    expect(detectMusicSourceUrl('https://music.youtube.com/playlist?list=PL123')).toMatchObject({ ok: true, source: 'youtube' });
    expect(detectMusicSourceUrl('https://music.apple.com/jp/playlist/test/pl.u-123')).toMatchObject({
      ok: true,
      source: 'apple_music',
    });
  });

  it('http・file・IP・偽装ホスト・認証情報付き・長すぎるURLを拒否する', () => {
    expect(detectMusicSourceUrl('http://www.youtube.com/watch?v=abc').ok).toBe(false);
    expect(detectMusicSourceUrl('file:///etc/passwd').ok).toBe(false);
    expect(detectMusicSourceUrl('https://127.0.0.1/watch?v=abc').ok).toBe(false);
    expect(detectMusicSourceUrl('https://evil.com/youtube.com/watch?v=abc').ok).toBe(false);
    expect(detectMusicSourceUrl('https://user:pass@www.youtube.com/watch?v=abc').ok).toBe(false);
    expect(detectMusicSourceUrl(`https://www.youtube.com/watch?v=${'a'.repeat(2050)}`).ok).toBe(false);
  });
});

describe('isAllowedArtworkUrl / artworkProxyUrl', () => {
  it('許可された公式画像 CDN の HTTPS URL のみ通す', () => {
    expect(isAllowedArtworkUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toBe('https://i.ytimg.com/vi/abc/hqdefault.jpg');
    expect(isAllowedArtworkUrl('https://img.youtube.com/vi/abc/0.jpg')).toBeTruthy();
    expect(isAllowedArtworkUrl('https://yt3.ggpht.com/abc=s88')).toBeTruthy();
    expect(isAllowedArtworkUrl('https://lh3.googleusercontent.com/xyz')).toBeTruthy();
    expect(isAllowedArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/a.jpg')).toBeTruthy();
    expect(isAllowedArtworkUrl('https://is5-ssl.mzstatic.com/image/thumb/b.jpg')).toBeTruthy();
    expect(artworkProxyUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toBe(
      '/api/member/music-artwork?url=' + encodeURIComponent('https://i.ytimg.com/vi/abc/hqdefault.jpg')
    );
  });

  it('http・偽装ドメイン・localhost・認証情報・カスタムポートを拒否する', () => {
    expect(isAllowedArtworkUrl('http://i.ytimg.com/vi/abc/hqdefault.jpg')).toBeNull();
    expect(isAllowedArtworkUrl('https://evil-mzstatic.com/a.jpg')).toBeNull();
    expect(isAllowedArtworkUrl('https://localhost/a.jpg')).toBeNull();
    expect(isAllowedArtworkUrl('https://user:pass@i.ytimg.com/a.jpg')).toBeNull();
    expect(isAllowedArtworkUrl('https://i.ytimg.com:8443/a.jpg')).toBeNull();
    expect(artworkProxyUrl('https://evil.example/a.jpg')).toBeNull();
    expect(artworkProxyUrl(null)).toBeNull();
  });
});

describe('validateCommandInput', () => {
  it('全17アクションと引数のバリデーションを行う', () => {
    const simpleActions = [
      'leave',
      'toggle_pause',
      'play',
      'pause',
      'next',
      'prev',
      'stop',
      'clear_queue',
    ];
    for (const a of simpleActions) {
      expect(validateCommandInput(a, {}).ok).toBe(true);
    }

    expect(validateCommandInput('join', { channel_id: G, force_move: true })).toEqual({
      ok: true,
      action: 'join',
      payload: { channel_id: G, force_move: true },
    });
    expect(validateCommandInput('join', { channel_id: 'bad' }).ok).toBe(false);

    expect(validateCommandInput('load', { url: 'https://youtu.be/abc', mode: 'play_next', auto_join: true, playlist_name: 'BGM' })).toEqual({
      ok: true,
      action: 'load',
      payload: { url: 'https://youtu.be/abc', mode: 'play_next', auto_join: true, playlist_name: 'BGM' },
    });
    expect(validateCommandInput('load', { url: 'https://evil.com/x', mode: 'replace' }).ok).toBe(false);
    expect(validateCommandInput('load', { url: 'https://youtu.be/abc', mode: 'invalid' }).ok).toBe(false);

    expect(validateCommandInput('volume', { volume: 150 })).toEqual({ ok: true, action: 'volume', payload: { volume: 100 } });
    expect(validateCommandInput('volume', { volume: -10 })).toEqual({ ok: true, action: 'volume', payload: { volume: 0 } });
    expect(validateCommandInput('volume', { volume: 'abc' }).ok).toBe(false);

    expect(validateCommandInput('seek', { position_sec: 42.5 })).toEqual({ ok: true, action: 'seek', payload: { position_sec: 42.5 } });
    expect(validateCommandInput('seek', { position_sec: -1 }).ok).toBe(false);
    expect(validateCommandInput('seek', { position_sec: NaN }).ok).toBe(false);

    expect(validateCommandInput('shuffle', { enabled: true }).ok).toBe(true);
    expect(validateCommandInput('repeat', { mode: 'one' }).ok).toBe(true);
    expect(validateCommandInput('repeat', { mode: 'bad' }).ok).toBe(false);
    expect(validateCommandInput('autoplay', { enabled: false }).ok).toBe(true);
    expect(validateCommandInput('jump', { track_id: 't1' }).ok).toBe(true);
    expect(validateCommandInput('jump', {}).ok).toBe(false);
    expect(validateCommandInput('remove', { track_id: 't1' }).ok).toBe(true);
    expect(validateCommandInput('reorder', { from_index: 0, to_index: 2 }).ok).toBe(true);
    expect(validateCommandInput('reorder', { from_index: -1, to_index: 2 }).ok).toBe(false);
    expect(validateCommandInput('unknown', {}).ok).toBe(false);
  });
});

describe('rowToMusicState', () => {
  it('DB 行が無いときは既定値を返す', () => {
    expect(rowToMusicState(null)).toEqual(DEFAULT_MUSIC_STATE);
  });

  it('DB 行を型安全に正規化する', () => {
    const state = rowToMusicState({
      connected: true,
      channel_id: G,
      channel_name: 'イベント会場',
      status: 'playing',
      current_track: { id: 't1', title: '君セン!', artist: 'iLIFE!', duration: 249, artwork_url: null, source: 'apple_music', source_url: 'https://music.apple.com/jp/song/1', youtube_id: 'abc', orig_index: 0, requested_by: U1 },
      queue: [],
      history: [],
      playlist_name: '2026',
      playlist_url: 'https://music.apple.com/jp/playlist/2026/pl.1',
      position_sec: 98.5,
      position_updated_at: new Date('2026-12-31T12:00:00Z'),
      volume: 70,
      shuffle: true,
      repeat_mode: 'all',
      autoplay: true,
      last_error: null,
      last_error_at: null,
      updated_at: new Date('2026-12-31T12:00:01Z'),
    });
    expect(state.connected).toBe(true);
    expect(state.channel_id).toBe(G);
    expect(state.volume).toBe(70);
    expect(state.repeat_mode).toBe('all');
    expect(state.position_updated_at).toBe('2026-12-31T12:00:00.000Z');
  });
});
