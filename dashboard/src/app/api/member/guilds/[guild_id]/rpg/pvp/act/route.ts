import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { pvpAct } from '@/lib/rpg/pvpServer';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/pvp/act  { match_id, move }  1ターン進める（勝敗はサーバーが計算） */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await pvpAct(c.pool, c.guildId, c.userId, body?.match_id, body?.move);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, events: r.events, view: r.view });
  } catch (e) {
    console.error('member rpg pvp act failed:', e);
    return jsonError('対戦を進められませんでした', 500);
  }
}
