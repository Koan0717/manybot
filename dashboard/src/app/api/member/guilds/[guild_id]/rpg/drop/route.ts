import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { claimDrops } from '@/lib/rpg/craftServer';
import { rpgMember } from '@/lib/rpg/memberApi';
import { jobDropLimit } from '@/lib/rpg/jobs';

export const dynamic = 'force-dynamic';

/**
 * POST /api/member/guilds/[guild_id]/rpg/drop  { enemies: string[] }
 * 戦闘に勝ったときの素材。何を落とすかはサーバーが決め、1日の回数に上限がある。
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    return NextResponse.json(
      await claimDrops(c.pool, c.guildId, c.userId, body?.enemies, {
        ...c.settings,
        drop_daily_limit: jobDropLimit(c.settings.drop_daily_limit, await c.job()),
      })
    );
  } catch (e) {
    console.error('member rpg drop POST failed:', e);
    return jsonError('素材を受け取れませんでした', 500);
  }
}
