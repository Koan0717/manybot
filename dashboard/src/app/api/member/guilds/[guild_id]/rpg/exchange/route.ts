import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { exchangeColorless } from '@/lib/rpg/enchantServer';
import { rpgMember } from '@/lib/rpg/memberApi';
import { readUserFaction } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/exchange  無色の庭 専用交換所 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.exchange_id !== 'string') return jsonError('交換レシピの指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const faction = await readUserFaction(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded);
    const r = await exchangeColorless(c.pool, c.guildId, c.userId, body.exchange_id, faction);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, item: r.item, qty: r.qty });
  } catch (e) {
    console.error('member rpg exchange POST failed:', e);
    return jsonError('交換できませんでした', 500);
  }
}
