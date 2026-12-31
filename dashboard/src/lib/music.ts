import type { Pool } from 'pg';
import type { DiscordGuildMember } from '@/lib/discordApi';
import { idsFrom } from '@/lib/webAccess';

export const ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY = 'ACTIVITY_MUSIC_ALLOWED_USER_IDS';
export const ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY = 'ACTIVITY_MUSIC_ALLOWED_ROLE_IDS';
export const MUSIC_MAX_PLAYLISTS_PER_SCOPE = 50;
export const MUSIC_MAX_HISTORY = 50;
export const MUSIC_MAX_URL_LENGTH = 2048;

export const MUSIC_ALLOWED_ACTIONS = [
  'join',
  'leave',
  'load',
  'play',
  'pause',
  'toggle_pause',
  'next',
  'prev',
  'seek',
  'volume',
  'shuffle',
  'repeat',
  'autoplay',
  'jump',
  'remove',
  'reorder',
  'stop',
  'clear_queue',
] as const;

export type MusicAction = (typeof MUSIC_ALLOWED_ACTIONS)[number];
export type MusicSource = 'youtube' | 'apple_music';
export type MusicRepeatMode = 'off' | 'all' | 'one';
export type MusicStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  duration: number;
  artwork_url: string | null;
  source: MusicSource;
  source_url: string;
  youtube_id: string | null;
  orig_index: number;
  requested_by: string | null;
}

export interface MusicState {
  connected: boolean;
  channel_id: string | null;
  channel_name: string | null;
  status: MusicStatus;
  current_track: MusicTrack | null;
  queue: MusicTrack[];
  history: MusicTrack[];
  playlist_name: string | null;
  playlist_url: string | null;
  position_sec: number;
  position_updated_at: string | null;
  volume: number;
  shuffle: boolean;
  repeat_mode: MusicRepeatMode;
  autoplay: boolean;
  last_error: string | null;
  last_error_at: string | null;
  updated_at: string | null;
}

export interface MusicPlaylist {
  id: string;
  guild_id: string;
  owner_user_id: string;
  scope: 'personal' | 'guild';
  name: string;
  url: string;
  source: MusicSource;
  artwork_url: string | null;
  track_count: number | null;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_MUSIC_STATE: MusicState = {
  connected: false,
  channel_id: null,
  channel_name: null,
  status: 'idle',
  current_track: null,
  queue: [],
  history: [],
  playlist_name: null,
  playlist_url: null,
  position_sec: 0,
  position_updated_at: null,
  volume: 50,
  shuffle: false,
  repeat_mode: 'off',
  autoplay: false,
  last_error: null,
  last_error_at: null,
  updated_at: null,
};

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const APPLE_MUSIC_HOSTS = new Set(['music.apple.com']);

const ARTWORK_EXACT_HOSTS = new Set([
  'i.ytimg.com',
  'img.youtube.com',
  'yt3.ggpht.com',
  'lh3.googleusercontent.com',
]);

const SNOWFLAKE_RE = /^\d{15,25}$/;
const SIMPLE_ACTIONS = new Set<MusicAction>([
  'leave',
  'toggle_pause',
  'play',
  'pause',
  'next',
  'prev',
  'stop',
  'clear_queue',
]);
const VALID_LOAD_MODES = new Set(['replace', 'append', 'play_next']);
const VALID_REPEAT_MODES = new Set<MusicRepeatMode>(['off', 'all', 'one']);
const VALID_STATUSES = new Set<MusicStatus>(['idle', 'loading', 'playing', 'paused', 'error']);

export function detectMusicSourceUrl(
  rawUrl: string
): { ok: true; url: string; source: MusicSource } | { ok: false; error: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'URLを指定してください' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'URLを入力してください' };
  }
  if (trimmed.length > MUSIC_MAX_URL_LENGTH) {
    return { ok: false, error: 'URLが長すぎます' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: '有効なURLを入力してください' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'https:// で始まるURLのみ対応しています' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '認証情報付きのURLは使用できません' };
  }
  if (parsed.port) {
    return { ok: false, error: 'ポート指定付きのURLは使用できません' };
  }
  const host = parsed.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) {
    return { ok: true, url: parsed.toString(), source: 'youtube' };
  }
  if (APPLE_MUSIC_HOSTS.has(host)) {
    return { ok: true, url: parsed.toString(), source: 'apple_music' };
  }
  return { ok: false, error: 'YouTube または Apple Music の公開URLのみ対応しています' };
}

export function isAllowedArtworkUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MUSIC_MAX_URL_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase();
  if (ARTWORK_EXACT_HOSTS.has(host) || (host.endsWith('.mzstatic.com') && host.length > '.mzstatic.com'.length)) {
    return parsed.toString();
  }
  return null;
}

export function artworkProxyUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const allowed = isAllowedArtworkUrl(rawUrl);
  if (!allowed) return null;
  return `/api/member/music-artwork?url=${encodeURIComponent(allowed)}`;
}

