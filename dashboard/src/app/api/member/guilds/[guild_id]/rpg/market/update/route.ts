import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { updateListingPrice } from '@/lib/rpg/market';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/market/update  { id, price }  自分の出品の値段を変更する */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await updateListingPrice(c.pool, c.guildId, c.userId, body?.id, Number(body?.price));
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, price: r.price });
  } catch (e) {
    console.error('member rpg market update failed:', e);
    return jsonError('値段を変更できませんでした', 500);
  }
}
