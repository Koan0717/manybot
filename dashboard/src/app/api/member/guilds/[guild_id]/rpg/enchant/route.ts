import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { applyEnchant, enhanceGear } from '@/lib/rpg/enchantServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/enchant  装備の強化 or 刻印付与 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === 'string' ? body.action : '';
  if (action !== 'enhance' && action !== 'enchant') return jsonError('操作の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    if (action === 'enhance') {
      const r = await enhanceGear(c.pool, c.guildId, c.userId, body?.inv_id);
      if (!r.ok) return jsonError(r.error, r.status);
      return NextResponse.json({ success: true, enhanced: r.success, enhance_lv: r.enhance_lv, balance: r.balance, item: r.item });
    }
    const r = await applyEnchant(c.pool, c.guildId, c.userId, body?.inv_id, body?.enchant_id);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, enchant_id: r.enchant_id, balance: r.balance, item: r.item });
  } catch (e) {
    console.error('member rpg enchant POST failed:', e);
    return jsonError('強化工房の処理に失敗しました', 500);
  }
}
