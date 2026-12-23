import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { saveRpgFaction } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/faction  { faction?, dark_style? }  派閥または闇スタイルを保存 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await saveRpgFaction(
      c.pool,
      c.guildId,
      c.userId,
      { faction: body?.faction, dark_style: body?.dark_style },
      c.settings,
      rank,
      c.roles,
      downgraded
    );
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, profile: r.profile });
  } catch (e) {
    console.error('member rpg faction POST failed:', e);
    return jsonError('派閥を保存できませんでした', 500);
  }
}
