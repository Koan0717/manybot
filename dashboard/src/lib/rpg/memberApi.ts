/**
 * メンバー用 RPG API の共通の下ごしらえ（ログイン確認・RPG が有効か・ランク）。
 */
import type { Pool } from 'pg';
import type { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { DiscordApiError, botRequest, type DiscordGuildMember } from '@/lib/discordApi';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadRoleKinds } from '@/lib/memberRoles';
import { rankOf, type RpgRank } from './items';
import { loadRpgJob, loadRpgSettings } from './server';
import type { RpgJob } from './jobs';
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
      /** その人の職業 */
      job: () => Promise<RpgJob>;
    }
  | { ok: false; response: NextResponse };

export async function rpgMember(request: Request, guildIdParam: string): Promise<RpgMemberContext> {
  const access = await requireGuildMember(request, guildIdParam);
  if (!access.ok) return { ok: false, response: access.response };
  const { guildId, session, member } = access;
  const pool = await getPool(guildId);
  const settings = await loadRpgSettings(pool, guildId);
  if (!settings.is_enabled) return { ok: false, response: jsonError('RPGは現在遊べません', 403) };
  return {
    ok: true,
    guildId,
    userId: session.discord_id,
    pool,
    settings,
    roles: member.roles,
    rank: async () => rankOf(member.roles, await loadRoleKinds(pool, guildId)),
    job: () => loadRpgJob(pool, guildId, session.discord_id, settings, member.roles),
  };
}

/** 他のメンバーの今のランク（闘技場の相手の装備に使う）。サーバーにいなければ null */
export function rankOfMember(pool: Pool, guildId: string): (userId: string) => Promise<{ rank: RpgRank; roles: string[] } | null> {
  return async (userId) => {
    try {
      const m = await botRequest<DiscordGuildMember>(`/guilds/${guildId}/members/${userId}`);
      return { rank: rankOf(m.roles, await loadRoleKinds(pool, guildId)), roles: m.roles };
    } catch (e) {
      if (e instanceof DiscordApiError && (e.status === 404 || e.status === 403)) return null;
      throw e;
    }
  };
}
