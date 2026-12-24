/**
 * 運営ショップ（鯖内通貨で品物を買う）。3系統9店舗＋派閥割引・派閥限定・初回プリセット自動投入。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { isRpgFaction, type RpgFaction, type RpgFactionState } from './factions';
import { addItems, listItemDefs } from './inventory';
import { RPG_RANKS, RPG_RANK_LABELS, rankAtLeast, sanitizeItemDef, type RpgItemDef, type RpgRank } from './items';
import { ensureRpgSchema, seedItemDefs, type Queryable } from './server';
import { MAX_RPG_REWARD } from './shared';
import {
  BASE_SHOP_LISTINGS,
  defaultShopIdForItemType,
  effectiveShopPrice,
  isPurchaseShopId,
  type PurchaseShopId,
  type RpgShopId,
} from './shops';

export const CURRENT_SHOP_SEED_VERSION = 1;

export interface RpgShopListing {
  id: string;
  shop_id: PurchaseShopId;
  faction_only: RpgFaction | null;
  item: RpgItemDef;
  price: number;
  /** 派閥割引適用後の価格（メンバー API で付与） */
  discounted_price?: number;
  /** 割引率（0 または 15） */
  discount_pct?: number;
  /** null = 無制限 */
  stock: number | null;
  min_rank: RpgRank;
  sort: number;
  is_active: boolean;
}

export interface RpgListingInput {
  item_id: string;
  shop_id: PurchaseShopId;
  faction_only: RpgFaction | null;
  price: number;
  stock: number | null;
  min_rank: RpgRank;
  sort: number;
  is_active: boolean;
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** 出品の内容を検査する。知らない品物・おかしな値段や在庫は null */
export function sanitizeListing(raw: unknown, knownIds: Set<string>): RpgListingInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (typeof r.item_id !== 'string' || !knownIds.has(r.item_id)) return null;
  if (!isInt(r.price, 0, MAX_RPG_REWARD)) return null;
  const stock = r.stock === null || r.stock === undefined || r.stock === '' ? null : r.stock;
  if (stock !== null && !isInt(stock, 0, 99_999)) return null;
  const sort = r.sort === undefined ? 0 : r.sort;
  if (!isInt(sort, -999, 999)) return null;
  const shop_id: PurchaseShopId =
    r.shop_id === undefined || r.shop_id === null || r.shop_id === ''
      ? 'arms_forge'
      : isPurchaseShopId(r.shop_id)
        ? r.shop_id
        : (null as any);
  if (!shop_id) return null;
  let faction_only: RpgFaction | null = null;
  if (r.faction_only !== undefined && r.faction_only !== null && r.faction_only !== '') {
    if (!isRpgFaction(r.faction_only)) return null;
    faction_only = r.faction_only;
  }
  return {
    item_id: r.item_id,
    shop_id,
    faction_only,
    price: r.price,
    stock,
    min_rank: (RPG_RANKS as readonly string[]).includes(r.min_rank) ? r.min_rank : 'none',
    sort,
    is_active: typeof r.is_active === 'boolean' ? r.is_active : true,
  };
}

const toListing = (row: any): RpgShopListing | null => {
  const item = sanitizeItemDef(row.data);
  if (!item) return null;
  const shop_id: PurchaseShopId = isPurchaseShopId(row.shop_id) ? row.shop_id : defaultShopIdForItemType(item.type);
  const faction_only: RpgFaction | null = isRpgFaction(row.faction_only) ? row.faction_only : null;
  return {
    id: String(row.id),
    shop_id,
    faction_only,
    item,
    price: Number(row.price),
    stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
    min_rank: (RPG_RANKS as readonly string[]).includes(row.min_rank) ? row.min_rank : 'none',
    sort: Number(row.sort ?? 0),
    is_active: row.is_active !== false,
  };
};

const shopSeeded = new WeakMap<object, Set<string>>();
const shopSeeding = new WeakMap<object, Map<string, Promise<void>>>();

/**
 * 初期プリセット出品をギルドごとに1回だけ投入する（rpg_shop_seeds で管理）。
 * 運営・従業員が削除・編集した出品は再シードで復活・上書きされない。
 */
