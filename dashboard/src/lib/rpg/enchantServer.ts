/**
 * 強化工房｜エンチャント と 無色の庭 専用交換所のサーバー処理（DB トランザクション）。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import type { RpgFactionState } from './factions';
import { ENCHANT_DEFS, ENHANCE_TABLE, MAX_ENHANCE_LV, isEnchantId, type RpgEnchantId } from './enchant';
import { addItems, itemDefMap } from './inventory';
import { isGearType, sanitizeItemDef, type RpgItemDef } from './items';
import { ensureRpgSchema, type Queryable } from './server';
import { COLORLESS_EXCHANGES } from './shops';

type Fail = { ok: false; error: string; status: number };
const ID_RE = /^\d{1,19}$/;

/** 必要素材をロックして不足がないか確認し、問題なければ消費する（トランザクション内で呼ぶ） */
async function consumeMaterials(
  client: Queryable,
  guildId: string,
  userId: string,
  needs: { item_id: string; qty: number }[],
  defs: Map<string, RpgItemDef>
): Promise<{ ok: true } | Fail> {
  // item_id 昇順にロックしてデッドロックを防ぐ
  const sorted = [...needs].sort((a, b) => a.item_id.localeCompare(b.item_id));
  const plans: { rows: { id: string; take: number; all: boolean }[] }[] = [];
  for (const n of sorted) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':' || $3))", [guildId, userId, n.item_id]);
    const r = await client.query(
      'SELECT id::text AS id, qty FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3 ORDER BY id FOR UPDATE',
      [guildId, userId, n.item_id]
    );
    let remain = n.qty;
    const takeRows: { id: string; take: number; all: boolean }[] = [];
    for (const row of r.rows) {
      if (remain <= 0) break;
      const have = Number(row.qty);
      const take = Math.min(have, remain);
      takeRows.push({ id: String(row.id), take, all: take >= have });
      remain -= take;
    }
    if (remain > 0) {
      const name = defs.get(n.item_id)?.name ?? n.item_id;
      return { ok: false, error: `${name}が足りません（${n.qty}個必要）`, status: 400 };
    }
    plans.push({ rows: takeRows });
  }
  for (const p of plans) {
    for (const row of p.rows) {
      if (row.all) await client.query('DELETE FROM rpg_inventory WHERE id = $1', [row.id]);
      else await client.query('UPDATE rpg_inventory SET qty = qty - $1 WHERE id = $2', [row.take, row.id]);
    }
  }
  return { ok: true };
}

export type EnhanceResult =
  | { ok: true; success: boolean; enhance_lv: number; balance: number; item: RpgItemDef }
  | Fail;

