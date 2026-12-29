import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { getPvpMatch } from '@/lib/rpg/pvpServer';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/pvp/match?match_id=...  リアルタイム対戦の状態を取得 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const { searchParams } = new URL(request.url);
  const matchId = searchParams.get('match_id');
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await getPvpMatch(c.pool, c.guildId, c.userId, matchId, c.settings);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, view: r.view });
  } catch (e) {
    console.error('member rpg pvp match GET failed:', e);
    return jsonError('対戦状態を取得できませんでした', 500);
  }
}
