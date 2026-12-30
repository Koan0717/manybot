/**
 * 無限迷宮（Endless Labyrinth）のサーバーDB処理。
 */
import { randomInt } from 'crypto';
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { itemDefMap, loadInventory } from './inventory';
import type { RpgRank } from './items';
import { jstDateKey } from './endgame';
import { consumeStackableItem, grantEndgameRewards, requireEndgameMember, type EndgameFail } from './endgameServer';
import {
  advanceLabyrinthFloor,
  applyLightDungeonHeal,
  applyThunderExtraAction,
  createLabyrinthRun,
  finalizeLabyrinthRewards,
  LABYRINTH_DAILY_LIMIT,
  maskRoutesForFaction,
  resolveLabyrinthBattleTurn,
  resolveLabyrinthRoute,
  type LabyrinthActionResult,
  type LabyrinthBattleMove,
  type LabyrinthClientRun,
  type LabyrinthRun,
  type LabyrinthView,
} from './labyrinth';

export type { LabyrinthActionResult, LabyrinthClientRun, LabyrinthView };

function toClientRun(run: LabyrinthRun | null, faction: any): LabyrinthClientRun | null {
  if (!run) return null;
  return {
    floor: run.floor,
    hp: run.hp,
    maxhp: run.maxhp,
    mp: run.mp,
    maxmp: run.maxmp,
    status: run.status,
    light_heal_used: run.light_heal_used,
    thunder_extra_left: run.thunder_extra_left,
    phase: run.phase,
    stage: run.stage,
    routes: maskRoutesForFaction(run.routes, faction),
    enemy: run.enemy,
    turn: run.turn,
    pending_currency: run.pending_currency,
    pending_items: run.pending_items,
    logs: run.logs,
  };
}

export async function getLabyrinthView(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<{ ok: true; view: LabyrinthView } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_labyrinth_enabled) {
    return { ok: false, error: '無限迷宮・秘境探索は現在無効になっています', status: 403 };
  }
  const today = jstDateKey();
  const [stR, rankR, inv] = await Promise.all([
    pool.query('SELECT best_floor, resume_floor, daily_date, daily_count, active_run FROM rpg_labyrinth_state WHERE guild_id = $1 AND user_id = $2', [
      guildId,
      userId,
    ]),
    pool.query(
      'SELECT user_id::text AS user_id, display_name, best_floor FROM rpg_labyrinth_state WHERE guild_id = $1 AND best_floor > 0 ORDER BY best_floor DESC, updated_at ASC LIMIT 10',
      [guildId]
    ),
    loadInventory(pool, guildId, userId),
  ]);
  const st = stR.rows[0];
  const dailyLimit = ctx.settings?.labyrinth_daily_limit ?? LABYRINTH_DAILY_LIMIT;
  const used = st && st.daily_date === today ? Number(st.daily_count) : 0;
  const rawResume = Number(st?.resume_floor ?? 0);
  const resumeFloor = Number.isFinite(rawResume) && rawResume > 1 ? Math.floor(rawResume) : null;
  const keyItem = inv.find((i) => i.item.id === 'adv_key_bundle');
  const consumables = inv
    .filter((i) => i.item.type === 'consumable' && i.item.effect)
    .map((i) => ({
      item_id: i.item.id,
      name: i.item.name,
      qty: i.qty,
      boss_only: !!i.item.effect?.boss_only,
      cure: !!i.item.effect?.cure,
    }));

  return {
    ok: true,
    view: {
      best_floor: Number(st?.best_floor ?? 0),
      resume_floor: resumeFloor,
      left_today: dailyLimit === 0 ? 9999 : Math.max(0, dailyLimit - used),
      daily_limit: dailyLimit,
      faction: ctx.fighter.faction,
      spells: ctx.fighter.spells.map((s) => ({ id: s.id, name: s.name, mp: s.mp, kind: s.kind })),
      consumables,
      key_count: keyItem?.qty ?? 0,
      run: toClientRun(st?.active_run ?? null, ctx.fighter.faction),
      ranking: rankR.rows.map((r: any) => ({
        user_id: String(r.user_id),
        name: String(r.display_name || '冒険者'),
        best_floor: Number(r.best_floor),
      })),
    },
  };
}