export function isMusicAccessAllowed(
  allowedUserIds: string[],
  allowedRoleIds: string[],
  userId: string,
  memberRoles: string[]
): boolean {
  if (allowedUserIds.length === 0 && allowedRoleIds.length === 0) {
    return false;
  }
  if (allowedUserIds.includes(userId)) {
    return true;
  }
  return allowedRoleIds.some((roleId) => memberRoles.includes(roleId));
}

export async function canUseActivityMusic(
  pool: Pool,
  guildId: string,
  member: DiscordGuildMember
): Promise<boolean> {
  const s: Record<string, unknown> = {};
  try {
    const res = await pool.query(
      `SELECT setting_key, setting_value FROM bot_settings
       WHERE guild_id = $1 AND setting_key IN ($2, $3)`,
      [guildId, ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY, ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY]
    );
    for (const row of res.rows) {
      s[row.setting_key] = row.setting_value;
    }
  } catch (e: any) {
    if (e?.code === '42P01') return false;
    throw e;
  }
  const allowedUsers = idsFrom(s[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY]);
  const allowedRoles = idsFrom(s[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY]);
  return isMusicAccessAllowed(allowedUsers, allowedRoles, member.user.id, member.roles ?? []);
}

const ensuredPools = new WeakSet<Pool>();

