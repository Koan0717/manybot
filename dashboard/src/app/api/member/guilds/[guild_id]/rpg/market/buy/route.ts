import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { buyMarketListing } from '@/lib/rpg/market';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/market/buy  { id }  出品を買う */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await buyMarketListing(c.pool, c.guildId, c.userId, body?.id);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, balance: r.balance, item: r.item, qty: r.qty });
  } catch (e) {
    console.error('member rpg market buy failed:', e);
    return jsonError('買えませんでした', 500);
  }
}
