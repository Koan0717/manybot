import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadRoleKinds } from '@/lib/memberRoles';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { claimRpgMilestone, loadRpgSettings } from '@/lib/rpg/server';
import { isRpgMilestone } from '@/lib/rpg/shared';

export const dynamic = 'force-dynamic';

/**
 * POST /api/member/guilds/[guild_id]/rpg/reward  { milestone }
 * 節目の報酬（鯖内通貨）を受け取る。先にセーブしておくこと（保存済みのセーブデータで達成を確かめる）。
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  const body = await request.json().catch(() => null);
  if (!isRpgMilestone(body?.milestone)) return jsonError('節目の指定が不正です', 400);
  try {
    const pool = await getPool(guildId);
    const [settings, roleKinds] = await Promise.all([loadRpgSettings(pool, guildId), loadRoleKinds(pool, guildId)]);
    if (!settings.is_enabled || (settings.hide_rpg_for_downgraded && member.roles.some((id) => roleKinds.downgradeIds.has(id)))) {
      return jsonError('RPGは現在遊べません', 403);
    }
    const r = await claimRpgMilestone(pool, guildId, session.discord_id, body.milestone, settings);
    if (!r.ok) return jsonError(r.error, r.status);
    const casino = await loadCasinoSettings(pool, guildId).catch(() => null);
    return NextResponse.json({ ...r, currency_name: casino?.currencyName ?? 'コイン' });
  } catch (e) {
    console.error('member rpg reward failed:', e);
    return jsonError('報酬を受け取れませんでした', 500);
  }
}
