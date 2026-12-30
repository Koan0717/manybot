/**
 * サーバー側の持ち物・装備・品物の定義（DB）。
 * お金や品物が動く処理は、呼ぶ側か ここで withTransaction の中で行う。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { isEnchantId, resolveGearLevelState } from './enchant';
import {
  ITEM_ID_RE,
  RPG_RANK_LABELS,
  isBattleOnlyEffect,
  isGearType,
  isStackableType,
  rankAtLeast,
  sanitizeItemDef,
  type RpgItemDef,
  type RpgRank,
} from './items';
import { ensureRpgSchema, lockEquip, missingItemDef, readEquipIds, seedItemDefs, type Queryable } from './server';

/** 品物の定義の一覧（最初の1回は基本の品物を入れる） */
export async function listItemDefs(q: Pool, guildId: string, opts: { includeHidden?: boolean } = {}): Promise<RpgItemDef[]> {
  await ensureRpgSchema(q);
  await seedItemDefs(q, guildId);
  const r = await q.query('SELECT data FROM rpg_item_defs WHERE guild_id = $1 ORDER BY id', [guildId]);
  const defs = r.rows.map((row: any) => sanitizeItemDef(row.data)).filter((d): d is RpgItemDef => !!d);
  return opts.includeHidden ? defs : defs.filter((d) => d.is_active);
}

export async function itemDefMap(pool: Pool, guildId: string): Promise<Map<string, RpgItemDef>> {
  return new Map((await listItemDefs(pool, guildId, { includeHidden: true })).map((d) => [d.id, d]));
}

export async function saveItemDef(pool: Pool, guildId: string, raw: unknown): Promise<RpgItemDef | null> {
  const d = sanitizeItemDef(raw);
  if (!d) return null;
  await ensureRpgSchema(pool);
  await seedItemDefs(pool, guildId);
  await pool.query(
    `INSERT INTO rpg_item_defs (guild_id, id, data) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (guild_id, id) DO UPDATE SET data = $3::jsonb`,
    [guildId, d.id, JSON.stringify(d)]
  );
  return d;
}

/** 非表示にする（持っている人の分は消さない） */
export async function hideItemDef(pool: Pool, guildId: string, id: string): Promise<void> {
  if (!ITEM_ID_RE.test(id)) return;
  await ensureRpgSchema(pool);
  await pool.query(`UPDATE rpg_item_defs SET data = jsonb_set(data, '{is_active}', 'false'::jsonb) WHERE guild_id = $1 AND id = $2`, [guildId, id]);
}

/** 素材・消耗品を1つの行に持てる数 */
export const MAX_MATERIAL = 9999;

/**
 * 持ち物を増やす。素材・消耗品は同じ品物の行に足し、武器・防具・魔装具・魔導書・称号は1個ずつ行を作る。
 * 定義の無い品物は飛ばす。トランザクションの中で呼ぶ前提。
 */
export async function addItems(
  client: Queryable,
  guildId: string,
  userId: string,
  items: { item_id: string; qty: number }[],
  defs: Map<string, RpgItemDef>,
  source: string,
  /** uncapped: 持てる数を超えても全部入れる（市場で預かっていた品物を持ち主に戻すとき。消すわけにいかない） */
  opts: { uncapped?: boolean } = {}
): Promise<void> {
  for (const { item_id, qty } of items) {
    const d = defs.get(item_id);
    if (!d || qty <= 0) continue;
    if (isStackableType(d.type)) {
      // 同じ人・同じ品物を同時に足しても行が2つに分かれないよう、トランザクションの終わりまで順番待ちにする
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':' || $3))", [guildId, userId, item_id]);
      const up = await client.query(
        `UPDATE rpg_inventory SET qty = ${opts.uncapped ? 'qty + $4' : `GREATEST(qty, LEAST(${MAX_MATERIAL}, qty + $4))`}
          WHERE id = (SELECT id FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3 ORDER BY id LIMIT 1)
          RETURNING id`,
        [guildId, userId, item_id, qty]
      );
      if (!up.rowCount) {
        await client.query('INSERT INTO rpg_inventory (guild_id, user_id, item_id, qty, source) VALUES ($1, $2, $3, $4, $5)', [
          guildId,
          userId,
          item_id,
          opts.uncapped ? qty : Math.min(MAX_MATERIAL, qty),
          source,
        ]);
      }
    } else {
      await client.query('INSERT INTO rpg_inventory (guild_id, user_id, item_id, qty, source) SELECT $1, $2, $3, 1, $4 FROM generate_series(1, $5::int)', [
        guildId,
        userId,
        item_id,
        source,
        qty,
      ]);
    }
  }
}

export interface RpgOwnedItem {
  inv_id: string;
  item: RpgItemDef;
  qty: number;
  equipped: boolean;
  enhance_lv?: number;
  enchant_id?: string | null;
  gear_lv?: number;
  gear_exp?: number;
  gear_asc?: number;
}

