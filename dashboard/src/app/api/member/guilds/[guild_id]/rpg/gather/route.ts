import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { gatherAt } from '@/lib/rpg/craftServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/gather  { point_id }  マップの採集ポイントで採る */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await gatherAt(c.pool, c.guildId, c.userId, body?.point_id, c.settings);
    if (!r.ok) return NextResponse.json({ error: r.error, wait_min: r.wait_min ?? null }, { status: r.status });
    return NextResponse.json({ success: true, item_id: r.item_id, qty: r.qty, name: r.name });
  } catch (e) {
    console.error('member rpg gather POST failed:', e);
    return jsonError('採集できませんでした', 500);
  }
}
