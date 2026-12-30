import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { applyEnchant, ascendGear, enhanceGear, levelUpGear } from '@/lib/rpg/enchantServer';
import { loadInventory } from '@/lib/rpg/inventory';
import { rpgMember } from '@/lib/rpg/memberApi';
import { loadRpgProfile } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/enchant  装備の強化・刻印付与・レベルアップ・限界突破 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === 'string' ? body.action : '';
  if (action !== 'enhance' && action !== 'enchant' && action !== 'levelup' && action !== 'ascend') {
    return jsonError('操作の指定が不正です', 400);
  }
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    if (action === 'enhance') {
      const r = await enhanceGear(c.pool, c.guildId, c.userId, body?.inv_id);
      if (!r.ok) return jsonError(r.error, r.status);
      return NextResponse.json({ success: true, enhanced: r.success, enhance_lv: r.enhance_lv, balance: r.balance, item: r.item });
    }
    if (action === 'enchant') {
      const r = await applyEnchant(c.pool, c.guildId, c.userId, body?.inv_id, body?.enchant_id);
      if (!r.ok) return jsonError(r.error, r.status);
      return NextResponse.json({ success: true, enchant_id: r.enchant_id, balance: r.balance, item: r.item });
    }
    if (action === 'levelup') {
      const r = await levelUpGear(c.pool, c.guildId, c.userId, body?.inv_id, body?.materials);
      if (!r.ok) return jsonError(r.error, r.status);
      const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
      const [profile, items] = await Promise.all([
        loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded),
        loadInventory(c.pool, c.guildId, c.userId),
      ]);
      return NextResponse.json({
        success: true,
        gear_lv: r.gear_lv,
        gear_exp: r.gear_exp,
        gear_asc: r.gear_asc,
        cap: r.cap,
        prev_lv: r.prev_lv,
        gained_levels: r.gained_levels,
        added_exp: r.added_exp,
        balance: r.balance,
        item: r.item,
        profile,
        items,
      });
    }
    const r = await ascendGear(c.pool, c.guildId, c.userId, body?.inv_id);
    if (!r.ok) return jsonError(r.error, r.status);
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const [profile, items] = await Promise.all([
      loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded),
      loadInventory(c.pool, c.guildId, c.userId),
    ]);
    return NextResponse.json({
      success: true,
      gear_lv: r.gear_lv,
      gear_exp: r.gear_exp,
      gear_asc: r.gear_asc,
      cap: r.cap,
      prev_cap: r.prev_cap,
      balance: r.balance,
      item: r.item,
      profile,
      items,
    });
  } catch (e) {
    console.error('member rpg enchant POST failed:', e);
    return jsonError('強化工房の処理に失敗しました', 500);
  }
}
