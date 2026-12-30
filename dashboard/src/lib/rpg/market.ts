/**
 * 市場（メンバー同士の売り買い）。出品した品物は持ち物から取り出して「預かり」にし、
 * 買われたら1つのトランザクションで「買う人の残高を減らす → 売る人に代金（手数料を引く）を足す → 品物を移す」。
 * どれかが失敗したら全部取り消す。出品・購入・取り下げ・期限切れはすべて rpg_market_log に残す。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { MAX_MATERIAL, addItems, itemDefMap } from './inventory';
import { isStackableType, sanitizeItemDef, type RpgItemDef } from './items';
import { ensureRpgSchema, lockEquip, missingItemDef, readEquipIds, type Queryable } from './server';
import { MAX_RPG_REWARD, type RpgSettings } from './shared';

type Fail = { ok: false; error: string; status: number };

/** 1人が同時に出せる数 */
export const MAX_ACTIVE_LISTINGS = 20;
const ID_RE = /^\d{1,18}$/;

export type MarketAction = 'list' | 'buy' | 'cancel' | 'expire' | 'remove' | 'revert';

export async function logMarket(
  q: Queryable,
  guildId: string,
  listingId: string,
  action: MarketAction,
  actorId: string | null,
  data: Record<string, unknown> = {}
) {
  await q.query('INSERT INTO rpg_market_log (guild_id, listing_id, action, actor_id, data) VALUES ($1, $2, $3, $4, $5::jsonb)', [
    guildId,
    listingId,
    action,
    actorId,
    JSON.stringify(data),
  ]);
}

/** 市場の利用停止中か */
export async function isMarketBanned(q: Queryable, guildId: string, userId: string): Promise<boolean> {
  const r = await q.query('SELECT 1 AS ok FROM rpg_market_bans WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return !!r.rows[0];
}

export interface ListingRow {
  id: string;
  seller_id: string;
  item_id: string;
  qty: number;
  price: number;
  fee_pct: number;
  status: string;
  buyer_id?: string | null;
  expired?: boolean;
}

export const listingCols = `id::text AS id, seller_id::text AS seller_id, buyer_id::text AS buyer_id, item_id, qty, price, fee_pct, status, (expires_at < NOW()) AS expired`;

export const toListingRow = (r: any): ListingRow => ({
  id: String(r.id),
  seller_id: String(r.seller_id),
  buyer_id: r.buyer_id === null || r.buyer_id === undefined ? null : String(r.buyer_id),
  item_id: String(r.item_id),
  qty: Number(r.qty),
  price: Number(r.price),
  fee_pct: Number(r.fee_pct),
  status: String(r.status),
  expired: r.expired === true,
});

/**
 * 出品中の品物を持ち主に戻して閉じる（取り下げ・期限切れ・従業員の取り下げ）。
 * まだ出品中のときだけ戻す（二重に戻らない）。トランザクションの中で呼ぶ。
 */
export async function returnListing(
  client: Queryable,
  guildId: string,
  row: ListingRow,
  status: 'cancelled' | 'expired' | 'removed',
  actorId: string | null,
  defs: Map<string, RpgItemDef>,
  note: Record<string, unknown> = {}
): Promise<boolean> {
  const up = await client.query(`UPDATE rpg_market_listings SET status = $2, closed_at = NOW() WHERE id = $1 AND status = 'active' RETURNING id`, [
    row.id,
    status,
  ]);
  if (!up.rowCount) return false;
  await addItems(client, guildId, row.seller_id, [{ item_id: row.item_id, qty: row.qty }], defs, 'market_return', { uncapped: true });
  await logMarket(client, guildId, row.id, status === 'cancelled' ? 'cancel' : status === 'expired' ? 'expire' : 'remove', actorId, {
    seller: row.seller_id,
    item_id: row.item_id,
    qty: row.qty,
    ...note,
  });
  return true;
}

/** 期限の過ぎた出品を持ち主に戻す（ほかの処理が持っている行は飛ばす） */
export async function expireListings(pool: Pool, guildId: string): Promise<void> {
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  // 50 件ずつ、残りが無くなるまで（1回で多くても 1000 件）
  for (let round = 0; round < 20; round++) {
    const n = await withTransaction(pool, async (client) => {
      const r = await client.query(
        `SELECT ${listingCols} FROM rpg_market_listings
          WHERE guild_id = $1 AND status = 'active' AND expires_at < NOW()
          ORDER BY id LIMIT ${EXPIRE_BATCH} FOR UPDATE SKIP LOCKED`,
        [guildId]
      );
      for (const row of r.rows) await returnListing(client, guildId, toListingRow(row), 'expired', null, defs);
      return r.rows.length;
    });
    if (n < EXPIRE_BATCH) break;
  }
}

const EXPIRE_BATCH = 50;

/**
 * 2人の残高の行を user_id の順にロックする。互いの出品を同時に買っても、ロックの順番が逆にならない（デッドロックしない）。
 * 行が無い人の分は先に作る。トランザクションの中で呼ぶ。
 */
export async function lockBalances(client: Queryable, guildId: string, userIds: string[]): Promise<void> {
  const ids = Array.from(new Set(userIds)).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  for (const id of ids) await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, id]);
  await client.query('SELECT user_id FROM users WHERE guild_id = $1 AND user_id = ANY($2::bigint[]) ORDER BY user_id FOR UPDATE', [guildId, ids]);
}

