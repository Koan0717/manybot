import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { claimRewards } from '@/lib/rpg/events';
import { rpgMember } from '@/lib/rpg/memberApi';
import { loadRpgProfile } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** POST /api/member/guilds/[guild_id]/rpg/rewards  届いているイベント報酬をまとめて受け取る */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const r = await claimRewards(c.pool, c.guildId, c.userId);
    const [casino, profile] = await Promise.all([
      loadCasinoSettings(c.pool, c.guildId).catch(() => null),
      loadRpgProfile(c.pool, c.guildId, c.userId, c.settings, await c.rank(), c.roles, await c.downgraded()),
    ]);
    return NextResponse.json({ ...r, profile, currency_name: casino?.currencyName ?? 'コイン' });
  } catch (e) {
    console.error('member rpg rewards POST failed:', e);
    return jsonError('報酬を受け取れませんでした', 500);
  }
}
