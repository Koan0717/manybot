import type { Pool } from 'pg';
import { getPool } from '@/lib/db';
import { fetchGuildRolesCached, fetchGuildSummaryCached, type DiscordGuildMember } from '@/lib/discordApi';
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
): Promise<{ isAdmin: boolean; isShopManager: boolean; isGambleManager: boolean; isEventManager: boolean; isEventEmployee: boolean }> {
  const [adminRow, shopRow, gambleRow, eventMgrRow, eventEmpRow] = await Promise.all([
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
    readSetting(
      pool,
      guildId,
      "SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'EVENT_MANAGER_ROLE_IDS'",
      [guildId]
    ),
    readSetting(
      pool,
      guildId,
      "SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'EVENT_EMPLOYEE_ROLE_IDS'",
      [guildId]
    ),
  ]);
  const isAdmin = idsFrom(adminRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  const shopMgrId = shopRow?.manager_role_id ? String(shopRow.manager_role_id) : '';
  const isShopManager = shopMgrId !== '' && member.roles.includes(shopMgrId);
  const isGambleManager = idsFrom(gambleRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  const isEventManager = idsFrom(eventMgrRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  const isEventEmployee = idsFrom(eventEmpRow?.setting_value ?? null).some((id) => member.roles.includes(id));
  return { isAdmin, isShopManager, isGambleManager, isEventManager, isEventEmployee };
}


const ADMINISTRATOR_BIT = BigInt(1) << BigInt(3);

/** Discordのサーバーオーナー、または管理者権限(ADMINISTRATOR)ロールを持っているか */
export async function isDiscordGuildAdmin(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  try {
    const [guild, roles] = await Promise.all([
      fetchGuildSummaryCached(guildId),
      fetchGuildRolesCached(guildId),
    ]);
    if (guild.owner_id && String(guild.owner_id) === String(member.user.id)) return true;
    const held = new Set(member.roles);
    return roles.some((r) => held.has(r.id) && r.permissions && (BigInt(r.permissions) & ADMINISTRATOR_BIT) === ADMINISTRATOR_BIT);
  } catch (e) {
    console.error('isDiscordGuildAdmin failed:', e);
    return false;
  }
}

export async function isGuildEventManager(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const [{ isAdmin, isEventManager }, isDiscordAdmin] = await Promise.all([
    getGuildManagerFlags(pool, guildId, member),
    isDiscordGuildAdmin(guildId, member),
  ]);
  return isAdmin || isDiscordAdmin || isEventManager;
}

export async function isGuildEventStaff(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const [{ isAdmin, isEventManager, isEventEmployee }, isDiscordAdmin] = await Promise.all([
    getGuildManagerFlags(pool, guildId, member),
    isDiscordGuildAdmin(guildId, member),
  ]);
  return isAdmin || isDiscordAdmin || isEventManager || isEventEmployee;
}

export async function isGuildShopManager(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const [{ isAdmin, isShopManager }, isDiscordAdmin] = await Promise.all([
    getGuildManagerFlags(pool, guildId, member),
    isDiscordGuildAdmin(guildId, member),
  ]);
  return isAdmin || isDiscordAdmin || isShopManager;
}

export async function isGuildGambleManager(guildId: string, member: DiscordGuildMember): Promise<boolean> {
  const pool = await getPool(guildId);
  const { isGambleManager } = await getGuildManagerFlags(pool, guildId, member);
  return isGambleManager;
}
