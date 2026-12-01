import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { ensureApiSchema, getDefaultMode, isNotifyMode } from '@/lib/apiKeys';

export const dynamic = 'force-dynamic';

/** API通知の既定（キーを使う人が自分で選んでいないときの通知範囲）と、自分で選んだ人の一覧 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const guildId = params.guild_id;
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const default_mode = await getDefaultMode(pool, guildId);
    const prefs = await pool.query(
      'SELECT user_id::text AS user_id, mode, updated_at FROM api_notify_prefs WHERE guild_id = $1 ORDER BY updated_at DESC',
      [guildId]
    );
    return NextResponse.json({
      default_mode,
      prefs: prefs.rows.map((r: any) => ({ user_id: r.user_id, mode: r.mode, updated_at: new Date(r.updated_at).toISOString() })),
    });
  } catch (e: any) {
    console.error('API notify GET error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const guildId = params.guild_id;
    const body = await request.json().catch(() => ({}));
    if (!isNotifyMode(body.default_mode)) return NextResponse.json({ error: '通知範囲が不正です' }, { status: 400 });
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    await pool.query(
      `INSERT INTO api_notify_settings (guild_id, default_mode, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (guild_id) DO UPDATE SET default_mode = $2, updated_at = NOW()`,
      [guildId, body.default_mode]
    );
    return NextResponse.json({ success: true, default_mode: body.default_mode });
  } catch (e: any) {
    console.error('API notify POST error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}
