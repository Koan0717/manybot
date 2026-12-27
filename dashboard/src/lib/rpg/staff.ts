/**
 * ショップ従業員・統括。メンバーページの「ショップ管理」タブから運営ショップと市場を見守る。
 * 従業員 = shop_settings.employee_role_id、統括 = shop_settings.manager_role_id、運営（ADMIN_ROLE_IDS）は統括と同じ。
 * 役割はサーバーで毎回ロールから確かめ、操作はすべて rpg_staff_log に残す。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { idsFrom } from '@/lib/webAccess';
import { addItems, itemDefMap, listItemDefs } from './inventory';
import { isStackableType, type RpgItemDef } from './items';
import { expireListings, listingCols, lockBalances, logMarket, retryable, returnListing, toListingRow } from './market';
import { ensureRpgSchema, lockEquip, readEquipIds, type Queryable } from './server';
import { deleteListing, listShop, saveListing, type RpgShopListing } from './shop';

export type StaffRole = 'manager' | 'employee' | 'viewer';
type Fail = { ok: false; error: string; status: number };
const ID_RE = /^\d{1,18}$/;
const USER_RE = /^\d{15,20}$/;

async function readOrNull(q: Queryable, sql: string, params: unknown[]): Promise<any | null> {
  try {
    return (await q.query(sql, params)).rows[0] ?? null;
  } catch (e: any) {
    if (e?.code === '42P01') return null;
    throw e;
  }
}

const isBoolTrue = (raw: unknown): boolean => {
  if (raw === true) return true;
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    return t === 'true' || t === '"true"' || t === '1';
  }
  return false;
};

/** その人の役割（統括・従業員・閲覧のみ・なし）。運営は統括と同じことができる */
export async function staffRole(pool: Queryable, guildId: string, roles: string[]): Promise<StaffRole | null> {
  const [shop, botRows] = await Promise.all([
    readOrNull(pool, 'SELECT employee_role_id::text AS employee_role_id, manager_role_id::text AS manager_role_id FROM shop_settings WHERE guild_id = $1', [
      guildId,
    ]),
    pool
      .query(
        "SELECT setting_key, setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key IN ('ADMIN_ROLE_IDS', 'SHOP_RPG_EMPLOYEE_VIEW', 'SHOP_RPG_EMPLOYEE_EDIT')",
        [guildId]
      )
      .then((r) => r.rows as { setting_key?: string; setting_value?: unknown }[])
      .catch((e: any) => {
        if (e?.code === '42P01') return [];
        throw e;
      }),
  ]);
  const settingsMap = new Map<string, unknown>();
  for (const row of botRows) {
    if (row.setting_key) settingsMap.set(row.setting_key, row.setting_value);
    else if (row.setting_value !== undefined) settingsMap.set('ADMIN_ROLE_IDS', row.setting_value);
  }
  const has = (id: unknown) => id !== null && id !== undefined && String(id) !== '' && roles.includes(String(id));
  if (idsFrom((settingsMap.get('ADMIN_ROLE_IDS') as any) ?? null).some((id) => roles.includes(id))) return 'manager';
  if (has(shop?.manager_role_id)) return 'manager';
  if (has(shop?.employee_role_id)) {
    if (isBoolTrue(settingsMap.get('SHOP_RPG_EMPLOYEE_EDIT'))) return 'employee';
    if (isBoolTrue(settingsMap.get('SHOP_RPG_EMPLOYEE_VIEW'))) return 'viewer';
  }
  return null;
}

export async function logStaff(q: Queryable, guildId: string, actorId: string, role: StaffRole, action: string, data: Record<string, unknown> = {}) {
  await q.query('INSERT INTO rpg_staff_log (guild_id, actor_id, role, action, data) VALUES ($1, $2, $3, $4, $5::jsonb)', [
    guildId,
    actorId,
    role,
    action,
    JSON.stringify(data),
  ]);
}

const reasonOf = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');

