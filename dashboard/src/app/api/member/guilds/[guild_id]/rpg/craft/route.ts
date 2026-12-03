import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { craft, listRecipes } from '@/lib/rpg/craftServer';
import { itemDefMap } from '@/lib/rpg/inventory';
import type { RpgItemDef } from '@/lib/rpg/items';
import { rpgMember } from '@/lib/rpg/memberApi';
import { jobRecipeInputs } from '@/lib/rpg/jobs';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/craft  レシピ・使う品物の定義・自分の素材の数・ランク・残高 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const defs = await itemDefMap(c.pool, c.guildId);
    const [list, job, rank, bal, inv, casino] = await Promise.all([
      listRecipes(c.pool, c.guildId, { defs }),
      c.job(),
      c.rank(),
      c.pool.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2', [c.guildId, c.userId]),
      c.pool.query('SELECT item_id, SUM(qty)::int AS qty FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 GROUP BY item_id', [c.guildId, c.userId]),
      loadCasinoSettings(c.pool, c.guildId).catch(() => null),
    ]);
    // 職業の得意（鍛冶師・魔導士）で減った素材の数を出す
    const recipes = list.map((r) => ({ ...r, inputs: jobRecipeInputs(r, defs.get(r.output.item_id)?.type, job) }));
    const items: Record<string, RpgItemDef> = {};
    for (const r of recipes) for (const id of [r.output.item_id, ...r.inputs.map((i) => i.item_id)]) items[id] = defs.get(id)!;
    const have: Record<string, number> = {};
    for (const row of inv.rows) have[String(row.item_id)] = Number(row.qty);
    return NextResponse.json({ recipes, items, have, rank, balance: Number(bal.rows[0]?.balance ?? 0), currency_name: casino?.currencyName ?? 'コイン' });
  } catch (e) {
    console.error('member rpg craft GET failed:', e);
    return jsonError('工房を読み込めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/craft  { recipe_id }  レシピで1回作る */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.recipe_id !== 'string') return jsonError('レシピの指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await craft(c.pool, c.guildId, c.userId, body.recipe_id, await c.rank(), await c.job());
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, item: r.item, qty: r.qty, balance: r.balance });
  } catch (e) {
    console.error('member rpg craft POST failed:', e);
    return jsonError('作れませんでした', 500);
  }
}
