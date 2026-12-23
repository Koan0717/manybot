import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { EQUIP_SLOTS, equipItem, loadInventory, type EquipSlot } from '@/lib/rpg/inventory';
import { rpgMember } from '@/lib/rpg/memberApi';
import { loadRpgProfile } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/inventory  自分の持ち物と、装備を含むプロフィール */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const [items, profile] = await Promise.all([
      loadInventory(c.pool, c.guildId, c.userId),
      loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded),
    ]);
    return NextResponse.json({ items, profile, rank });
  } catch (e) {
    console.error('member rpg inventory GET failed:', e);
    return jsonError('持ち物を読み込めませんでした', 500);
  }
}

/** PUT /api/member/guilds/[guild_id]/rpg/inventory  { slot, inv_id }  装備する（inv_id が null なら外す） */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  const slot = body?.slot as EquipSlot;
  if (!EQUIP_SLOTS.includes(slot)) return jsonError('装備する場所が不正です', 400);
  const invId = body?.inv_id === null ? null : typeof body?.inv_id === 'string' ? body.inv_id : undefined;
  if (invId === undefined) return jsonError('品物の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await equipItem(c.pool, c.guildId, c.userId, slot, invId, rank);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, profile: await loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, rank, c.roles, downgraded) });
  } catch (e) {
    console.error('member rpg inventory PUT failed:', e);
    return jsonError('装備できませんでした', 500);
  }
}
