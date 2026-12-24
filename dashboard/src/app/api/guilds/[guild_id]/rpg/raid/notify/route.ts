import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';

export const dynamic = 'force-dynamic';

const SNOWFLAKE = /^\d{17,20}$/;

/** POST /api/guilds/[guild_id]/rpg/raid/notify  { channel_id?: string }  レイド告知を Bot に依頼する */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;

    const body = await request.json().catch(() => ({}));
    const rawChannel = typeof body?.channel_id === 'string' ? body.channel_id.trim() : access.settings.raid_notify_channel_id ?? '';
    if (!SNOWFLAKE.test(rawChannel)) {
      return NextResponse.json({ error: '有効なチャンネルID（17〜20桁の数字）を入力してください' }, { status: 400 });
    }

    await pool.query('INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3)', [
      params.guild_id,
      rawChannel,
      'rpg_raid_notify',
    ]);

    return NextResponse.json({ success: true, channel_id: rawChannel });
  } catch (e: any) {
    console.error('RPG raid notify error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}
