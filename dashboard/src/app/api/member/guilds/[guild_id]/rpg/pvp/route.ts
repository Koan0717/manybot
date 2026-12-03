import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { rpgMember } from '@/lib/rpg/memberApi';
import { pvpOverview, setPvpOptOut } from '@/lib/rpg/pvpServer';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/pvp  闘技場: 自分の戦績・挑める相手・ランキング・終わっていない対戦 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    return NextResponse.json(await pvpOverview(c.pool, c.guildId, c.userId, c.settings));
  } catch (e) {
    console.error('member rpg pvp GET failed:', e);
    return jsonError('闘技場を読み込めませんでした', 500);
  }
}

/** POST /api/member/guilds/[guild_id]/rpg/pvp  { opt_out: boolean }  「挑戦を受けない」を切りかえる */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.opt_out !== 'boolean') return jsonError('opt_out を指定してください', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    await setPvpOptOut(c.pool, c.guildId, c.userId, body.opt_out);
    return NextResponse.json({ success: true, opt_out: body.opt_out });
  } catch (e) {
    console.error('member rpg pvp POST failed:', e);
    return jsonError('保存できませんでした', 500);
  }
}