/** デッドロック・直列化の失敗で止められたら「もう一度」を返す（中身は全部取り消されている） */
export async function retryable<T>(fn: () => Promise<T | Fail>): Promise<T | Fail> {
  try {
    return await fn();
  } catch (e: any) {
    if (e?.code === '40P01' || e?.code === '40001') return { ok: false, error: 'ほかの取引と重なりました。もう一度お試しください', status: 409 };
    throw e;
  }
}

export interface MarketListingView {
  id: string;
  seller_id: string;
  seller_name: string;
  item: RpgItemDef;
  qty: number;
  price: number;
  expires_at: string;
}

const viewOf = (row: any, defs: Map<string, RpgItemDef>): MarketListingView => {
  const save = row.save && typeof row.save === 'object' ? row.save : null;
  const name = (typeof save?.name === 'string' && save.name.trim().slice(0, 20)) || String(row.display_name || '').slice(0, 20) || 'だれか';
  return {
    id: String(row.id),
    seller_id: String(row.seller_id),
    seller_name: name,
    item: defs.get(String(row.item_id)) ?? missingItemDef(String(row.item_id)),
    qty: Number(row.qty),
    price: Number(row.price),
    expires_at: new Date(row.expires_at).toISOString(),
  };
};

export interface MarketOverview {
  listings: MarketListingView[];
  mine: MarketListingView[];
  banned: boolean;
  /** 自分が出すときの手数料（%） */
  fee_pct: number;
  days: number;
}

