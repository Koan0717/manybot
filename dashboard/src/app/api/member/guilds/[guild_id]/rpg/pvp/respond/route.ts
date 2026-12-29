import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { respondPvpMatch } from '@/lib/rpg/pvpServer';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/pvp/respond  { match_id, action: 'accept' | 'decline' | 'cancel' } */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await respondPvpMatch(c.pool, c.guildId, c.userId, body?.match_id, body?.action, c.settings);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, view: r.view });
  } catch (e) {
    console.error('member rpg pvp respond failed:', e);
    return jsonError('対戦の応答に失敗しました', 500);
  }
}
