import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { rpgMember } from '@/lib/rpg/memberApi';
import { readUserFaction } from '@/lib/rpg/server';
import { attachDiscounts, buyListing, listShop } from '@/lib/rpg/shop';
import { COLORLESS_EXCHANGES } from '@/lib/rpg/shops';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/shop  運営ショップの商品・派閥割引・交換所・自分のランク・残高 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rawListings, rank, downgraded, bal, mats, casino] = await Promise.all([
      listShop(c.pool, c.guildId),
      c.rank(),
      c.downgraded(),
      c.pool.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2', [c.guildId, c.userId]),
      c.pool.query('SELECT item_id, COALESCE(SUM(qty), 0)::int AS qty FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 GROUP BY item_id', [
        c.guildId,
        c.userId,
      ]),
      loadCasinoSettings(c.pool, c.guildId).catch(() => null),
    ]);
    const faction = await readUserFaction(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded);
    const listings = attachDiscounts(rawListings, faction);
    const material_counts: Record<string, number> = {};
    for (const row of mats.rows) material_counts[String(row.item_id)] = Number(row.qty) || 0;
    return NextResponse.json({
      listings,
      rank,
      faction,
      balance: Number(bal.rows[0]?.balance ?? 0),
      currency_name: casino?.currencyName ?? 'コイン',
      exchanges: COLORLESS_EXCHANGES,
      material_counts,
    });
  } catch (e) {
    console.error('member rpg shop GET failed:', e);
    return jsonError('ショップを読み込めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/shop  { listing_id, qty? }  指定個数買う（既定1） */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.listing_id !== 'string') return jsonError('商品の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const faction = await readUserFaction(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded);
    const qty = body.qty === undefined ? 1 : Number(body.qty);
    const r = await buyListing(c.pool, c.guildId, c.userId, body.listing_id, rank, faction, qty);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, balance: r.balance, item: r.item, paid: r.paid, qty: r.qty });
  } catch (e) {
    console.error('member rpg shop POST failed:', e);
    return jsonError('買えませんでした', 500);
  }
}
