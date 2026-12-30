/**
 * 伝説武具収集（Legendary Gear Collection）のサーバーDB処理。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { itemDefMap, loadInventory } from './inventory';
import type { RpgItemDef, RpgRank } from './items';
import { chargeCurrency, consumeStackableItem, grantEndgameRewards, requireEndgameMember, type EndgameFail } from './endgameServer';
import {
  findLegendaryMilestone,
  LEGENDARY_MILESTONES,
  resolveLegendaryRecipes,
  timingScoreToInitialLevel,
  type LegendaryMilestone,
  type ResolvedLegendaryRecipe,
} from './legendary';

export interface ForgedLegendaryResult {
  inv_id: string;
  item_id: string;
  name: string;
  initial_lv: number;
  grade: '神業精錬' | '大成功' | '成功' | '完成';
  score: number;
}

export interface LegendaryView {
  unlocked_ids: string[];
  claimed_milestones: number[];
  owned_materials: Record<string, number>;
  recipes: (ResolvedLegendaryRecipe & {
    def: RpgItemDef | null;
    unlocked: boolean;
    required_item_name: string | null;
    required_item_have: boolean;
    material_labels: { item_id: string; name: string; need: number; have: number }[];
  })[];
  milestones: (LegendaryMilestone & {
    reached: boolean;
    claimed: boolean;
    item_labels: string[];
  })[];
}

export async function getLegendaryView(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<{ ok: true; view: LegendaryView } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_forge_enabled) {
    return { ok: false, error: '町の精錬所（伝説武具）は現在無効になっています', status: 403 };
  }
  const [defs, inv, rowR] = await Promise.all([
    itemDefMap(pool, guildId),
    loadInventory(pool, guildId, userId),
    pool.query('SELECT unlocked_ids, claimed_milestones FROM rpg_legendary_unlocks WHERE guild_id = $1 AND user_id = $2', [guildId, userId]),
  ]);

  const ownedMaterials: Record<string, number> = {};
  const ownedAny = new Set<string>();
  for (const it of inv) {
    if (it.qty > 0) ownedAny.add(it.item.id);
    if (it.item.type === 'material') ownedMaterials[it.item.id] = (ownedMaterials[it.item.id] ?? 0) + it.qty;
  }
  const row = rowR.rows[0];
  const unlockedIds: string[] = Array.isArray(row?.unlocked_ids) ? row.unlocked_ids.map(String) : [];
  const claimedMilestones: number[] = Array.isArray(row?.claimed_milestones) ? row.claimed_milestones.map(Number) : [];
  const resolved = resolveLegendaryRecipes(ctx.settings).filter((r) => r.enabled);

  return {
    ok: true,
    view: {
      unlocked_ids: unlockedIds,
      claimed_milestones: claimedMilestones,
      owned_materials: ownedMaterials,
      recipes: resolved.map((r) => {
        const reqId = r.required_item_id || null;
        return {
          ...r,
          def: defs.get(r.item_id) ?? null,
          unlocked: unlockedIds.includes(r.item_id),
          required_item_name: reqId ? defs.get(reqId)?.name ?? reqId : null,
          required_item_have: !reqId || ownedAny.has(reqId),
          material_labels: r.materials.map((m) => ({
            item_id: m.item_id,
            name: defs.get(m.item_id)?.name ?? m.item_id,
            need: m.qty,
            have: ownedMaterials[m.item_id] ?? 0,
          })),
        };
      }),
      milestones: LEGENDARY_MILESTONES.map((m) => ({
        ...m,
        reached: unlockedIds.length >= m.count,
        claimed: claimedMilestones.includes(m.count),
        item_labels: m.items.map((i) => `${defs.get(i.item_id)?.name ?? i.item_id}×${i.qty}`),
      })),
    },
  };
}

export async function handleLegendaryAction(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  body: Record<string, any>
): Promise<{ ok: true; view: LegendaryView; message: string; forged?: ForgedLegendaryResult } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_forge_enabled) {
    return { ok: false, error: '町の精錬所（伝説武具）は現在無効になっています', status: 403 };
  }
  const action = String(body.action || '');
  const defs = await itemDefMap(pool, guildId);
  const resolved = resolveLegendaryRecipes(ctx.settings);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; message: string; forged?: ForgedLegendaryResult } | EndgameFail> => {
    await client.query(
      'INSERT INTO rpg_legendary_unlocks (guild_id, user_id) VALUES ($1, $2) ON CONFLICT (guild_id, user_id) DO NOTHING',
      [guildId, userId]
    );
    const r = await client.query(
      'SELECT unlocked_ids, claimed_milestones FROM rpg_legendary_unlocks WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
      [guildId, userId]
    );
    const unlockedIds: string[] = Array.isArray(r.rows[0]?.unlocked_ids) ? r.rows[0].unlocked_ids.map(String) : [];
    const claimedMilestones: number[] = Array.isArray(r.rows[0]?.claimed_milestones) ? r.rows[0].claimed_milestones.map(Number) : [];

    if (action === 'forge') {
      const recipe = resolved.find((x) => x.item_id === String(body.item_id || ''));
      if (!recipe || !recipe.enabled) return { ok: false, error: '現在この伝説武具は精錬できません', status: 400 };
      const targetDef = defs.get(recipe.item_id);
      if (!targetDef) return { ok: false, error: '武具データが見つかりません', status: 404 };

      // 必須所持アイテム確認（消費はしない）
      if (recipe.required_item_id) {
        const reqR = await client.query(
          'SELECT 1 FROM rpg_inventory WHERE guild_id = $1 AND user_id = $2 AND item_id = $3 AND qty > 0 LIMIT 1',
          [guildId, userId, recipe.required_item_id]
        );
        if (!reqR.rowCount) {
          const reqName = defs.get(recipe.required_item_id)?.name ?? recipe.required_item_id;
          return { ok: false, error: `精錬条件のアイテム「${reqName}」を所持していません`, status: 400 };
        }
      }

      // 素材消費
      for (const m of recipe.materials) {
        const ok = await consumeStackableItem(client, guildId, userId, m.item_id, m.qty);
        if (!ok) {
          const mName = defs.get(m.item_id)?.name ?? m.item_id;
          return { ok: false, error: `${mName} が足りません（必要: ${m.qty}）`, status: 400 };
        }
      }
      // 通貨消費
      const bal = await chargeCurrency(client, guildId, userId, recipe.cost_currency);
      if (bal === null) return { ok: false, error: `通貨が足りません（必要: ${recipe.cost_currency.toLocaleString('ja-JP')}）`, status: 400 };

      const timing = timingScoreToInitialLevel(body.timing_score);
      const ins = await client.query(
        'INSERT INTO rpg_inventory (guild_id, user_id, item_id, qty, source, gear_lv, gear_exp, gear_asc) VALUES ($1, $2, $3, 1, $4, $5, 0, 0) RETURNING id::text AS id',
        [guildId, userId, recipe.item_id, `legendary:${recipe.item_id}`, timing.initial_lv]
      );
      const invId = String(ins.rows[0]?.id ?? '');
      if (!unlockedIds.includes(recipe.item_id)) {
        unlockedIds.push(recipe.item_id);
        await client.query(
          'UPDATE rpg_legendary_unlocks SET unlocked_ids = $3::jsonb, updated_at = NOW() WHERE guild_id = $1 AND user_id = $2',
          [guildId, userId, JSON.stringify(unlockedIds)]
        );
      }
      const forged: ForgedLegendaryResult = {
        inv_id: invId,
        item_id: recipe.item_id,
        name: targetDef.name,
        initial_lv: timing.initial_lv,
        grade: timing.grade,
        score: timing.score,
      };
      return {
        ok: true,
        forged,
        message: `【${timing.grade}】伝説武具「${targetDef.name}」Lv.${timing.initial_lv} を精錬しました！`,
      };
    }

    if (action === 'claim_milestone') {
      const count = Number(body.count);
      const ms = findLegendaryMilestone(count);
      if (!ms) return { ok: false, error: '無効な図鑑報酬です', status: 400 };
      if (unlockedIds.length < ms.count) return { ok: false, error: `伝説武具を ${ms.count} 種集めると受け取れます`, status: 400 };
      if (claimedMilestones.includes(ms.count)) return { ok: false, error: 'すでに受け取り済みです', status: 400 };

      claimedMilestones.push(ms.count);
      await client.query(
        'UPDATE rpg_legendary_unlocks SET claimed_milestones = $3::jsonb, updated_at = NOW() WHERE guild_id = $1 AND user_id = $2',
        [guildId, userId, JSON.stringify(claimedMilestones)]
      );
      await grantEndgameRewards(client, guildId, userId, ms.currency, ms.items, defs, `legendary_ms:${ms.count}`);
      return { ok: true, message: `図鑑報酬「${ms.label}」を受け取りました！` };
    }

    return { ok: false, error: '無効な操作です', status: 400 };
  });

  if (!txResult.ok) return txResult;
  const v = await getLegendaryView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, message: txResult.message, forged: txResult.forged };
}