export async function seedShopListings(pool: Pool, guildId: string): Promise<void> {
  const done = shopSeeded.get(pool) ?? new Set<string>();
  if (done.has(guildId)) return;
  const inflightMap = shopSeeding.get(pool) ?? new Map<string, Promise<void>>();
  shopSeeding.set(pool, inflightMap);
  const existing = inflightMap.get(guildId);
  if (existing) return existing;

  const p = (async () => {
    await withTransaction(pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`shop_seed:${guildId}`]);
      const verRes = await client.query('SELECT seeded_version FROM rpg_shop_seeds WHERE guild_id = $1', [guildId]);
      const currentVer = Number(verRes.rows[0]?.seeded_version ?? 0);
      if (currentVer >= CURRENT_SHOP_SEED_VERSION) return;

      // 1. 既存の手動出品（preset_key IS NULL）の shop_id を品物の種類に応じて自動振り分け
      const manual = await client.query(
        `SELECT s.id::text AS id, s.item_id, d.data FROM rpg_shop s
           JOIN rpg_item_defs d ON d.guild_id = s.guild_id AND d.id = s.item_id
          WHERE s.guild_id = $1 AND s.preset_key IS NULL`,
        [guildId]
      );
      const existingItemIds = new Set<string>();
      for (const row of manual.rows) {
        existingItemIds.add(String(row.item_id));
        const def = sanitizeItemDef(row.data);
        if (def) {
          const targetShop = defaultShopIdForItemType(def.type);
          await client.query('UPDATE rpg_shop SET shop_id = $1 WHERE guild_id = $2 AND id = $3', [targetShop, guildId, String(row.id)]);
        }
      }

      // 2. 既に rpg_shop にある item_id（プリセット含む）をすべて収集して重複をスキップ
      const allExisting = await client.query('SELECT item_id FROM rpg_shop WHERE guild_id = $1', [guildId]);
      for (const row of allExisting.rows) existingItemIds.add(String(row.item_id));

      for (const preset of BASE_SHOP_LISTINGS) {
        if (existingItemIds.has(preset.item_id)) continue;
        await client.query(
          `INSERT INTO rpg_shop (guild_id, item_id, shop_id, faction_only, preset_key, price, stock, min_rank, sort, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, TRUE)
           ON CONFLICT (guild_id, preset_key) WHERE preset_key IS NOT NULL DO NOTHING`,
          [guildId, preset.item_id, preset.shop_id, preset.faction_only, preset.preset_key, preset.price, preset.min_rank, preset.sort]
        );
      }

      // 3. シード済みバージョンを記録
      await client.query(
        `INSERT INTO rpg_shop_seeds (guild_id, seeded_version, seeded_at) VALUES ($1, $2, NOW())
         ON CONFLICT (guild_id) DO UPDATE SET seeded_version = $2, seeded_at = NOW()`,
        [guildId, CURRENT_SHOP_SEED_VERSION]
      );
    });
    const cur = shopSeeded.get(pool) ?? new Set<string>();
    cur.add(guildId);
    shopSeeded.set(pool, cur);
  })().finally(() => {
    inflightMap.delete(guildId);
  });
  inflightMap.set(guildId, p);
  return p;
}

/** 出品の一覧（並び順）。品物が非表示のものは出さない。includeHidden で出品の非表示も含める */
export async function listShop(pool: Pool, guildId: string, opts: { includeHidden?: boolean; skipSeed?: boolean } = {}): Promise<RpgShopListing[]> {
  await ensureRpgSchema(pool);
  await seedItemDefs(pool, guildId);
  if (!opts.skipSeed) await seedShopListings(pool, guildId);
  const r = await pool.query(
    `SELECT s.*, d.data FROM rpg_shop s
       JOIN rpg_item_defs d ON d.guild_id = s.guild_id AND d.id = s.item_id
      WHERE s.guild_id = $1 ORDER BY s.sort, s.id`,
    [guildId]
  );
  return r.rows.map(toListing).filter((l): l is RpgShopListing => !!l && (opts.includeHidden ? true : l.is_active && l.item.is_active));
}

/**
 * 運営ショップの出品を足す・直す。onWrite を渡すと、書き込みと同じトランザクションの中で呼ぶ（従業員の記録など）。
 */
