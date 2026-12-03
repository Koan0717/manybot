import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { saveRpgJob } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/job  { job }  職業を選ぶ（ロールが当たる職業の中から） */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await saveRpgJob(c.pool, c.guildId, c.userId, body?.job, c.settings, await c.rank(), c.roles);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, profile: r.profile });
  } catch (e) {
    console.error('member rpg job POST failed:', e);
    return jsonError('職業を保存できませんでした', 500);
  }
}
