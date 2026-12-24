import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { useConsumable } from '@/lib/rpg/inventory';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/use  消耗品を使う（2D フィールド・戦闘） */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.inv_id !== 'string') return jsonError('消耗品の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await useConsumable(c.pool, c.guildId, c.userId, body.inv_id, {
      inBattle: body?.in_battle === true,
      isBoss: body?.is_boss === true,
    });
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, item: r.item, effect: r.item.effect, remaining: r.remaining_qty });
  } catch (e) {
    console.error('member rpg use POST failed:', e);
    return jsonError('消耗品を使えませんでした', 500);
  }
}
