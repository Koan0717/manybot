/**
 * 運営ショップ（鯖内通貨で品物を買う）。運営がダッシュボードで品物・値段・在庫・買えるランクを決める。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { addItems, listItemDefs } from './inventory';
import { RPG_RANKS, RPG_RANK_LABELS, rankAtLeast, sanitizeItemDef, type RpgItemDef, type RpgRank } from './items';
import { ensureRpgSchema, seedItemDefs, type Queryable } from './server';
import { MAX_RPG_REWARD } from './shared';

export interface RpgShopListing {
  id: string;
  item: RpgItemDef;
  price: number;
  /** null = 無制限 */
  stock: number | null;
  min_rank: RpgRank;
  sort: number;
  is_active: boolean;
}

export interface RpgListingInput {
  item_id: string;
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
  return {
    item_id: r.item_id,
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
  return {
    id: String(row.id),
    item,
    price: Number(row.price),
    stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
    min_rank: (RPG_RANKS as readonly string[]).includes(row.min_rank) ? row.min_rank : 'none',
    sort: Number(row.sort ?? 0),
    is_active: row.is_active !== false,
  };
};

/** 出品の一覧（並び順）。品物が非表示のものは出さない。includeHidden で出品の非表示も含める */
export async function listShop(pool: Pool, guildId: string, opts: { includeHidden?: boolean } = {}): Promise<RpgShopListing[]> {
  await ensureRpgSchema(pool);
  await seedItemDefs(pool, guildId);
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
  const params = [guildId, l.item_id, l.price, l.stock, l.min_rank, l.sort, l.is_active];
  const newId = await withTransaction(pool, async (client) => {
    const r =
      id === null
        ? await client.query(
            'INSERT INTO rpg_shop (guild_id, item_id, price, stock, min_rank, sort, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
            params
          )
        : await client.query(
            'UPDATE rpg_shop SET item_id = $2, price = $3, stock = $4, min_rank = $5, sort = $6, is_active = $7 WHERE guild_id = $1 AND id = $8 RETURNING id',
            [...params, id]
          );
    const got = r.rows[0]?.id;
    if (got === undefined) return null;
    if (onWrite) await onWrite(client, String(got));
    return String(got);
  });
  if (newId === null) return null;
  return (await listShop(pool, guildId, { includeHidden: true })).find((x) => x.id === newId) ?? null;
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

export type BuyResult = { ok: true; balance: number; item: RpgItemDef } | { ok: false; error: string; status: number };

/** 1つ買う。残高・在庫・ランクを確かめ、通貨を減らして持ち物に足す（全部まとめて。どれかが失敗したら何も変わらない） */
export async function buyListing(pool: Pool, guildId: string, userId: string, listingId: string, rank: RpgRank): Promise<BuyResult> {
  if (!/^\d{1,19}$/.test(listingId)) return { ok: false, error: 'その商品はありません', status: 404 };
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
    if (!rankAtLeast(rank, l.min_rank)) return { ok: false, error: `${RPG_RANK_LABELS[l.min_rank]}以上で買えます`, status: 403 } as const;
    if (l.stock !== null && l.stock <= 0) return { ok: false, error: '売り切れです', status: 409 } as const;
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
      l.price,
      guildId,
      userId,
    ]);
    if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 } as const;
    if (l.stock !== null) await client.query('UPDATE rpg_shop SET stock = stock - 1 WHERE guild_id = $1 AND id = $2', [guildId, listingId]);
    await addItems(client, guildId, userId, [{ item_id: l.item.id, qty: 1 }], new Map([[l.item.id, l.item]]), `shop:${listingId}`);
    return { ok: true, balance: Number(up.rows[0].balance), item: l.item } as const;
  });
}
