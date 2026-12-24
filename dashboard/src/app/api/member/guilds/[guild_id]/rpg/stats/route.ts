import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadRoleKinds } from '@/lib/memberRoles';
import { rankOf } from '@/lib/rpg/items';
import { loadRpgSettings, saveRpgAlloc } from '@/lib/rpg/server';
import { sanitizeAlloc } from '@/lib/rpg/stats';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/member/guilds/[guild_id]/rpg/stats  { alloc: { hp, atk, mag, def }, max_cost? }
 * VC ポイントの振り分けを保存する。どれかを減らすときは振り直しの値段（鯖内通貨）がかかる。
 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  const body = await request.json().catch(() => null);
  const alloc = sanitizeAlloc(body?.alloc);
  if (!alloc) return jsonError('振り分けが不正です', 400);
  try {
    const pool = await getPool(guildId);
    const settings = await loadRpgSettings(pool, guildId);
    if (!settings.is_enabled) return jsonError('RPGは現在遊べません', 403);
    // max_cost: 払ってよい上限（ゲームからは 0 = 足すだけ）。無ければ上限なし
    const maxCost = typeof body?.max_cost === 'number' && body.max_cost >= 0 ? body.max_cost : undefined;
    const roleKinds = await loadRoleKinds(pool, guildId);
    const rank = rankOf(member.roles, roleKinds);
    const downgraded = member.roles.some((id) => roleKinds.downgradeIds.has(id));
    if (settings.hide_rpg_for_downgraded && downgraded) return jsonError('RPGは現在遊べません', 403);
    const r = await saveRpgAlloc(pool, guildId, session.discord_id, alloc, settings, rank, { maxCost, roles: member.roles, downgraded });
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, profile: r.profile, cost: r.cost, balance: r.balance });
  } catch (e) {
    console.error('member rpg stats PUT failed:', e);
    return jsonError('振り分けを保存できませんでした', 500);
  }
}
