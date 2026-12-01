import crypto from 'crypto';
import type { Pool } from 'pg';
import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';

/**
 * API設定（/api-settings/[guild_id]）の共通処理。
 *
 * - api_keys            : サーバーごとに発行したAPIキー（ハッシュだけ保存）。キーを使う人（Discordユーザー）を1人決める
 * - api_notify_settings : API通知の既定（キーを使う人が自分で選んでいないときの通知範囲）
 * - api_notify_prefs    : キーを使う人が Discord アクティビティの「API設定」で選んだ通知範囲
 * - api_message_feed    : Bot（bot/cogs/api_notify.py）が記録する、API通知で返すメッセージ
 *
 * キーは発行したサーバーの guild_id と一緒に保存し、照合も「URLのサーバー + キーのハッシュ」で行う。
 * そのため、別のサーバーで発行したキーは他のサーバーでは使えない（DBを共有していても guild_id で弾く）。
 */

export type NotifyMode = 'all' | 'self';
export const NOTIFY_MODES: NotifyMode[] = ['all', 'self'];
export const NOTIFY_MODE_LABEL: Record<NotifyMode, string> = {
  all: 'サーバーの全メッセージを通知',
  self: '自分宛て（メンション・返信）だけ通知',
};
export const isNotifyMode = (v: unknown): v is NotifyMode => v === 'all' || v === 'self';

export const MAX_KEY_NAME = 50;
export const MAX_KEY_MEMO = 500;
/** 有効期限（日）の上限。0 は無期限 */
export const MAX_EXPIRES_DAYS = 3650;
export const MAX_KEYS_PER_GUILD = 50;
/** API通知で1回に返す最大件数 */
export const MAX_FEED_LIMIT = 100;

const ensuredPools = new WeakSet<object>();

export async function ensureApiSchema(pool: Pool | any) {
  if (ensuredPools.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id SERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      memo TEXT NOT NULL DEFAULT '',
      key_hash TEXT NOT NULL UNIQUE,
      key_hint TEXT NOT NULL DEFAULT '',
      user_id BIGINT NOT NULL,
      expires_at TIMESTAMPTZ,
      revoked BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT,
      last_used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_guild ON api_keys (guild_id, id DESC);
    CREATE TABLE IF NOT EXISTS api_notify_settings (
      guild_id BIGINT PRIMARY KEY,
      default_mode TEXT NOT NULL DEFAULT 'self',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS api_notify_prefs (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      mode TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS api_message_feed (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      channel_id BIGINT NOT NULL,
      channel_name TEXT NOT NULL DEFAULT '',
      message_id BIGINT NOT NULL,
      author_id BIGINT NOT NULL,
      author_name TEXT NOT NULL DEFAULT '',
      author_avatar_url TEXT,
      author_is_bot BOOLEAN NOT NULL DEFAULT FALSE,
      content TEXT NOT NULL DEFAULT '',
      viewer_ids BIGINT[] NOT NULL DEFAULT '{}',
      target_ids BIGINT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_api_message_feed_guild ON api_message_feed (guild_id, id DESC);
  `);
  ensuredPools.add(pool);
}

export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** 例: mbk_3q9vX...（推測できない32バイト） */
export function generateApiKey(): string {
  return `mbk_${crypto.randomBytes(32).toString('base64url')}`;
}

export const keyHint = (key: string) => `${key.slice(0, 8)}…${key.slice(-4)}`;

export interface ApiKeyRow {
  id: number;
  name: string;
  memo: string;
  key_hint: string;
  user_id: string;
  expires_at: string | null;
  revoked: boolean;
  status: 'active' | 'expired' | 'revoked';
  created_by: string | null;
  last_used_at: string | null;
  created_at: string | null;
}

export const KEY_COLUMNS = 'id, name, memo, key_hint, user_id, expires_at, revoked, created_by, last_used_at, created_at';

const iso = (v: any) => (v ? new Date(v).toISOString() : null);

export function toApiKeyJson(r: any): ApiKeyRow {
  const expired = !!r.expires_at && new Date(r.expires_at).getTime() <= Date.now();
  return {
    id: Number(r.id),
    name: r.name || '',
    memo: r.memo || '',
    key_hint: r.key_hint || '',
    user_id: String(r.user_id),
    expires_at: iso(r.expires_at),
    revoked: !!r.revoked,
    status: r.revoked ? 'revoked' : expired ? 'expired' : 'active',
    created_by: r.created_by || null,
    last_used_at: iso(r.last_used_at),
    created_at: iso(r.created_at),
  };
}

/** API通知の既定（未設定の人の通知範囲）。未設定なら「自分宛てだけ」 */
export async function getDefaultMode(pool: Pool, guildId: string): Promise<NotifyMode> {
  const res = await pool.query('SELECT default_mode FROM api_notify_settings WHERE guild_id = $1', [guildId]);
  const m = res.rows[0]?.default_mode;
  return isNotifyMode(m) ? m : 'self';
}

/** その人が自分で選んだ通知範囲（選んでいなければ null） */
export async function getUserMode(pool: Pool, guildId: string, userId: string): Promise<NotifyMode | null> {
  const res = await pool.query('SELECT mode FROM api_notify_prefs WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  const m = res.rows[0]?.mode;
  return isNotifyMode(m) ? m : null;
}

export function apiError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

type ApiAuth =
  | { ok: true; pool: Pool; guildId: string; key: ApiKeyRow }
  | { ok: false; response: NextResponse };

/**
 * 外部からの API リクエストを認証する。
 * キーは Authorization: Bearer <key> か X-API-Key: <key> で受け取り、URL のサーバーで発行されたものだけ通す。
 */
export async function requireApiKey(request: Request, guildId: string): Promise<ApiAuth> {
  if (!/^\d{15,25}$/.test(guildId)) return { ok: false, response: apiError('サーバーIDが不正です', 400) };
  const header = request.headers.get('authorization');
  const key = (header?.startsWith('Bearer ') ? header.substring(7) : request.headers.get('x-api-key') || '').trim();
  if (!key) return { ok: false, response: apiError('APIキーがありません', 401) };
  try {
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const res = await pool.query(
      `SELECT ${KEY_COLUMNS} FROM api_keys WHERE guild_id = $1 AND key_hash = $2`,
      [guildId, hashApiKey(key)]
    );
    // 別のサーバーのキーもここで「無効」になる（どのサーバーのキーかは答えない）
    if (!res.rows[0]) return { ok: false, response: apiError('このサーバーでは使えないAPIキーです', 401) };
    const row = toApiKeyJson(res.rows[0]);
    if (row.status === 'revoked') return { ok: false, response: apiError('このAPIキーは無効化されています', 403) };
    if (row.status === 'expired') return { ok: false, response: apiError('このAPIキーは有効期限が切れています', 403) };
    pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [row.id]).catch(() => {});
    return { ok: true, pool, guildId, key: row };
  } catch (e) {
    console.error('requireApiKey failed:', e);
    return { ok: false, response: apiError('サーバー内部エラー', 500) };
  }
}
