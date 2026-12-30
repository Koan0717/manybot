/**
 * 秘境探索（Uncharted Expedition）のサーバーDB処理。
 */
import { randomInt } from 'crypto';
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { itemDefMap } from './inventory';
import type { RpgRank } from './items';
import { grantEndgameRewards, requireEndgameMember, type EndgameFail } from './endgameServer';
import {
  EXPEDITION_AREAS,
  EXPEDITION_DURATIONS,
  EXPEDITION_STRATEGIES,
  findExpeditionArea,
  resolveExpeditionRewards,
  type ExpeditionAreaDef,
  type ExpeditionDuration,
  type ExpeditionRewardResult,
  type ExpeditionStrategy,
} from './expedition';

export interface ExpeditionView {
  areas: ExpeditionAreaDef[];
  durations: readonly ExpeditionDuration[];
  strategies: typeof EXPEDITION_STRATEGIES;
  faction: string;
  completed_count: number;
  active: {
    area_id: string;
    area_name: string;
    duration_hours: ExpeditionDuration;
    strategy: ExpeditionStrategy;
    started_at: string;
    ends_at: string;
    ready: boolean;
  } | null;
}

export async function getExpeditionView(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<{ ok: true; view: ExpeditionView } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_labyrinth_enabled) {
    return { ok: false, error: '無限迷宮・秘境探索は現在無効になっています', status: 403 };
  }
  const r = await pool.query(
    'SELECT area_id, duration_hours, strategy, started_at, ends_at, completed_count, active FROM rpg_expeditions WHERE guild_id = $1 AND user_id = $2',
    [guildId, userId]
  );
  const row = r.rows[0];
  let active: ExpeditionView['active'] = null;
  if (row && row.active) {
    const area = findExpeditionArea(String(row.area_id));
    const endsIso = new Date(row.ends_at).toISOString();
    active = {
      area_id: String(row.area_id),
      area_name: area?.name ?? String(row.area_id),
      duration_hours: (Number(row.duration_hours) === 8 ? 8 : Number(row.duration_hours) === 4 ? 4 : 2) as ExpeditionDuration,
      strategy: (row.strategy === 'material' || row.strategy === 'rare' ? row.strategy : 'safe') as ExpeditionStrategy,
      started_at: new Date(row.started_at).toISOString(),
      ends_at: endsIso,
      ready: new Date(endsIso).getTime() <= Date.now(),
    };
  }
  return {
    ok: true,
    view: {
      areas: EXPEDITION_AREAS,
      durations: EXPEDITION_DURATIONS,
      strategies: EXPEDITION_STRATEGIES,
      faction: ctx.fighter.faction,
      completed_count: Number(row?.completed_count ?? 0),
      active,
    },
  };
}

export async function handleExpeditionAction(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  body: Record<string, any>
): Promise<{ ok: true; view: ExpeditionView; reward?: ExpeditionRewardResult; message: string } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_labyrinth_enabled) {
    return { ok: false, error: '無限迷宮・秘境探索は現在無効になっています', status: 403 };
  }
  const action = String(body.action || '');
  const defs = await itemDefMap(pool, guildId);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; reward?: ExpeditionRewardResult; message: string } | EndgameFail> => {
    const r = await client.query(
      'SELECT area_id, duration_hours, strategy, ends_at, completed_count, active FROM rpg_expeditions WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
      [guildId, userId]
    );
    const row = r.rows[0];

    if (action === 'start') {
      if (row && row.active) return { ok: false, error: 'すでに秘境探索を実行中です', status: 400 };
      const area = findExpeditionArea(String(body.area_id || ''));
      if (!area) return { ok: false, error: '無効な秘境エリアです', status: 400 };
      const durNum = Number(body.duration_hours);
      if (durNum !== 2 && durNum !== 4 && durNum !== 8) return { ok: false, error: '所要時間は 2・4・8 時間から選んでください', status: 400 };
      const strat: ExpeditionStrategy = body.strategy === 'material' || body.strategy === 'rare' ? body.strategy : 'safe';

      await client.query(
        `INSERT INTO rpg_expeditions (guild_id, user_id, area_id, duration_hours, strategy, started_at, ends_at, completed_count, active)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW() + make_interval(hours => $4::int), 0, TRUE)
         ON CONFLICT (guild_id, user_id) DO UPDATE
           SET area_id = EXCLUDED.area_id,
               duration_hours = EXCLUDED.duration_hours,
               strategy = EXCLUDED.strategy,
               started_at = NOW(),
               ends_at = NOW() + make_interval(hours => $4::int),
               active = TRUE`,
        [guildId, userId, area.id, durNum, strat]
      );
      return { ok: true, message: `${area.name}（${durNum}時間）へ探索に出発しました！` };
    }

    if (action === 'claim') {
      if (!row || !row.active) return { ok: false, error: '進行中の秘境探索がありません', status: 400 };
      const endsAt = new Date(row.ends_at).getTime();
      if (endsAt > Date.now()) {
        return { ok: false, error: 'まだ探索が完了していません', status: 400 };
      }
      const area = findExpeditionArea(String(row.area_id)) ?? EXPEDITION_AREAS[0];
      const dur: ExpeditionDuration = Number(row.duration_hours) === 8 ? 8 : Number(row.duration_hours) === 4 ? 4 : 2;
      const strat: ExpeditionStrategy = row.strategy === 'material' || row.strategy === 'rare' ? row.strategy : 'safe';

      const reward = resolveExpeditionRewards({
        area,
        duration: dur,
        strategy: strat,
        faction: ctx.fighter.faction,
        seed: randomInt(1, 0x7fffffff),
      });

      await client.query(
        'UPDATE rpg_expeditions SET active = FALSE, completed_count = completed_count + 1 WHERE guild_id = $1 AND user_id = $2',
        [guildId, userId]
      );
      await grantEndgameRewards(client, guildId, userId, reward.currency, reward.items, defs, `expedition:${area.id}`);
      return { ok: true, reward, message: `${area.name}の探索報酬（${reward.currency.toLocaleString('ja-JP')} 通貨＋アイテム）を受け取りました！` };
    }

    return { ok: false, error: '無効な操作です', status: 400 };
  });

  if (!txResult.ok) return txResult;
  const v = await getExpeditionView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, reward: txResult.reward, message: txResult.message };
}