/** 出品中の品物を取り下げて持ち主に戻す（従業員） */
export async function removeListing(pool: Pool, guildId: string, actor: string, role: StaffRole, id: unknown, reason = ''): Promise<{ ok: true } | Fail> {
  if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, error: '出品が見つかりません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  return retryable(() =>
    withTransaction(pool, async (client): Promise<{ ok: true } | Fail> => {
      const r = await client.query(`SELECT ${listingCols} FROM rpg_market_listings WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [id, guildId]);
      if (!r.rows[0]) return { ok: false, error: '出品が見つかりません', status: 404 };
      const l = toListingRow(r.rows[0]);
      if (l.status !== 'active') return { ok: false, error: '出品中のものだけ取り下げられます', status: 409 };
      await returnListing(client, guildId, l, 'removed', actor, defs, { reason });
      await logStaff(client, guildId, actor, role, 'market_remove', { listing_id: l.id, seller: l.seller_id, item_id: l.item_id, qty: l.qty, reason });
      return { ok: true };
    })
  );
}

/**
 * 売れた取引を取り消す（統括）。買った人から品物を戻して代金を返し、売った人から受け取った代金を引いて品物を返す。
 * 買った人が品物を持っていない・装備中、売った人の残高が足りないときは何も動かさず理由を返す。
 */
export async function revertSale(pool: Pool, guildId: string, actor: string, id: unknown, reason = ''): Promise<{ ok: true } | Fail> {
  if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, error: '取引が見つかりません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  return retryable(() =>
    withTransaction(pool, async (client): Promise<{ ok: true } | Fail> => {
      const r = await client.query(`SELECT ${listingCols} FROM rpg_market_listings WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [id, guildId]);
      if (!r.rows[0]) return { ok: false, error: '取引が見つかりません', status: 404 };
      const l = toListingRow(r.rows[0]);
      if (l.status !== 'sold' || !l.buyer_id) return { ok: false, error: '売れた取引だけ取り消せます', status: 409 };
      const buyer = l.buyer_id;
      const def = defs.get(l.item_id);
      const material = def ? isStackableType(def.type) : false;

      // 1. 買った人がまだ品物を持っているか（確かめるだけ。ここでは何も動かさない）
      if (material) await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':' || $3))", [guildId, buyer, l.item_id]);
      const inv = await client.query(
        'SELECT id::text AS id, qty FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3 ORDER BY id DESC FOR UPDATE',
        [guildId, buyer, l.item_id]
      );
      if (!material) await lockEquip(client, guildId, buyer);
      const eq = material ? null : await readEquipIds(client, guildId, buyer);
      const rows = inv.rows
        .map((x: any) => ({ id: String(x.id), qty: Number(x.qty) }))
        .filter((x: { id: string }) => !eq || ![eq.weapon, eq.armor, eq.accessory, eq.title].includes(x.id));
      const take: { id: string; qty: number; all: boolean }[] = [];
      let need = l.qty;
      for (const row of rows) {
        if (need <= 0) break;
        const n = material ? Math.min(row.qty, need) : 1;
        take.push({ id: row.id, qty: n, all: n >= row.qty });
        need -= n;
      }
      if (need > 0)
        return {
          ok: false,
          error: material
            ? `買った人がもう ${def?.name ?? l.item_id} を ${l.qty} 個持っていません`
            : `買った人がもう ${def?.name ?? l.item_id} を持っていない（または装備中）ため戻せません`,
          status: 409,
        };

      await lockBalances(client, guildId, [buyer, l.seller_id]);
      // 2. 売った人から受け取った代金を引く（足りなければここで止める。まだ何も動いていない）
      const paid = l.price - Math.floor((l.price * l.fee_pct) / 100);
      if (paid > 0) {
        const down = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
          paid,
          guildId,
          l.seller_id,
        ]);
        if (!down.rowCount) return { ok: false, error: `売った人の残高が足りません（${paid.toLocaleString('ja-JP')} 必要）`, status: 409 };
      }

      // 3. ここからは全部動かす
      for (const t of take) {
        if (t.all) await client.query('DELETE FROM rpg_inventory WHERE id = $1', [t.id]);
        else await client.query('UPDATE rpg_inventory SET qty = qty - $1 WHERE id = $2', [t.qty, t.id]);
      }
      await client.query('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance', [l.price, guildId, buyer]);
      await addItems(client, guildId, l.seller_id, [{ item_id: l.item_id, qty: l.qty }], defs, `market_revert:${l.id}`);
      await client.query(`UPDATE rpg_market_listings SET status = 'reverted', closed_at = NOW() WHERE id = $1 AND status = 'sold' RETURNING id`, [l.id]);
      const data = { listing_id: l.id, seller: l.seller_id, buyer, item_id: l.item_id, qty: l.qty, price: l.price, paid, reason };
      await logMarket(client, guildId, l.id, 'revert', actor, data);
      await logStaff(client, guildId, actor, 'manager', 'market_revert', data);
      return { ok: true };
    })
  );
}

const MANAGER_ONLY = new Set(['market_revert', 'ban', 'unban']);

