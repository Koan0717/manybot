import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { loadStaffView, staffAction, staffRole } from '@/lib/rpg/staff';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/staff  ショップ管理（従業員・統括だけ） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const role = await staffRole(c.pool, c.guildId, c.roles);
    if (!role) return jsonError('ショップの統括・許可された従業員だけが使えます', 403);
    return NextResponse.json({ success: true, ...(await loadStaffView(c.pool, c.guildId, role)) });
  } catch (e) {
    console.error('member rpg staff GET failed:', e);
    return jsonError('ショップ管理を読めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/staff  { action, ... }  ショップ管理の操作 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const role = await staffRole(c.pool, c.guildId, c.roles);
    const r = await staffAction(c.pool, c.guildId, c.userId, role, body);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, listing: r.listing ?? null });
  } catch (e) {
    console.error('member rpg staff POST failed:', e);
    return jsonError('操作できませんでした', 500);
  }
}
