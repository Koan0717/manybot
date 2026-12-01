import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { getRequestSession } from '@/lib/circleAuth';
import {
  KEY_COLUMNS,
  MAX_EXPIRES_DAYS,
  MAX_KEYS_PER_GUILD,
  MAX_KEY_MEMO,
  MAX_KEY_NAME,
  ensureApiSchema,
  generateApiKey,
  hashApiKey,
  keyHint,
  toApiKeyJson,
} from '@/lib/apiKeys';

export const dynamic = 'force-dynamic';

/** このサーバーで発行したAPIキーの一覧（キー本体は返さない） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const guildId = params.guild_id;
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const res = await pool.query(`SELECT ${KEY_COLUMNS} FROM api_keys WHERE guild_id = $1 ORDER BY id DESC`, [guildId]);
    return NextResponse.json({ keys: res.rows.map(toApiKeyJson) });
  } catch (e: any) {
    console.error('API keys GET error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * APIキーを発行する。キー本体はこのレスポンスでだけ返す（DBにはハッシュだけ保存）。
 * body: { name, memo, user_id, expires_days }（expires_days = 0 なら無期限）
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const guildId = params.guild_id;
    const body = await request.json().catch(() => ({}));
    const name = String(body.name ?? '').trim().slice(0, MAX_KEY_NAME);
    const memo = String(body.memo ?? '').trim().slice(0, MAX_KEY_MEMO);
    const userId = String(body.user_id ?? '');
    const days = Number(body.expires_days);
    if (!name) return NextResponse.json({ error: '名前を入力してください' }, { status: 400 });
    if (!/^\d{15,25}$/.test(userId)) return NextResponse.json({ error: 'APIキーを使う人を選んでください' }, { status: 400 });
    if (!Number.isInteger(days) || days < 0 || days > MAX_EXPIRES_DAYS) {
      return NextResponse.json({ error: `有効期限は0〜${MAX_EXPIRES_DAYS}日の整数で入力してください（0は無期限）` }, { status: 400 });
    }

    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const count = await pool.query('SELECT COUNT(*)::int AS n FROM api_keys WHERE guild_id = $1', [guildId]);
    if (count.rows[0].n >= MAX_KEYS_PER_GUILD) {
      return NextResponse.json({ error: `APIキーは1つのサーバーで${MAX_KEYS_PER_GUILD}個までです。使わないキーを削除してください` }, { status: 400 });
    }

    const session = await getRequestSession(request);
    const key = generateApiKey();
    const res = await pool.query(
      `INSERT INTO api_keys (guild_id, name, memo, key_hash, key_hint, user_id, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::int = 0 THEN NULL ELSE NOW() + make_interval(days => $7::int) END, $8)
       RETURNING ${KEY_COLUMNS}`,
      [guildId, name, memo, hashApiKey(key), keyHint(key), userId, days, session?.username || null]
    );
    return NextResponse.json({ key, item: toApiKeyJson(res.rows[0]) });
  } catch (e: any) {
    console.error('API keys POST error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}
