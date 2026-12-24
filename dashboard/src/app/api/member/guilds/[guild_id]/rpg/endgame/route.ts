import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { getEndgameSummary } from '@/lib/rpg/endgameServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/endgame  エンドコンテンツ5種の解放状態・サマリー */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const summary = await getEndgameSummary(c.pool, c.guildId, c.userId);
    return NextResponse.json(summary);
  } catch (e) {
    console.error('member rpg endgame GET failed:', e);
    return jsonError('エンドコンテンツ情報の読み込みに失敗しました', 500);
  }
}