/** 市場の一覧（期限切れを先に片づける） */
export async function listMarket(pool: Pool, guildId: string, me: string, settings: RpgSettings): Promise<MarketOverview> {
  await expireListings(pool, guildId);
  const defs = await itemDefMap(pool, guildId);
  const [r, banned] = await Promise.all([
    pool.query(
      `SELECT l.id::text AS id, l.seller_id::text AS seller_id, l.item_id, l.qty, l.price, l.expires_at, s.display_name, s.data AS save
         FROM rpg_market_listings l
         LEFT JOIN rpg_saves s ON s.guild_id = l.guild_id AND s.user_id = l.seller_id
        WHERE l.guild_id = $1 AND l.status = 'active' AND l.expires_at > NOW()
          AND (l.seller_id = $2 OR NOT EXISTS (SELECT 1 FROM rpg_market_bans b WHERE b.guild_id = l.guild_id AND b.user_id = l.seller_id))
        ORDER BY l.id DESC LIMIT 300`,
      [guildId, me]
    ),
    isMarketBanned(pool, guildId, me),
  ]);
  const all = r.rows.map((row: any) => viewOf(row, defs));
  return {
    listings: all.filter((l) => l.seller_id !== me),
    mine: all.filter((l) => l.seller_id === me),
    banned,
    fee_pct: settings.market_fee_pct,
    days: settings.market_days,
  };
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export type CreateResult = { ok: true; id: string } | Fail;

/** 出品する。持ち物から取り出して預かる（称号・装備中は不可） */
export async function createListing(pool: Pool, guildId: string, me: string, raw: unknown, settings: RpgSettings): Promise<CreateResult> {
  const b = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const invId = b.inv_id;
  if (typeof invId !== 'string' || !ID_RE.test(invId)) return { ok: false, error: '持っていない品物です', status: 404 };
  if (!isInt(b.qty, 1, 9999)) return { ok: false, error: '数が不正です', status: 400 };
  if (!isInt(b.price, 1, MAX_RPG_REWARD)) return { ok: false, error: `値段は 1〜${MAX_RPG_REWARD.toLocaleString('ja-JP')} で決めてください`, status: 400 };
  const qty = b.qty;
  const price = b.price;
  await ensureRpgSchema(pool);
  if (await isMarketBanned(pool, guildId, me)) return { ok: false, error: '市場の利用が止められています', status: 403 };
  return withTransaction(pool, async (client): Promise<CreateResult> => {
    // 同じ人の出品を1つずつ（出せる数の上限をすり抜けないように）
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`market:${guildId}:${me}`]);
    const c = await client.query(`SELECT COUNT(*)::int AS n FROM rpg_market_listings WHERE guild_id = $1 AND seller_id = $2 AND status = 'active'`, [
      guildId,
      me,
    ]);
    if (Number(c.rows[0]?.n) >= MAX_ACTIVE_LISTINGS) return { ok: false, error: `出品できるのは同時に ${MAX_ACTIVE_LISTINGS} 件までです`, status: 400 };
    const r = await client.query(
      `SELECT i.id::text AS id, i.item_id, i.qty, i.enhance_lv, i.enchant_id, i.gear_lv, i.gear_asc, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
      [invId, guildId, me]
    );
    const row = r.rows[0];
    if (!row) return { ok: false, error: '持っていない品物です', status: 404 };
    const d = sanitizeItemDef(row.data);
    if (!d) return { ok: false, error: 'この品物は出品できません', status: 400 };
    if (d.type === 'title') return { ok: false, error: '称号は出品できません', status: 400 };
    if (d.legendary) return { ok: false, error: '伝説武具は市場に出品できません', status: 400 };
    if (
      Number(row.enhance_lv ?? 0) > 0 ||
      Number(row.gear_lv ?? 1) > 1 ||
      Number(row.gear_asc ?? 0) > 0 ||
      (row.enchant_id !== null && row.enchant_id !== undefined && row.enchant_id !== '')
    )
      return { ok: false, error: '強化・エンチャント済みの装備は市場に出品できません', status: 400 };
    const have = Number(row.qty);
    if (!isStackableType(d.type) && qty !== 1) return { ok: false, error: '武器・防具・魔装具・魔導書は1個ずつ出品します', status: 400 };
    if (qty > have) return { ok: false, error: '数が足りません', status: 400 };
    await lockEquip(client, guildId, me);
    const eq = await readEquipIds(client, guildId, me);
    if ([eq.weapon, eq.armor, eq.accessory, eq.title].includes(invId)) return { ok: false, error: '装備中の品物は出品できません（外してから出してください）', status: 400 };
    if (qty === have) await client.query('DELETE FROM rpg_inventory WHERE id = $1', [invId]);
    else await client.query('UPDATE rpg_inventory SET qty = qty - $1 WHERE id = $2', [qty, invId]);
    const ins = await client.query(
      `INSERT INTO rpg_market_listings (guild_id, seller_id, item_id, qty, price, fee_pct, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + make_interval(days => $7::int)) RETURNING id::text AS id`,
      [guildId, me, d.id, qty, price, settings.market_fee_pct, settings.market_days]
    );
    const id = String(ins.rows[0].id);
    await logMarket(client, guildId, id, 'list', me, { item_id: d.id, qty, price });
    return { ok: true, id };
  });
}

export type BuyMarketResult = { ok: true; balance: number; item: RpgItemDef; qty: number; fee: number; paid: number } | Fail;

/** 買う。残高 → 代金 → 品物を1つのトランザクションで動かす */
export async function buyMarketListing(pool: Pool, guildId: string, me: string, listingId: unknown): Promise<BuyMarketResult> {
  if (typeof listingId !== 'string' || !ID_RE.test(listingId)) return { ok: false, error: '出品が見つかりません', status: 404 };
  await ensureRpgSchema(pool);
  if (await isMarketBanned(pool, guildId, me)) return { ok: false, error: '市場の利用が止められています', status: 403 };
  const defs = await itemDefMap(pool, guildId);
  return retryable(() =>
    withTransaction(pool, async (client): Promise<BuyMarketResult> => {
      const r = await client.query(`SELECT ${listingCols} FROM rpg_market_listings WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [listingId, guildId]);
      if (!r.rows[0]) return { ok: false, error: '出品が見つかりません', status: 404 };
      const l = toListingRow(r.rows[0]);
      if (l.status !== 'active' || l.expired) return { ok: false, error: 'もう売れたか、取り下げられました', status: 409 };
      if (l.seller_id === me) return { ok: false, error: '自分の出品は買えません', status: 400 };
      const item = defs.get(l.item_id);
      if (!item) return { ok: false, error: 'この品物は今は買えません', status: 409 };
      if (await isMarketBanned(client, guildId, l.seller_id))
        return { ok: false, error: '出品した人が市場の利用を止められているため、今は買えません', status: 409 };
      if (isStackableType(item.type)) {
        // 持てる数を超えると品物だけが消えるので、先に確かめる（addItems と同じ順番待ち）
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':' || $3))", [guildId, me, l.item_id]);
        const h = await client.query('SELECT COALESCE(SUM(qty), 0)::int AS n FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3', [
          guildId,
          me,
          l.item_id,
        ]);
        if (Number(h.rows[0]?.n ?? 0) + l.qty > MAX_MATERIAL) return { ok: false, error: `${item.name} は ${MAX_MATERIAL} 個までしか持てません`, status: 400 };
      }
      await lockBalances(client, guildId, [me, l.seller_id]);
      const down = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
        l.price,
        guildId,
        me,
      ]);
      if (!down.rowCount) return { ok: false, error: '通貨が足りません', status: 400 };
      const fee = Math.floor((l.price * l.fee_pct) / 100);
      const paid = l.price - fee;
      if (paid > 0) {
        await client.query('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance', [paid, guildId, l.seller_id]);
      }
      await addItems(client, guildId, me, [{ item_id: l.item_id, qty: l.qty }], defs, `market:${l.id}`);
      await client.query(`UPDATE rpg_market_listings SET status = 'sold', buyer_id = $3, closed_at = NOW() WHERE id = $1 AND guild_id = $2`, [
        l.id,
        guildId,
        me,
      ]);
      await logMarket(client, guildId, l.id, 'buy', me, { seller: l.seller_id, item_id: l.item_id, qty: l.qty, price: l.price, fee, paid });
      return { ok: true, balance: Number(down.rows[0].balance), item, qty: l.qty, fee, paid };
    })
  );
}