export async function ensureMusicSchema(pool: Pool): Promise<void> {
  if (ensuredPools.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS music_state (
      guild_id BIGINT PRIMARY KEY,
      connected BOOLEAN NOT NULL DEFAULT FALSE,
      channel_id BIGINT,
      channel_name TEXT,
      status TEXT NOT NULL DEFAULT 'idle',
      current_track JSONB,
      queue JSONB NOT NULL DEFAULT '[]',
      history JSONB NOT NULL DEFAULT '[]',
      playlist_name TEXT,
      playlist_url TEXT,
      position_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
      position_updated_at TIMESTAMPTZ,
      volume INTEGER NOT NULL DEFAULT 50,
      shuffle BOOLEAN NOT NULL DEFAULT FALSE,
      repeat_mode TEXT NOT NULL DEFAULT 'off',
      autoplay BOOLEAN NOT NULL DEFAULT FALSE,
      last_error TEXT,
      last_error_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS music_commands (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      action TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      result JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS music_commands_pending_idx
      ON music_commands (status, created_at)
      WHERE status = 'pending'
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS music_playlists (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      owner_user_id BIGINT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      source TEXT NOT NULL,
      artwork_url TEXT,
      track_count INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS music_playlists_guild_scope_idx
      ON music_playlists (guild_id, scope, owner_user_id)
  `);
  ensuredPools.add(pool);
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject<T>(value: unknown): T | null {
  if (!value) return null;
  if (typeof value === 'object') return value as T;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? (parsed as T) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function rowToMusicState(row: any): MusicState {
  if (!row) return { ...DEFAULT_MUSIC_STATE };
  const status: MusicStatus = VALID_STATUSES.has(row.status) ? row.status : 'idle';
  const repeatMode: MusicRepeatMode = VALID_REPEAT_MODES.has(row.repeat_mode) ? row.repeat_mode : 'off';
  const rawVol = Number(row.volume);
  const volume = Number.isFinite(rawVol) ? Math.min(100, Math.max(0, Math.round(rawVol))) : 50;
  const rawPos = Number(row.position_sec);
  const position_sec = Number.isFinite(rawPos) && rawPos >= 0 ? rawPos : 0;

  return {
    connected: Boolean(row.connected),
    channel_id: row.channel_id ? String(row.channel_id) : null,
    channel_name: row.channel_name ? String(row.channel_name) : null,
    status,
    current_track: parseJsonObject<MusicTrack>(row.current_track),
    queue: parseJsonArray<MusicTrack>(row.queue),
    history: parseJsonArray<MusicTrack>(row.history),
    playlist_name: row.playlist_name ? String(row.playlist_name) : null,
    playlist_url: row.playlist_url ? String(row.playlist_url) : null,
    position_sec,
    position_updated_at: toIso(row.position_updated_at),
    volume,
    shuffle: Boolean(row.shuffle),
    repeat_mode: repeatMode,
    autoplay: Boolean(row.autoplay),
    last_error: row.last_error ? String(row.last_error) : null,
    last_error_at: toIso(row.last_error_at),
    updated_at: toIso(row.updated_at),
  };
}

export function rowToMusicPlaylist(row: any): MusicPlaylist {
  return {
    id: String(row.id),
    guild_id: String(row.guild_id),
    owner_user_id: String(row.owner_user_id),
    scope: row.scope === 'guild' ? 'guild' : 'personal',
    name: String(row.name),
    url: String(row.url),
    source: row.source === 'apple_music' ? 'apple_music' : 'youtube',
    artwork_url: row.artwork_url ? String(row.artwork_url) : null,
    track_count: typeof row.track_count === 'number' ? row.track_count : row.track_count != null ? Number(row.track_count) : null,
    created_at: toIso(row.created_at) ?? new Date().toISOString(),
    updated_at: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

export function validateCommandInput(
  action: unknown,
  payload: unknown
): { ok: true; action: MusicAction; payload: Record<string, unknown> } | { ok: false; error: string } {
  if (typeof action !== 'string' || !(MUSIC_ALLOWED_ACTIONS as readonly string[]).includes(action)) {
    return { ok: false, error: '未対応の操作です' };
  }
  const act = action as MusicAction;
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

  if (SIMPLE_ACTIONS.has(act)) {
    return { ok: true, action: act, payload: {} };
  }

  if (act === 'join') {
    const out: Record<string, unknown> = {};
    if (p.channel_id !== undefined && p.channel_id !== null && p.channel_id !== '') {
      if (typeof p.channel_id !== 'string' || !SNOWFLAKE_RE.test(p.channel_id)) {
        return { ok: false, error: 'チャンネルIDが不正です' };
      }
      out.channel_id = p.channel_id;
    }
    if (p.force_move !== undefined) {
      out.force_move = Boolean(p.force_move);
    }
    return { ok: true, action: act, payload: out };
  }

  if (act === 'load') {
    const checked = detectMusicSourceUrl(typeof p.url === 'string' ? p.url : '');
    if (!checked.ok) return checked;
    const mode = p.mode === undefined ? 'replace' : p.mode;
    if (typeof mode !== 'string' || !VALID_LOAD_MODES.has(mode)) {
      return { ok: false, error: '読み込みモードが不正です' };
    }
    const out: Record<string, unknown> = {
      url: checked.url,
      mode,
    };
    if (p.auto_join !== undefined) out.auto_join = Boolean(p.auto_join);
    if (p.channel_id !== undefined && p.channel_id !== null && p.channel_id !== '') {
      if (typeof p.channel_id !== 'string' || !SNOWFLAKE_RE.test(p.channel_id)) {
        return { ok: false, error: 'チャンネルIDが不正です' };
      }
      out.channel_id = p.channel_id;
    }
    if (typeof p.playlist_name === 'string' && p.playlist_name.trim()) {
      out.playlist_name = p.playlist_name.trim().slice(0, 80);
    }
    if (p.force_move !== undefined) out.force_move = Boolean(p.force_move);
    return { ok: true, action: act, payload: out };
  }

  if (act === 'volume') {
    const v = typeof p.volume === 'number' ? p.volume : typeof p.volume === 'string' && p.volume.trim() !== '' ? Number(p.volume) : NaN;
    if (!Number.isFinite(v)) return { ok: false, error: '音量の値が不正です' };
    return { ok: true, action: act, payload: { volume: Math.min(100, Math.max(0, Math.round(v))) } };
  }

  if (act === 'seek') {
    const sec = typeof p.position_sec === 'number' ? p.position_sec : typeof p.position_sec === 'string' && p.position_sec.trim() !== '' ? Number(p.position_sec) : NaN;
    if (!Number.isFinite(sec) || sec < 0) return { ok: false, error: 'シーク位置が不正です' };
    return { ok: true, action: act, payload: { position_sec: sec } };
  }

  if (act === 'shuffle' || act === 'autoplay') {
    const out: Record<string, unknown> = {};
    if (p.enabled !== undefined) out.enabled = Boolean(p.enabled);
    return { ok: true, action: act, payload: out };
  }

  if (act === 'repeat') {
    const out: Record<string, unknown> = {};
    if (p.mode !== undefined) {
      if (typeof p.mode !== 'string' || !VALID_REPEAT_MODES.has(p.mode as MusicRepeatMode)) {
        return { ok: false, error: 'リピートモードが不正です' };
      }
      out.mode = p.mode;
    }
    return { ok: true, action: act, payload: out };
  }

  if (act === 'jump' || act === 'remove') {
    if (typeof p.track_id !== 'string' || !p.track_id.trim()) {
      return { ok: false, error: '曲IDを指定してください' };
    }
    return { ok: true, action: act, payload: { track_id: p.track_id.trim() } };
  }

  if (act === 'reorder') {
    const fromIdx = Number(p.from_index);
    const toIdx = Number(p.to_index);
    if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) || fromIdx < 0 || toIdx < 0) {
      return { ok: false, error: '並べ替え位置が不正です' };
    }
    return { ok: true, action: act, payload: { from_index: fromIdx, to_index: toIdx } };
  }

  return { ok: false, error: '未対応の操作です' };
}

export async function isBotHeartbeatOnline(pool: Pool, guildId: string): Promise<boolean> {
  try {
    const res = await pool.query('SELECT last_seen_at FROM bot_heartbeat WHERE guild_id = $1', [guildId]);
    if (!res.rows[0]?.last_seen_at) return false;
    const rawDate = res.rows[0].last_seen_at;
    const lastSeen = rawDate instanceof Date ? rawDate : new Date(rawDate);
    let diffMs = Date.now() - lastSeen.getTime();
    if (diffMs < 0) {
      if (diffMs > -120_000) diffMs = 0;
      else if (diffMs < -8 * 3600 * 1000 && diffMs > -10 * 3600 * 1000) {
        diffMs = Math.max(0, diffMs + 9 * 3600 * 1000);
      }
    }
    return diffMs < 120_000;
  } catch {
    return false;
  }
}
