import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { learnTome } from '@/lib/rpg/craftServer';
import { rpgMember } from '@/lib/rpg/memberApi';
import { loadRpgProfile } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/learn  { inv_id }  魔導書を使って魔法を覚える */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (typeof body?.inv_id !== 'string') return jsonError('品物の指定が不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await learnTome(c.pool, c.guildId, c.userId, body.inv_id);
    if (!r.ok) return jsonError(r.error, r.status);
    const profile = await loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, await c.rank(), c.roles, await c.downgraded());
    return NextResponse.json({ success: true, spell: r.spell, profile });
  } catch (e) {
    console.error('member rpg learn POST failed:', e);
    return jsonError('覚えられませんでした', 500);
  }
}
