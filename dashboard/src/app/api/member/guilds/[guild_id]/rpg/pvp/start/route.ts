import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rankOfMember, rpgMember } from '@/lib/rpg/memberApi';
import { startPvpMatch } from '@/lib/rpg/pvpServer';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/pvp/start  { opponent_id, mode?: 'ai' | 'realtime' }  闘技場で挑む */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await startPvpMatch(
      c.pool,
      c.guildId,
      c.userId,
      body?.opponent_id,
      c.settings,
      { rank: await c.rank(), roles: c.roles, downgraded: await c.downgraded() },
      rankOfMember(c.pool, c.guildId),
      body?.mode
    );
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, view: r.view });
  } catch (e) {
    console.error('member rpg pvp start failed:', e);
    return jsonError('対戦を始められませんでした', 500);
  }
}