export type StaffActionResult = { ok: true; listing?: RpgShopListing } | Fail;

/** ショップ管理の操作。役割を確かめてから動かし、記録を残す */
export async function staffAction(pool: Pool, guildId: string, actor: string, role: StaffRole | null, raw: unknown): Promise<StaffActionResult> {
  if (!role) return { ok: false, error: 'ショップの統括・許可された従業員だけが使えます', status: 403 };
  if (role === 'viewer') return { ok: false, error: '閲覧のみのため操作できません', status: 403 };
  const b = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const action = typeof b.action === 'string' ? b.action : '';
  if (MANAGER_ONLY.has(action) && role !== 'manager') return { ok: false, error: '統括だけができる操作です', status: 403 };
  await ensureRpgSchema(pool);
  const reason = reasonOf(b.reason);
  switch (action) {
    case 'shop_save': {
      const id = b.id === null || b.id === undefined ? null : String(b.id);
      // 変更と記録は同じトランザクションで（記録だけ失敗したら変更も取り消す）
      const listing = await saveListing(pool, guildId, id, b.listing, (client, savedId) =>
        logStaff(client, guildId, actor, role, 'shop_save', { id: savedId, listing: b.listing, new: id === null })
      );
      if (!listing) return { ok: false, error: '内容が不正です', status: 400 };
      return { ok: true, listing };
    }
    case 'shop_delete': {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id)) return { ok: false, error: '出品が見つかりません', status: 404 };
      const id = b.id;
      const gone = await deleteListing(pool, guildId, id, (client) => logStaff(client, guildId, actor, role, 'shop_delete', { id }));
      if (!gone) return { ok: false, error: '出品が見つかりません', status: 404 };
      return { ok: true };
    }
    case 'market_remove':
      return removeListing(pool, guildId, actor, role, b.id, reason);
    case 'market_revert':
      return revertSale(pool, guildId, actor, b.id, reason);
    case 'ban':
    case 'unban': {
      const user = typeof b.user_id === 'string' ? b.user_id.trim() : '';
      if (!USER_RE.test(user)) return { ok: false, error: 'ユーザー ID が不正です', status: 400 };
      return withTransaction(pool, async (client): Promise<StaffActionResult> => {
        if (action === 'ban')
          await client.query(
            `INSERT INTO rpg_market_bans (guild_id, user_id, by_id, reason) VALUES ($1, $2, $3, $4)
             ON CONFLICT (guild_id, user_id) DO UPDATE SET by_id = $3, reason = $4, created_at = NOW()`,
            [guildId, user, actor, reason]
          );
        else {
          const r = await client.query('DELETE FROM rpg_market_bans WHERE guild_id = $1 AND user_id = $2', [guildId, user]);
          if (!r.rowCount) return { ok: false, error: 'その人は利用を止められていません', status: 404 };
        }
        await logStaff(client, guildId, actor, role, action, { user_id: user, reason });
        return { ok: true };
      });
    }
    default:
      return { ok: false, error: '知らない操作です', status: 400 };
  }
}

export interface StaffListingView {
  id: string;
  status: string;
  seller_id: string;
  seller_name: string;
  buyer_id: string | null;
  buyer_name: string | null;
  item_id: string;
  item_name: string;
  qty: number;
  price: number;
  created_at: string;
  closed_at: string | null;
}

export interface LogEntry {
  id: string;
  action: string;
  actor_id: string | null;
  actor_name: string | null;
  role?: string;
  listing_id?: string | null;
  data: Record<string, unknown>;
  created_at: string;
}

export interface BanEntry {
  user_id: string;
  name: string;
  by_id: string | null;
  reason: string;
  created_at: string;
}

