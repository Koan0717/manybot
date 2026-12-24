import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { loadRoleKinds } from '@/lib/memberRoles';
import { rankOf } from '@/lib/rpg/items';
import {
  claimedMilestones,
  deleteRpgSave,
  loadNpcCharacters,
  loadPlayerCharacter,
  loadRpgProfile,
  loadRpgSave,
  loadRpgSettings,
  writeRpgSave,
} from '@/lib/rpg/server';
import { sanitizeRpgSave } from '@/lib/rpg/shared';
import { pendingRewards } from '@/lib/rpg/events';
import { staffRole } from '@/lib/rpg/staff';

export const dynamic = 'force-dynamic';

const displayNameOf = (m: { nick?: string | null; user: { username: string; global_name?: string | null } }) => m.nick || m.user.global_name || m.user.username;

/**
 * GET /api/member/guilds/[guild_id]/rpg
 * RPG が有効か・ゲームの設定（報酬額など）・自分のセーブデータ・受け取り済みの報酬・キャラの見た目・VC ポイント。
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    const [settings, roleKinds] = await Promise.all([
      loadRpgSettings(pool, guildId),
      loadRoleKinds(pool, guildId),
    ]);
    const downgraded = member.roles.some((id) => roleKinds.downgradeIds.has(id));
    if (!settings.is_enabled || (settings.hide_rpg_for_downgraded && downgraded)) return NextResponse.json({ enabled: false });
    const rank = rankOf(member.roles, roleKinds);
    const [save, claimed, casino, npcs, avatar, profile, pending_rewards, staff_role] = await Promise.all([
      loadRpgSave(pool, guildId, session.discord_id),
      claimedMilestones(pool, guildId, session.discord_id),
      loadCasinoSettings(pool, guildId).catch(() => null),
      loadNpcCharacters(pool, guildId),
      settings.allow_custom_avatar ? loadPlayerCharacter(pool, guildId, session.discord_id) : null,
      loadRpgProfile(pool, guildId, session.discord_id, settings, rank, member.roles, downgraded),
      pendingRewards(pool, guildId, session.discord_id),
      staffRole(pool, guildId, member.roles).catch(() => null),
    ]);
    return NextResponse.json({
      enabled: true,
      settings,
      currency_name: casino?.currencyName ?? 'コイン',
      display_name: displayNameOf(member),
      save,
      claimed,
      npcs,
      avatar,
      profile,
      pending_rewards,
      staff_role,
    });
  } catch (e) {
    console.error('member rpg GET failed:', e);
    return jsonError('RPGの情報を取得できませんでした', 500);
  }
}

/** PUT /api/member/guilds/[guild_id]/rpg  { save }  セーブする */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  const body = await request.json().catch(() => null);
  const save = sanitizeRpgSave(body?.save);
  if (!save) return jsonError('セーブデータが不正です', 400);
  try {
    const pool = await getPool(guildId);
    const [settings, roleKinds] = await Promise.all([loadRpgSettings(pool, guildId), loadRoleKinds(pool, guildId)]);
    if (!settings.is_enabled || (settings.hide_rpg_for_downgraded && member.roles.some((id) => roleKinds.downgradeIds.has(id)))) {
      return jsonError('RPGは現在遊べません', 403);
    }
    await writeRpgSave(pool, guildId, session.discord_id, displayNameOf(member), save);
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('member rpg PUT failed:', e);
    return jsonError('セーブできませんでした', 500);
  }
}

/** DELETE /api/member/guilds/[guild_id]/rpg  セーブデータを消して最初から（設定で許可されているときだけ） */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    const [settings, roleKinds] = await Promise.all([loadRpgSettings(pool, guildId), loadRoleKinds(pool, guildId)]);
    if (!settings.is_enabled || (settings.hide_rpg_for_downgraded && member.roles.some((id) => roleKinds.downgradeIds.has(id)))) {
      return jsonError('RPGは現在遊べません', 403);
    }
    if (!settings.allow_restart) return jsonError('このサーバーでは最初からやり直すことはできません', 403);
    await deleteRpgSave(pool, guildId, session.discord_id);
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('member rpg DELETE failed:', e);
    return jsonError('データを消せませんでした', 500);
  }
}
