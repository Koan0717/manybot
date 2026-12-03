import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { grantEvent } from '@/lib/rpg/events';

export const dynamic = 'force-dynamic';

/** POST /api/guilds/[guild_id]/rpg/events/grant  { event_id, user_ids }  達成者に配る */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const body = await request.json().catch(() => null);
    if (typeof body?.event_id !== 'string' || !Array.isArray(body?.user_ids)) return NextResponse.json({ error: '内容が不正です' }, { status: 400 });
    const pool = await getPool(params.guild_id);
    return NextResponse.json({ success: true, ...(await grantEvent(pool, params.guild_id, body.event_id, body.user_ids)) });
  } catch (e: any) {
    console.error('RPG events grant error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}