const nameCol = (alias: string) => `COALESCE(NULLIF(${alias}.data->>'name', ''), NULLIF(${alias}.display_name, ''))`;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** 最近の出品（どの状態も） */
export async function recentListings(q: Queryable, guildId: string, defs: Map<string, RpgItemDef>, limit = 100): Promise<StaffListingView[]> {
  const r = await q.query(
    `SELECT l.id::text AS id, l.status, l.seller_id::text AS seller_id, l.buyer_id::text AS buyer_id, l.item_id, l.qty, l.price, l.created_at, l.closed_at,
            ${nameCol('ss')} AS seller_name, ${nameCol('bs')} AS buyer_name
       FROM rpg_market_listings l
       LEFT JOIN rpg_saves ss ON ss.guild_id = l.guild_id AND ss.user_id = l.seller_id
       LEFT JOIN rpg_saves bs ON bs.guild_id = l.guild_id AND bs.user_id = l.buyer_id
      WHERE l.guild_id = $1 ORDER BY l.id DESC LIMIT $2`,
    [guildId, limit]
  );
  return r.rows.map((row: any) => ({
    id: String(row.id),
    status: String(row.status),
    seller_id: String(row.seller_id),
    seller_name: row.seller_name ? String(row.seller_name).slice(0, 20) : String(row.seller_id),
    buyer_id: row.buyer_id ? String(row.buyer_id) : null,
    buyer_name: row.buyer_id ? (row.buyer_name ? String(row.buyer_name).slice(0, 20) : String(row.buyer_id)) : null,
    item_id: String(row.item_id),
    item_name: defs.get(String(row.item_id))?.name ?? String(row.item_id),
    qty: Number(row.qty),
    price: Number(row.price),
    created_at: iso(row.created_at)!,
    closed_at: iso(row.closed_at),
  }));
}

export async function listMarketLog(q: Queryable, guildId: string, limit = 100): Promise<LogEntry[]> {
  const r = await q.query(
    `SELECT g.id::text AS id, g.listing_id::text AS listing_id, g.action, g.actor_id::text AS actor_id, g.data, g.created_at, ${nameCol('s')} AS actor_name
       FROM rpg_market_log g LEFT JOIN rpg_saves s ON s.guild_id = g.guild_id AND s.user_id = g.actor_id
      WHERE g.guild_id = $1 ORDER BY g.id DESC LIMIT $2`,
    [guildId, limit]
  );
  return r.rows.map((row: any) => ({
    id: String(row.id),
    listing_id: row.listing_id ? String(row.listing_id) : null,
    action: String(row.action),
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_name: row.actor_name ? String(row.actor_name) : null,
    data: row.data && typeof row.data === 'object' ? row.data : {},
    created_at: iso(row.created_at)!,
  }));
}

export async function listStaffLog(q: Queryable, guildId: string, limit = 100): Promise<LogEntry[]> {
  const r = await q.query(
    `SELECT g.id::text AS id, g.action, g.role, g.actor_id::text AS actor_id, g.data, g.created_at, ${nameCol('s')} AS actor_name
       FROM rpg_staff_log g LEFT JOIN rpg_saves s ON s.guild_id = g.guild_id AND s.user_id = g.actor_id
      WHERE g.guild_id = $1 ORDER BY g.id DESC LIMIT $2`,
    [guildId, limit]
  );
  return r.rows.map((row: any) => ({
    id: String(row.id),
    action: String(row.action),
    role: String(row.role),
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_name: row.actor_name ? String(row.actor_name) : null,
    data: row.data && typeof row.data === 'object' ? row.data : {},
    created_at: iso(row.created_at)!,
  }));
}

export async function listBans(q: Queryable, guildId: string): Promise<BanEntry[]> {
  const r = await q.query(
    `SELECT b.user_id::text AS user_id, b.by_id::text AS by_id, b.reason, b.created_at, ${nameCol('s')} AS name
       FROM rpg_market_bans b LEFT JOIN rpg_saves s ON s.guild_id = b.guild_id AND s.user_id = b.user_id
      WHERE b.guild_id = $1 ORDER BY b.created_at DESC LIMIT 300`,
    [guildId]
  );
  return r.rows.map((row: any) => ({
    user_id: String(row.user_id),
    name: row.name ? String(row.name) : String(row.user_id),
    by_id: row.by_id ? String(row.by_id) : null,
    reason: String(row.reason ?? ''),
    created_at: iso(row.created_at)!,
  }));
}

export interface StaffView {
  role: StaffRole;
  shop: RpgShopListing[];
  items: RpgItemDef[];
  listings: StaffListingView[];
  market_log: LogEntry[];
  bans: BanEntry[];
}

/** ショップ管理タブに出すもの */
export async function loadStaffView(pool: Pool, guildId: string, role: StaffRole): Promise<StaffView> {
  await ensureRpgSchema(pool);
  await expireListings(pool, guildId);
  const defs = await itemDefMap(pool, guildId);
  const [shop, items, listings, market_log, bans] = await Promise.all([
    listShop(pool, guildId, { includeHidden: true }),
    listItemDefs(pool, guildId),
    recentListings(pool, guildId, defs),
    listMarketLog(pool, guildId),
    listBans(pool, guildId),
  ]);
  return { role, shop, items, listings, market_log, bans };
}