export async function saveListing(
  pool: Pool,
  guildId: string,
  id: string | null,
  raw: unknown,
  onWrite?: (client: Queryable, id: string) => Promise<void>
): Promise<RpgShopListing | null> {
  const known = new Set((await listItemDefs(pool, guildId, { includeHidden: true })).map((d) => d.id));
  const l = sanitizeListing(raw, known);
  if (!l) return null;
  if (id !== null && !/^\d{1,19}$/.test(id)) return null;
  const params = [guildId, l.item_id, l.shop_id, l.faction_only, l.price, l.stock, l.min_rank, l.sort, l.is_active];
  const newId = await withTransaction(pool, async (client) => {
    const r =
      id === null
        ? await client.query(
            'INSERT INTO rpg_shop (guild_id, item_id, shop_id, faction_only, price, stock, min_rank, sort, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
            params
          )
        : await client.query(
            'UPDATE rpg_shop SET item_id = $2, shop_id = $3, faction_only = $4, price = $5, stock = $6, min_rank = $7, sort = $8, is_active = $9 WHERE guild_id = $1 AND id = $10 RETURNING id',
            [...params, id]
          );
    const got = r.rows[0]?.id;
    if (got === undefined) return null;
    if (onWrite) await onWrite(client, String(got));
    return String(got);
  });
  if (newId === null) return null;
  return (await listShop(pool, guildId, { includeHidden: true, skipSeed: true })).find((x) => x.id === newId) ?? null;
}

/** 運営ショップの出品をやめる。消えたら true。onWrite は消したのと同じトランザクションの中で呼ぶ */
export async function deleteListing(pool: Pool, guildId: string, id: string, onWrite?: (client: Queryable) => Promise<void>): Promise<boolean> {
  if (!/^\d{1,19}$/.test(id)) return false;
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client) => {
    const r = await client.query('DELETE FROM rpg_shop WHERE guild_id = $1 AND id = $2', [guildId, id]);
    if (!r.rowCount) return false;
    if (onWrite) await onWrite(client);
    return true;
  });
}

export type BuyResult = { ok: true; balance: number; item: RpgItemDef; paid: number; qty: number } | { ok: false; error: string; status: number };

/** 指定個数買う（既定 1、1..99）。残高・在庫・ランク・派閥限定・派閥割引をサーバー側で検証し、1トランザクションで購入する */
export async function buyListing(
  pool: Pool,
  guildId: string,
  userId: string,
  listingId: string,
  rank: RpgRank,
  faction: RpgFactionState = 'none',
  rawQty = 1
): Promise<BuyResult> {
  if (!/^\d{1,19}$/.test(listingId)) return { ok: false, error: 'その商品はありません', status: 404 };
  if (!isInt(rawQty, 1, 99)) return { ok: false, error: '個数は 1〜99 の整数にしてください', status: 400 };
  const qty = rawQty;
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client) => {
    const r = await client.query(
      `SELECT s.*, d.data FROM rpg_shop s
         JOIN rpg_item_defs d ON d.guild_id = s.guild_id AND d.id = s.item_id
        WHERE s.guild_id = $1 AND s.id = $2 FOR UPDATE OF s`,
      [guildId, listingId]
    );
    const l = r.rows[0] ? toListing(r.rows[0]) : null;
    if (!l || !l.is_active || !l.item.is_active) return { ok: false, error: 'その商品はありません', status: 404 } as const;
    if (l.faction_only && faction !== l.faction_only) {
      return { ok: false, error: 'この商品は指定派閥限定です', status: 403 } as const;
    }
    if (!rankAtLeast(rank, l.min_rank)) return { ok: false, error: `${RPG_RANK_LABELS[l.min_rank]}以上で買えます`, status: 403 } as const;
    if (l.stock !== null && l.stock <= 0) return { ok: false, error: '売り切れです', status: 409 } as const;
    if (l.stock !== null && l.stock < qty) return { ok: false, error: `在庫が足りません（残り ${l.stock} 個）`, status: 409 } as const;
    const { discounted_price: unitPay } = effectiveShopPrice(l, faction);
    const pay = unitPay * qty;
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
      pay,
      guildId,
      userId,
    ]);
    if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 } as const;
    if (l.stock !== null) await client.query('UPDATE rpg_shop SET stock = stock - $3 WHERE guild_id = $1 AND id = $2', [guildId, listingId, qty]);
    await addItems(client, guildId, userId, [{ item_id: l.item.id, qty }], new Map([[l.item.id, l.item]]), `shop:${listingId}`);
    return { ok: true, balance: Number(up.rows[0].balance), item: l.item, paid: pay, qty } as const;
  });
}

/** 一覧に派閥割引価格を付与するヘルパー */
export function attachDiscounts(listings: RpgShopListing[], faction: RpgFactionState): RpgShopListing[] {
  return listings.map((l) => {
    const { discounted_price, discount_pct } = effectiveShopPrice(l, faction);
    return { ...l, discounted_price, discount_pct };
  });
}

export type { RpgShopId };