/** 自分の持ち物。非表示になった品物も出す（定義が無いものは仮の名前） */
export async function loadInventory(pool: Pool, guildId: string, userId: string): Promise<RpgOwnedItem[]> {
  await ensureRpgSchema(pool);
  await seedItemDefs(pool, guildId);
  const [r, eq] = await Promise.all([
    pool.query(
      `SELECT i.id::text AS inv_id, i.item_id, i.qty, i.enhance_lv, i.enchant_id, i.gear_lv, i.gear_exp, i.gear_asc, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.guild_id = $1 AND i.user_id = $2 ORDER BY i.id`,
      [guildId, userId]
    ),
    readEquipIds(pool, guildId, userId),
  ]);
  const equipped = new Set([eq.weapon, eq.armor, eq.accessory, eq.title].filter(Boolean));
  return r.rows.map((row: any) => {
    const item = sanitizeItemDef(row.data) ?? missingItemDef(String(row.item_id));
    const enhance_lv = Math.max(0, Math.floor(Number(row.enhance_lv) || 0));
    const enchant_id = isEnchantId(row.enchant_id) ? row.enchant_id : null;
    const gearFields = isGearType(item.type)
      ? resolveGearLevelState({
          gear_lv: row.gear_lv,
          gear_exp: row.gear_exp,
          gear_asc: row.gear_asc,
          enhance_lv,
        })
      : null;
    return {
      inv_id: String(row.inv_id),
      item,
      qty: Number(row.qty),
      equipped: equipped.has(String(row.inv_id)),
      ...(enhance_lv > 0 ? { enhance_lv } : {}),
      ...(enchant_id ? { enchant_id } : {}),
      ...(gearFields ?? {}),
    };
  });
}

export type EquipSlot = 'weapon' | 'armor' | 'accessory' | 'title';
export const EQUIP_SLOTS: EquipSlot[] = ['weapon', 'armor', 'accessory', 'title'];
const SLOT_COLUMN: Record<EquipSlot, string> = {
  weapon: 'equip_weapon',
  armor: 'equip_armor',
  accessory: 'equip_accessory',
  title: 'equip_title',
};

export type EquipResult = { ok: true } | { ok: false; error: string; status: number };

/** 装備する（invId が null なら外す）。自分の持ち物で、枠に合う種類で、ランクが足りているときだけ */
export async function equipItem(pool: Pool, guildId: string, userId: string, slot: EquipSlot, invId: string | null, rank: RpgRank): Promise<EquipResult> {
  await ensureRpgSchema(pool);
  const col = SLOT_COLUMN[slot];
  if (!col) return { ok: false, error: '装備する場所が不正です', status: 400 };
  if (invId !== null && !/^\d{1,19}$/.test(invId)) return { ok: false, error: '持っていない品物です', status: 404 };
  // 出品・取引の取り消しと同時に走ると、持ち物から消えた品物を装備したままになるので順番待ちする
  return withTransaction(pool, async (client): Promise<EquipResult> => {
    await lockEquip(client, guildId, userId);
    if (invId !== null) {
      const r = await client.query(
        `SELECT i.item_id, d.data FROM rpg_inventory i
           LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
          WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
        [invId, guildId, userId]
      );
      if (!r.rows[0]) return { ok: false, error: '持っていない品物です', status: 404 };
      const d = sanitizeItemDef(r.rows[0].data);
      if (!d || d.type !== slot) return { ok: false, error: 'その場所には装備できない品物です', status: 400 };
      if (!rankAtLeast(rank, d.min_rank)) return { ok: false, error: `${RPG_RANK_LABELS[d.min_rank]}以上で装備できます`, status: 403 };
    }
    await client.query(
      `INSERT INTO rpg_profiles (guild_id, user_id, ${col}, updated_at) VALUES ($1, $2, $3, NOW())
       ON CONFLICT (guild_id, user_id) DO UPDATE SET ${col} = $3, updated_at = NOW()`,
      [guildId, userId, invId]
    );
    return { ok: true };
  });
}

export type UseConsumableResult =
  | { ok: true; item: RpgItemDef; remaining_qty: number }
  | { ok: false; error: string; status: number };

/** 消耗品を1個使う（サーバーで所持・使用条件を検証して消費する） */
export async function useConsumable(
  pool: Pool,
  guildId: string,
  userId: string,
  invId: unknown,
  opts: { inBattle: boolean; isBoss: boolean }
): Promise<UseConsumableResult> {
  if (typeof invId !== 'string' || !/^\d{1,19}$/.test(invId)) {
    return { ok: false, error: '持っていない消耗品です', status: 404 };
  }
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client): Promise<UseConsumableResult> => {
    const r = await client.query(
      `SELECT i.id::text AS id, i.qty, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
      [invId, guildId, userId]
    );
    const row = r.rows[0];
    if (!row) return { ok: false, error: '持っていない消耗品です', status: 404 };
    const item = sanitizeItemDef(row.data);
    if (!item || item.type !== 'consumable' || !item.effect) {
      return { ok: false, error: 'この品物は道具として使えません', status: 400 };
    }
    if (item.effect.boss_only && (!opts.inBattle || !opts.isBoss)) {
      return { ok: false, error: 'ボス戦でのみ使用できます', status: 400 };
    }
    if (!opts.inBattle && isBattleOnlyEffect(item.effect)) {
      return { ok: false, error: '戦闘中のみ使用できます', status: 400 };
    }
    if (item.effect.escape && opts.isBoss) {
      return { ok: false, error: 'ボス戦からは逃げられません', status: 400 };
    }
    const have = Number(row.qty);
    if (have <= 0) return { ok: false, error: '残りがありません', status: 400 };
    const nextQty = have - 1;
    if (nextQty <= 0) {
      await client.query('DELETE FROM rpg_inventory WHERE id = $1', [invId]);
    } else {
      await client.query('UPDATE rpg_inventory SET qty = qty - 1 WHERE id = $1', [invId]);
    }
    return { ok: true, item, remaining_qty: nextQty };
  });
}