/** 装備を +1 強化する（最大 +10）。失敗しても破損・強化値ダウンは一切なし */
export async function enhanceGear(
  pool: Pool,
  guildId: string,
  userId: string,
  invId: unknown,
  opts: { roll?: () => number } = {}
): Promise<EnhanceResult> {
  if (typeof invId !== 'string' || !ID_RE.test(invId)) return { ok: false, error: '対象の装備が見つかりません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  const roll = opts.roll ?? Math.random;
  return withTransaction(pool, async (client): Promise<EnhanceResult> => {
    const r = await client.query(
      `SELECT i.id::text AS id, i.item_id, i.enhance_lv, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
      [invId, guildId, userId]
    );
    const row = r.rows[0];
    if (!row) return { ok: false, error: '対象の装備が見つかりません', status: 404 };
    const item = sanitizeItemDef(row.data);
    if (!item || !isGearType(item.type)) return { ok: false, error: 'この品物は強化できません', status: 400 };
    const curLv = Math.max(0, Math.floor(Number(row.enhance_lv) || 0));
    if (curLv >= MAX_ENHANCE_LV) return { ok: false, error: `すでに最大（+${MAX_ENHANCE_LV}）まで強化されています`, status: 400 };
    const step = ENHANCE_TABLE[curLv + 1];
    if (!step) return { ok: false, error: '強化段階が不正です', status: 400 };

    // 通貨確認（先に残高チェックしてから素材消費）
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const bal = await client.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2 FOR UPDATE', [guildId, userId]);
    if (Number(bal.rows[0]?.balance ?? 0) < step.cost) {
      return { ok: false, error: '通貨が足りません', status: 400 };
    }

    const mat = await consumeMaterials(client, guildId, userId, [{ item_id: step.material_id, qty: step.material_qty }], defs);
    if (!mat.ok) return mat;

    const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
      step.cost,
      guildId,
      userId,
    ]);
    if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 };

    const success = roll() * 100 < step.rate;
    const nextLv = success ? curLv + 1 : curLv;
    if (success) {
      await client.query('UPDATE rpg_inventory SET enhance_lv = $1 WHERE id = $2', [nextLv, invId]);
    }
    return { ok: true, success, enhance_lv: nextLv, balance: Number(up.rows[0].balance), item };
  });
}

export type EnchantResult =
  | { ok: true; enchant_id: RpgEnchantId; balance: number; item: RpgItemDef }
  | Fail;

/** 装備に刻印を付与する（100%成功・1枠上書き） */
export async function applyEnchant(
  pool: Pool,
  guildId: string,
  userId: string,
  invId: unknown,
  enchantId: unknown
): Promise<EnchantResult> {
  if (typeof invId !== 'string' || !ID_RE.test(invId)) return { ok: false, error: '対象の装備が見つかりません', status: 404 };
  if (!isEnchantId(enchantId)) return { ok: false, error: 'その刻印は選べません', status: 400 };
  const enc = ENCHANT_DEFS[enchantId];
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  return withTransaction(pool, async (client): Promise<EnchantResult> => {
    const r = await client.query(
      `SELECT i.id::text AS id, i.item_id, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
      [invId, guildId, userId]
    );
    const row = r.rows[0];
    if (!row) return { ok: false, error: '対象の装備が見つかりません', status: 404 };
    const item = sanitizeItemDef(row.data);
    if (!item || !isGearType(item.type)) return { ok: false, error: 'この品物には刻印できません', status: 400 };

    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const bal = await client.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2 FOR UPDATE', [guildId, userId]);
    if (Number(bal.rows[0]?.balance ?? 0) < enc.cost) {
      return { ok: false, error: '通貨が足りません', status: 400 };
    }

    const mat = await consumeMaterials(client, guildId, userId, [{ item_id: enc.material_id, qty: enc.material_qty }], defs);
    if (!mat.ok) return mat;

    const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
      enc.cost,
      guildId,
      userId,
    ]);
    if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 };

    await client.query('UPDATE rpg_inventory SET enchant_id = $1 WHERE id = $2', [enchantId, invId]);
    return { ok: true, enchant_id: enchantId, balance: Number(up.rows[0].balance), item };
  });
}

export type ExchangeResult =
  | { ok: true; item: RpgItemDef; qty: number; balance: number }
  | Fail;

/** 無色の庭 専用交換所（無色の派閥限定） */
export async function exchangeColorless(
  pool: Pool,
  guildId: string,
  userId: string,
  exchangeId: unknown,
  faction: RpgFactionState
): Promise<ExchangeResult> {
  if (faction !== 'colorless') return { ok: false, error: '無色の庭の所属メンバー限定です', status: 403 };
  const recipe = typeof exchangeId === 'string' ? COLORLESS_EXCHANGES.find((x) => x.id === exchangeId) : null;
  if (!recipe) return { ok: false, error: 'その交換レシピはありません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  const resultItem = defs.get(recipe.result_item_id);
  if (!resultItem) return { ok: false, error: '交換対象の品物が見つかりません', status: 404 };

  return withTransaction(pool, async (client): Promise<ExchangeResult> => {
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const bal = await client.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2 FOR UPDATE', [guildId, userId]);
    let balance = Number(bal.rows[0]?.balance ?? 0);
    if (recipe.cost > 0 && balance < recipe.cost) {
      return { ok: false, error: '通貨が足りません', status: 400 };
    }

    const mat = await consumeMaterials(client, guildId, userId, recipe.materials, defs);
    if (!mat.ok) return mat;

    if (recipe.cost > 0) {
      const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
        recipe.cost,
        guildId,
        userId,
      ]);
      if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 };
      balance = Number(up.rows[0].balance);
    }

    await addItems(client, guildId, userId, [{ item_id: resultItem.id, qty: recipe.result_qty }], defs, `exchange:${recipe.id}`);
    return { ok: true, item: resultItem, qty: recipe.result_qty, balance };
  });
}
