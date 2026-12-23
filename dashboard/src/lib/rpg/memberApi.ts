/**
 * メンバー用 RPG API の共通の下ごしらえ（ログイン確認・RPG が有効か・ランク・評価落ち判定）。
 */
import type { Pool } from 'pg';
import type { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { DiscordApiError, fetchGuildMemberCached } from '@/lib/discordApi';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadRoleKinds, type RoleKinds } from '@/lib/memberRoles';
import { rankOf, type RpgRank } from './items';
import { loadRpgSettings } from './server';
import type { RpgSettings } from './shared';

export type RpgMemberContext =
  | {
      ok: true;
      guildId: string;
      userId: string;
      pool: Pool;
      settings: RpgSettings;
      /** その人のロール */
      roles: string[];
      rank: () => Promise<RpgRank>;
      /** 評価落ちロールを持っているか */
      downgraded: () => Promise<boolean>;
    }
  | { ok: false; response: NextResponse };

export async function rpgMember(request: Request, guildIdParam: string): Promise<RpgMemberContext> {
  const access = await requireGuildMember(request, guildIdParam);
  if (!access.ok) return { ok: false, response: access.response };
  const { guildId, session, member } = access;
  const pool = await getPool(guildId);
  const settings = await loadRpgSettings(pool, guildId);
  if (!settings.is_enabled) return { ok: false, response: jsonError('RPGは現在遊べません', 403) };
  let roleKindsPromise: Promise<RoleKinds> | null = null;
  const getRoleKinds = () => {
    if (!roleKindsPromise) roleKindsPromise = loadRoleKinds(pool, guildId);
    return roleKindsPromise;
  };
  return {
    ok: true,
    guildId,
    userId: session.discord_id,
    pool,
    settings,
    roles: member.roles,
    rank: async () => rankOf(member.roles, await getRoleKinds()),
    downgraded: async () => {
      const kinds = await getRoleKinds();
      return member.roles.some((id) => kinds.downgradeIds.has(id));
    },
  };
}

/** 他のメンバーの今のランク（闘技場の相手の装備・派閥に使う）。サーバーにいなければ null */
export function rankOfMember(
  pool: Pool,
  guildId: string
): (userId: string) => Promise<{ rank: RpgRank; roles: string[]; downgraded: boolean } | null> {
  return async (userId) => {
    try {
      const [m, kinds] = await Promise.all([fetchGuildMemberCached(guildId, userId), loadRoleKinds(pool, guildId)]);
      return {
        rank: rankOf(m.roles, kinds),
        roles: m.roles,
        downgraded: m.roles.some((id) => kinds.downgradeIds.has(id)),
      };
    } catch (e) {
      if (e instanceof DiscordApiError && (e.status === 404 || e.status === 403)) return null;
      throw e;
    }
  };
}