/** 自分の出品を取り下げる（品物は戻る） */
export async function cancelListing(pool: Pool, guildId: string, me: string, listingId: unknown): Promise<{ ok: true } | Fail> {
  if (typeof listingId !== 'string' || !ID_RE.test(listingId)) return { ok: false, error: '出品が見つかりません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  return withTransaction(pool, async (client): Promise<{ ok: true } | Fail> => {
    const r = await client.query(`SELECT ${listingCols} FROM rpg_market_listings WHERE id = $1 AND guild_id = $2 AND seller_id = $3 FOR UPDATE`, [
      listingId,
      guildId,
      me,
    ]);
    if (!r.rows[0]) return { ok: false, error: '出品が見つかりません', status: 404 };
    const l = toListingRow(r.rows[0]);
    if (l.status !== 'active') return { ok: false, error: 'もう売れたか、取り下げられました', status: 409 };
    await returnListing(client, guildId, l, 'cancelled', me, defs);
    return { ok: true };
  });
}

/** 自分の出品の値段を変更する（出品中のときだけ） */
export async function updateListingPrice(
  pool: Pool,
  guildId: string,
  me: string,
  listingId: unknown,
  rawPrice: unknown
): Promise<{ ok: true; price: number } | Fail> {
  if (typeof listingId !== 'string' || !ID_RE.test(listingId)) return { ok: false, error: '出品が見つかりません', status: 404 };
  if (!isInt(rawPrice, 1, MAX_RPG_REWARD)) return { ok: false, error: `値段は 1〜${MAX_RPG_REWARD.toLocaleString('ja-JP')} で決めてください`, status: 400 };
  const price = rawPrice;
  await ensureRpgSchema(pool);
  if (await isMarketBanned(pool, guildId, me)) return { ok: false, error: '市場の利用が止められています', status: 403 };
  return withTransaction(pool, async (client): Promise<{ ok: true; price: number } | Fail> => {
    const r = await client.query(`SELECT ${listingCols} FROM rpg_market_listings WHERE id = $1 AND guild_id = $2 AND seller_id = $3 FOR UPDATE`, [
      listingId,
      guildId,
      me,
    ]);
    if (!r.rows[0]) return { ok: false, error: '出品が見つかりません', status: 404 };
    const l = toListingRow(r.rows[0]);
    if (l.status !== 'active' || l.expired) return { ok: false, error: 'もう売れたか、取り下げられました', status: 409 };
    await client.query(`UPDATE rpg_market_listings SET price = $1 WHERE id = $2 AND guild_id = $3 AND seller_id = $4`, [price, listingId, guildId, me]);
    await logMarket(client, guildId, l.id, 'list', me, { item_id: l.item_id, qty: l.qty, price, edited: true });
    return { ok: true, price };
  });
}
