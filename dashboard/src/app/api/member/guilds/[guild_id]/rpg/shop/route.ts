import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { rpgMember } from '@/lib/rpg/memberApi';
import { buyListing, listShop } from '@/lib/rpg/shop';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/shop  運営ショップの商品・自分のランク・残高 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [listings, rank, bal, casino] = await Promise.all([
      listShop(c.pool, c.guildId),
      c.rank(),
      c.pool.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2', [c.guildId, c.userId]),
      loadCasinoSettings(c.pool, c.guildId).catch(() => null),
    ]);
    return NextResponse.json({ listings, rank, balance: Number(bal.rows[0]?.balance ?? 0), currency_name: casino?.currencyName ?? 'コイン' });
  } catch (e) {
    console.error('member rpg shop GET failed:', e);
    return jsonError('ショップを読み込めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/shop  { listing_id }  1つ買う */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.listing_id !== 'string') return jsonError('商品の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await buyListing(c.pool, c.guildId, c.userId, body.listing_id, await c.rank());
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, balance: r.balance, item: r.item });
  } catch (e) {
    console.error('member rpg shop POST failed:', e);
    return jsonError('買えませんでした', 500);
  }
}