export async function handleLabyrinthAction(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  body: Record<string, any>
): Promise<{ ok: true; view: LabyrinthView; message?: string; finished?: { defeated: boolean; currency: number; items: { item_id: string; qty: number }[] } } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_labyrinth_enabled) {
    return { ok: false, error: '無限迷宮・秘境探索は現在無効になっています', status: 403 };
  }

  const dailyLimit = ctx.settings?.labyrinth_daily_limit ?? LABYRINTH_DAILY_LIMIT;
  const action = String(body.action || '');
  const today = jstDateKey();
  const defs = await itemDefMap(pool, guildId);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; message?: string; finished?: { defeated: boolean; currency: number; items: { item_id: string; qty: number }[] } } | EndgameFail> => {
    await client.query(
      `INSERT INTO rpg_labyrinth_state (guild_id, user_id, display_name) VALUES ($1, $2, $3) ON CONFLICT (guild_id, user_id) DO NOTHING`,
      [guildId, userId, ctx.displayName]
    );
    const r = await client.query(
      'SELECT best_floor, resume_floor, daily_date, daily_count, active_run FROM rpg_labyrinth_state WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
      [guildId, userId]
    );
    const row = r.rows[0];
    let bestFloor = Number(row.best_floor ?? 0);
    const rawResume = Number(row.resume_floor ?? 0);
    let resumeFloor: number | null = Number.isFinite(rawResume) && rawResume > 1 ? Math.floor(rawResume) : null;
    let dailyCount = row.daily_date === today ? Number(row.daily_count) : 0;
    let run: LabyrinthRun | null = row.active_run ?? null;

    const saveState = async (nextRun: LabyrinthRun | null, nextBest = bestFloor, nextCount = dailyCount, nextResume: number | null = resumeFloor) => {
      await client.query(
        `UPDATE rpg_labyrinth_state
            SET display_name = $3, best_floor = $4, daily_date = $5, daily_count = $6, active_run = $7::jsonb, resume_floor = $8, updated_at = NOW()
          WHERE guild_id = $1 AND user_id = $2`,
        [guildId, userId, ctx.displayName, nextBest, today, nextCount, nextRun ? JSON.stringify(nextRun) : null, nextResume]
      );
    };

    if (action === 'start') {
      if (run) return { ok: false, error: '進行中の挑戦があります', status: 400 };
      if (dailyLimit > 0 && dailyCount >= dailyLimit) return { ok: false, error: `本日の挑戦上限（${dailyLimit}回）に達しました`, status: 400 };
      const mode = body.mode === 'continue' ? 'continue' : 'fresh';
      const startFloor = mode === 'continue' && resumeFloor && resumeFloor > 1 ? resumeFloor : 1;
      if (mode === 'fresh') resumeFloor = null;
      run = createLabyrinthRun(ctx.fighter, randomInt(1, 0x7fffffff), startFloor);
      dailyCount += 1;
      await saveState(run, bestFloor, dailyCount, resumeFloor);
      return {
        ok: true,
        message: startFloor > 1 ? `無限迷宮 B${startFloor}F から続きの探索を開始しました` : '無限迷宮の探索を開始しました',
      };
    }

    if (!run) return { ok: false, error: '進行中の挑戦がありません', status: 400 };

    if (action === 'choose_route') {
      const routeId = String(body.route_id || '');
      const wantKey = body.use_key === true;
      let canUseKey = false;
      const targetRoute = run.routes.find((x) => x.id === routeId);
      if (!targetRoute) return { ok: false, error: '無効なルートです', status: 400 };
      if (targetRoute.kind === 'locked_chest' && wantKey) {
        canUseKey = await consumeStackableItem(client, guildId, userId, 'adv_key_bundle', 1);
      }
      const res = resolveLabyrinthRoute(run, ctx.fighter, routeId, canUseKey);
      if (res.defeated) {
        const rewards = finalizeLabyrinthRewards(res.run, true);
        await grantEndgameRewards(client, guildId, userId, rewards.currency, rewards.items, defs, 'labyrinth:defeat');
        bestFloor = Math.max(bestFloor, res.run.floor);
        await saveState(null, bestFloor, dailyCount, resumeFloor);
        return { ok: true, message: '力尽きて迷宮から帰還しました（獲得報酬の50%を持ち帰りました）', finished: { defeated: true, ...rewards } };
      }
      bestFloor = Math.max(bestFloor, res.run.floor);
      await saveState(res.run, bestFloor, dailyCount, resumeFloor);
      return { ok: true };
    }

    if (action === 'battle_move') {
      const kind = String(body.move_kind || '');
      let move: LabyrinthBattleMove;
      if (kind === 'attack') {
        move = { kind: 'attack' };
      } else if (kind === 'guard') {
        move = { kind: 'guard' };
      } else if (kind === 'spell') {
        move = { kind: 'spell', spell_id: String(body.spell_id || '') };
      } else if (kind === 'item') {
        const itemId = String(body.item_id || '');
        const def = defs.get(itemId);
        if (!def || def.type !== 'consumable' || !def.effect) return { ok: false, error: '使用できないアイテムです', status: 400 };
        if (def.effect.boss_only && !run.enemy?.boss) return { ok: false, error: 'ボス戦専用のアイテムです', status: 400 };
        const consumed = await consumeStackableItem(client, guildId, userId, itemId, 1);
        if (!consumed) return { ok: false, error: 'そのアイテムを持っていません', status: 400 };
        move = { kind: 'item', item_name: def.name, effect: def.effect };
      } else {
        return { ok: false, error: '無効な戦闘行動です', status: 400 };
      }

      const res = resolveLabyrinthBattleTurn(run, ctx.fighter, move);
      if (res.error) return { ok: false, error: res.error, status: 400 };
      if (res.defeated) {
        const rewards = finalizeLabyrinthRewards(res.run, true);
        await grantEndgameRewards(client, guildId, userId, rewards.currency, rewards.items, defs, 'labyrinth:defeat');
        bestFloor = Math.max(bestFloor, res.run.floor);
        await saveState(null, bestFloor, dailyCount, resumeFloor);
        return { ok: true, message: '敗北して帰還しました（獲得報酬の50%を持ち帰りました）', finished: { defeated: true, ...rewards } };
      }
      bestFloor = Math.max(bestFloor, res.run.floor);
      await saveState(res.run, bestFloor, dailyCount, resumeFloor);
      return { ok: true };
    }

    if (action === 'next_floor') {
      if (run.phase !== 'floor_clear') return { ok: false, error: 'この階層をクリアしてから進んでください', status: 400 };
      const next = advanceLabyrinthFloor(run);
      bestFloor = Math.max(bestFloor, next.floor);
      await saveState(next, bestFloor, dailyCount, resumeFloor);
      return { ok: true };
    }

    if (action === 'light_heal') {
      const res = applyLightDungeonHeal(run, ctx.fighter);
      if (!res.ok) return { ok: false, error: res.error || '使用できません', status: 400 };
      await saveState(res.run, bestFloor, dailyCount, resumeFloor);
      return { ok: true, message: '光の特権「導きの祈り」を発動しました' };
    }

    if (action === 'thunder_extra') {
      const res = applyThunderExtraAction(run, ctx.fighter);
      if (!res.ok) return { ok: false, error: res.error || '使用できません', status: 400 };
      await saveState(res.run, bestFloor, dailyCount, resumeFloor);
      return { ok: true, message: '雷の特権「閃光ステップ」を発動しました' };
    }

    if (action === 'retreat') {
      const rewards = finalizeLabyrinthRewards(run, false);
      await grantEndgameRewards(client, guildId, userId, rewards.currency, rewards.items, defs, 'labyrinth:clear');
      bestFloor = Math.max(bestFloor, run.floor);
      const nextResume = run.phase === 'floor_clear' ? run.floor + 1 : resumeFloor;
      await saveState(null, bestFloor, dailyCount, nextResume);
      const msg =
        run.phase === 'floor_clear'
          ? `無事に帰還し、すべての報酬を持ち帰りました！（次回 B${run.floor + 1}F から続きに挑めます）`
          : '無事に帰還し、すべての報酬を持ち帰りました！';
      return { ok: true, message: msg, finished: { defeated: false, ...rewards } };
    }

    return { ok: false, error: '無効な操作です', status: 400 };
  });

  if (!txResult.ok) return txResult;
  const v = await getLabyrinthView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, message: txResult.message, finished: txResult.finished };
}
