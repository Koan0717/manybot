import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { cancelListing } from '@/lib/rpg/market';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/market/cancel  { id }  自分の出品を取り下げる */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await cancelListing(c.pool, c.guildId, c.userId, body?.id);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('member rpg market cancel failed:', e);
    return jsonError('取り下げられませんでした', 500);
  }
}
