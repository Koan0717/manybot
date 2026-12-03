import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { createListing, listMarket } from '@/lib/rpg/market';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/market  市場の一覧と自分の出品 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const market = await listMarket(c.pool, c.guildId, c.userId, c.settings, await c.job());
    return NextResponse.json({ success: true, ...market });
  } catch (e) {
    console.error('member rpg market list failed:', e);
    return jsonError('市場を読めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/market  { inv_id, qty, price }  出品する */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await createListing(c.pool, c.guildId, c.userId, body, c.settings, await c.job());
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, id: r.id });
  } catch (e) {
    console.error('member rpg market list item failed:', e);
    return jsonError('出品できませんでした', 500);
  }
}
