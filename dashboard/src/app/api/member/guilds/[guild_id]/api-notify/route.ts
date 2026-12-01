import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { KEY_COLUMNS, ensureApiSchema, getDefaultMode, getUserMode, isNotifyMode, toApiKeyJson } from '@/lib/apiKeys';

export const dynamic = 'force-dynamic';

type Ctx = { params: { guild_id: string } };

/**
 * アクティビティの「API設定」: 自分が使う人に指定されたAPIキーと、API通知の範囲。
 * 自分宛てのキーが1つも無ければ has_key: false（タブを出さない）。
 */
export async function GET(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  try {
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const res = await pool.query(
      `SELECT ${KEY_COLUMNS} FROM api_keys WHERE guild_id = $1 AND user_id = $2 ORDER BY id DESC`,
      [guildId, session.discord_id]
    );
    const keys = res.rows
      .map(toApiKeyJson)
      .map(({ id, name, memo, key_hint, expires_at, status, last_used_at, created_at }) => ({
        id, name, memo, key_hint, expires_at, status, last_used_at, created_at,
      }));
    if (!keys.length) return NextResponse.json({ has_key: false });
    return NextResponse.json({
      has_key: true,
      keys,
      mode: await getUserMode(pool, guildId, session.discord_id),
      default_mode: await getDefaultMode(pool, guildId),
    });
  } catch (e) {
    console.error('Member API notify GET error:', e);
    return jsonError('API設定を取得できませんでした', 500);
  }
}

/** body: { mode: 'all' | 'self' | null }（null はサーバーの既定に従う） */
export async function PUT(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  try {
    const body = await request.json().catch(() => ({}));
    const mode = body.mode ?? null;
    if (mode !== null && !isNotifyMode(mode)) return jsonError('通知範囲が不正です', 400);
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const has = await pool.query('SELECT 1 FROM api_keys WHERE guild_id = $1 AND user_id = $2 LIMIT 1', [guildId, session.discord_id]);
    if (!has.rows[0]) return jsonError('このサーバーであなたが使えるAPIキーはありません', 403);
    if (mode === null) {
      await pool.query('DELETE FROM api_notify_prefs WHERE guild_id = $1 AND user_id = $2', [guildId, session.discord_id]);
    } else {
      await pool.query(
        `INSERT INTO api_notify_prefs (guild_id, user_id, mode, updated_at) VALUES ($1, $2, $3, NOW())
         ON CONFLICT (guild_id, user_id) DO UPDATE SET mode = $3, updated_at = NOW()`,
        [guildId, session.discord_id, mode]
      );
    }
    return NextResponse.json({ success: true, mode, default_mode: await getDefaultMode(pool, guildId) });
  } catch (e) {
    console.error('Member API notify PUT error:', e);
    return jsonError('API設定を保存できませんでした', 500);
  }
}
