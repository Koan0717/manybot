import type { Pool } from 'pg';
import { getPool } from '@/lib/db';
import type { DiscordGuildMember } from '@/lib/discordApi';
import { idsFrom } from '@/lib/webAccess';

async function readSetting(pool: Pool, guildId: string, sql: string, params: unknown[]): Promise<any | null> {
  try {
    const res = await pool.query(sql, params);
    return res.rows[0] ?? null;
  } catch (e: any) {
    if (e?.code === '42P01') return null;
    throw e;
  }
}

/**
 * Discordログインしたメンバーが、そのサーバーの運営か。
 * 管理ダッシュボード「基本・評価設定」の「運営管理者ロール」(ADMIN_ROLE_IDS) を1つでも持っていれば運営。
 * 未設定なら誰も当てはまらない。
 */
export async function isGuildAdmin(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const row = await readSetting(
    pool,
    guildId,
    "SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'ADMIN_ROLE_IDS'",
    [guildId]
  );
  return idsFrom(row?.setting_value ?? null).some((id) => member.roles.includes(id));
}

/**
 * 運営管理者ロール（ADMIN_ROLE_IDS）、ショップ統括ロール（shop_settings.manager_role_id）、
 * 賭博統括ロール（GAMBLE_MANAGER_ROLE_IDS）を持っているか。
 */
export async function getGuildManagerFlags(
  pool: Pool,
  guildId: string,
  member: DiscordGuildMember
): Promise<{ isAdmin: boolean; isShopManager: boolean; isGambleManager: boolean }> {
  const [adminRow, shopRow, gambleRow] = await Promise.all([
    readSetting(
      pool,
      guildId,
      "SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'ADMIN_ROLE_IDS'",
      [guildId]
    ),
    readSetting(pool, guildId, 'SELECT manager_role_id::text AS manager_role_id FROM shop_settings WHERE guild_id = $1', [guildId]),
    readSetting(
      pool,
      guildId,
      "SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'GAMBLE_MANAGER_ROLE_IDS'",
      [guildId]
    ),
  ]);
  const isAdmin = idsFrom(adminRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  const shopMgrId = shopRow?.manager_role_id ? String(shopRow.manager_role_id) : '';
  const isShopManager = shopMgrId !== '' && member.roles.includes(shopMgrId);
  const isGambleManager = idsFrom(gambleRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  return { isAdmin, isShopManager, isGambleManager };
}

export async function isGuildShopManager(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const { isAdmin, isShopManager } = await getGuildManagerFlags(pool, guildId, member);
  return isAdmin || isShopManager;
}

export async function isGuildGambleManager(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const { isGambleManager } = await getGuildManagerFlags(pool, guildId, member);
  return isGambleManager;
}
