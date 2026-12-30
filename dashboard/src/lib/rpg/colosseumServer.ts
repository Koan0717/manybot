/**
 * 魔導闘技場コロシアム（Colosseum）のサーバーDB処理。
 */
import { randomInt } from 'crypto';
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { itemDefMap } from './inventory';
import type { RpgRank } from './items';
import { jstDateKey } from './endgame';
import { grantEndgameRewards, requireEndgameMember, type EndgameFail } from './endgameServer';
import {
  COLOSSEUM_DAILY_LIMIT,
  COLOSSEUM_RANKS,
  COLOSSEUM_WINS_TO_PROMOTE,
  createColosseumBattle,
  resolveColosseumTurn,
  simulateColosseumMatch,
  type ColosseumActiveBattle,
  type ColosseumMatchResult,
  type ColosseumMove,
  type ColosseumRankDef,
} from './colosseum';

export interface ColosseumView {
  rank_idx: number;
  streak: number;
  wins_to_promote: number;
  points: number;
  claimed_ranks: string[];
  left_today: number;
  daily_limit: number;
  ranks: ColosseumRankDef[];
  spells: { id: string; name: string; mp: number; kind: 'attack' | 'heal' }[];
  active_battle: ColosseumActiveBattle | null;
  ranking: { user_id: string; name: string; rank_idx: number; rank_name: string; points: number }[];
}

export async function getColosseumView(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<{ ok: true; view: ColosseumView } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_guild_enabled) {
    return { ok: false, error: '町のギルド（討伐戦レイド・コロシアム）は現在無効になっています', status: 403 };
  }
  const today = jstDateKey();
  const [myR, rankR] = await Promise.all([
    pool.query(
      'SELECT rank_idx, streak, points, claimed_ranks, daily_date, daily_count, active_battle FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2',
      [guildId, userId]
    ),
    pool.query(
      'SELECT user_id::text AS user_id, display_name, rank_idx, points FROM rpg_colosseum_progress WHERE guild_id = $1 AND points > 0 ORDER BY rank_idx DESC, points DESC LIMIT 10',
      [guildId]
    ),
  ]);
  const my = myR.rows[0];
  const used = my && my.daily_date === today ? Number(my.daily_count) : 0;
  const rankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(my?.rank_idx ?? 0)));
  const claimedRanks: string[] = Array.isArray(my?.claimed_ranks) ? my.claimed_ranks.map(String) : [];

  return {
    ok: true,
    view: {
      rank_idx: rankIdx,
      streak: Number(my?.streak ?? 0),
      wins_to_promote: COLOSSEUM_WINS_TO_PROMOTE,
      points: Number(my?.points ?? 0),
      claimed_ranks: claimedRanks,
      left_today: Math.max(0, COLOSSEUM_DAILY_LIMIT - used),
      daily_limit: COLOSSEUM_DAILY_LIMIT,
      ranks: COLOSSEUM_RANKS,
      spells: ctx.fighter.spells.map((s) => ({ id: s.id, name: s.name, mp: s.mp, kind: s.kind })),
      active_battle: my?.active_battle ?? null,
      ranking: rankR.rows.map((r: any) => {
        const idx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(r.rank_idx ?? 0)));
        return {
          user_id: String(r.user_id),
          name: String(r.display_name || '冒険者'),
          rank_idx: idx,
          rank_name: COLOSSEUM_RANKS[idx].name,
          points: Number(r.points ?? 0),
        };
      }),
    },
  };
}

async function applyColosseumOutcome(params: {
  client: any;
  guildId: string;
  userId: string;
  row: any;
  fightIdx: number;
  win: boolean;
  defs: Awaited<ReturnType<typeof itemDefMap>>;
}) {
  const { client, guildId, userId, row, fightIdx, win, defs } = params;
  let rankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(row.rank_idx ?? 0)));
  const rankDef = COLOSSEUM_RANKS[fightIdx];
  const claimedRanks: string[] = Array.isArray(row.claimed_ranks) ? row.claimed_ranks.map(String) : [];
  let streak = Number(row.streak ?? 0);
  let points = Number(row.points ?? 0);
  let promoted = false;
  let rewardCur = 0;
  const rewardItems: { item_id: string; qty: number }[] = [];
  let message = '';

  if (win) {
    rewardCur += rankDef.win_currency;
    points += rankDef.win_points;
    if (fightIdx === rankIdx) {
      streak += 1;
      if (streak >= COLOSSEUM_WINS_TO_PROMOTE) {
        streak = 0;
        if (!claimedRanks.includes(rankDef.id)) {
          claimedRanks.push(rankDef.id);
          rewardCur += rankDef.first_currency;
          rewardItems.push({ item_id: 'colosseum_crest', qty: rankDef.first_crests });
        }
        if (rankIdx < COLOSSEUM_RANKS.length - 1) {
          rankIdx += 1;
          promoted = true;
          message = `勝利！ ${COLOSSEUM_RANKS[rankIdx].name}級へ昇格しました！（闘技の証＋報酬獲得）`;
        } else {
          rewardItems.push({ item_id: 'colosseum_crest', qty: 1 });
          message = `グランドマスター級 3連勝達成！ 闘技の証×1 と報酬を獲得しました！`;
        }
      } else {
        message = `${rankDef.name}級で勝利！（昇格まであと ${COLOSSEUM_WINS_TO_PROMOTE - streak} 勝）`;
      }
    } else {
      message = `${rankDef.name}級で勝利！（+${rankDef.win_currency} 通貨・+${rankDef.win_points} pt）`;
    }
    await grantEndgameRewards(client, guildId, userId, rewardCur, rewardItems, defs, `colosseum:${rankDef.id}`);
  } else {
    if (fightIdx === rankIdx) streak = 0;
    message = `${rankDef.name}級のチャンピオンに敗北しました……`;
  }

  return { rankIdx, streak, points, claimedRanks, promoted, message };
}

export async function handleColosseumAction(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  body: Record<string, any>
): Promise<{ ok: true; view: ColosseumView; match?: ColosseumMatchResult; promoted?: boolean; finished?: boolean; message: string } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_guild_enabled) {
    return { ok: false, error: '町のギルド（討伐戦レイド・コロシアム）は現在無効になっています', status: 403 };
  }
  const today = jstDateKey();
  const defs = await itemDefMap(pool, guildId);
  const action = String(body.action || 'start');

  const txResult = await withTransaction(
    pool,
    async (client): Promise<{ ok: true; match?: ColosseumMatchResult; promoted?: boolean; finished?: boolean; message: string } | EndgameFail> => {
      await client.query(
        'INSERT INTO rpg_colosseum_progress (guild_id, user_id, display_name) VALUES ($1, $2, $3) ON CONFLICT (guild_id, user_id) DO NOTHING',
        [guildId, userId, ctx.displayName]
      );
      const r = await client.query(
        'SELECT rank_idx, streak, points, claimed_ranks, daily_date, daily_count, active_battle FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
        [guildId, userId]
      );
      const row = r.rows[0];
      const used = row.daily_date === today ? Number(row.daily_count) : 0;
      const curRankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(row.rank_idx ?? 0)));
      const active: ColosseumActiveBattle | null = row.active_battle ?? null;

      if (action === 'start') {
        if (active) return { ok: false, error: '進行中の試合があります', status: 400 };
        if (used >= COLOSSEUM_DAILY_LIMIT) {
          return { ok: false, error: `本日の挑戦上限（${COLOSSEUM_DAILY_LIMIT}回）に達しました`, status: 400 };
        }
        const rawTarget = typeof body.rank_idx === 'number' ? body.rank_idx : undefined;
        const fightIdx =
          typeof rawTarget === 'number' && Number.isInteger(rawTarget) && rawTarget >= 0 && rawTarget <= curRankIdx ? rawTarget : curRankIdx;
        const battle = createColosseumBattle(ctx.fighter, fightIdx, randomInt(1, 0x7fffffff));
        await client.query(
          `UPDATE rpg_colosseum_progress
              SET display_name = $3, daily_date = $4, daily_count = $5, active_battle = $6::jsonb, updated_at = NOW()
            WHERE guild_id = $1 AND user_id = $2`,
          [guildId, userId, ctx.displayName, today, used + 1, JSON.stringify(battle)]
        );
        return { ok: true, finished: false, message: `${COLOSSEUM_RANKS[fightIdx].name}級「${battle.champion_name}」との試合を開始しました！` };
      }

      if (action === 'move') {
        if (!active) return { ok: false, error: '進行中の試合がありません', status: 400 };
        const kind = String(body.move_kind || '');
        let move: ColosseumMove;
        if (kind === 'attack') move = { kind: 'attack' };
        else if (kind === 'guard') move = { kind: 'guard' };
        else if (kind === 'spell') move = { kind: 'spell', spell_id: String(body.spell_id || '') };
        else if (kind === 'surrender') move = { kind: 'surrender' };
        else return { ok: false, error: '無効なコマンドです', status: 400 };

        const res = resolveColosseumTurn(active, ctx.fighter, move);
        if (res.error) return { ok: false, error: res.error, status: 400 };

        if (!res.finished) {
          await client.query(
            `UPDATE rpg_colosseum_progress
                SET display_name = $3, active_battle = $4::jsonb, updated_at = NOW()
              WHERE guild_id = $1 AND user_id = $2`,
            [guildId, userId, ctx.displayName, JSON.stringify(res.battle)]
          );
          return { ok: true, finished: false, message: res.events.map((e) => e.text).join(' ') };
        }

        const out = await applyColosseumOutcome({
          client,
          guildId,
          userId,
          row,
          fightIdx: res.battle.rank_idx,
          win: res.win,
          defs,
        });
        await client.query(
          `UPDATE rpg_colosseum_progress
              SET display_name = $3, rank_idx = $4, streak = $5, points = $6, claimed_ranks = $7::jsonb, active_battle = NULL, updated_at = NOW()
            WHERE guild_id = $1 AND user_id = $2`,
          [guildId, userId, ctx.displayName, out.rankIdx, out.streak, out.points, JSON.stringify(out.claimedRanks)]
        );
        const match: ColosseumMatchResult = {
          win: res.win,
          turns: res.battle.turn,
          remaining_hp: res.battle.p_hp,
          foe_remaining_hp: res.battle.f_hp,
          logs: res.battle.logs,
        };
        return { ok: true, match, promoted: out.promoted, finished: true, message: out.message };
      }

      return { ok: false, error: '無効な操作です', status: 400 };
    }
  );

  if (!txResult.ok) return txResult;
  const v = await getColosseumView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return {
    ok: true,
    view: v.view,
    match: txResult.match,
    promoted: txResult.promoted,
    finished: txResult.finished,
    message: txResult.message,
  };
}

export async function challengeColosseum(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  targetRankIdx?: number
): Promise<{ ok: true; view: ColosseumView; match: ColosseumMatchResult; promoted: boolean; message: string } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_guild_enabled) {
    return { ok: false, error: '町のギルド（討伐戦レイド・コロシアム）は現在無効になっています', status: 403 };
  }
  const today = jstDateKey();
  const defs = await itemDefMap(pool, guildId);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; match: ColosseumMatchResult; promoted: boolean; message: string } | EndgameFail> => {
    await client.query(
      'INSERT INTO rpg_colosseum_progress (guild_id, user_id, display_name) VALUES ($1, $2, $3) ON CONFLICT (guild_id, user_id) DO NOTHING',
      [guildId, userId, ctx.displayName]
    );
    const r = await client.query(
      'SELECT rank_idx, streak, points, claimed_ranks, daily_date, daily_count, active_battle FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
      [guildId, userId]
    );
    const row = r.rows[0];
    if (row.active_battle) return { ok: false, error: '進行中の手動試合があります', status: 400 };
    const used = row.daily_date === today ? Number(row.daily_count) : 0;
    if (used >= COLOSSEUM_DAILY_LIMIT) {
      return { ok: false, error: `本日の挑戦上限（${COLOSSEUM_DAILY_LIMIT}回）に達しました`, status: 400 };
    }
    const rankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(row.rank_idx ?? 0)));
    const fightIdx =
      typeof targetRankIdx === 'number' && Number.isInteger(targetRankIdx) && targetRankIdx >= 0 && targetRankIdx <= rankIdx
        ? targetRankIdx
        : rankIdx;
    const rankDef = COLOSSEUM_RANKS[fightIdx];

    const match = simulateColosseumMatch(ctx.fighter, rankDef, randomInt(1, 0x7fffffff));
    const out = await applyColosseumOutcome({ client, guildId, userId, row, fightIdx, win: match.win, defs });

    await client.query(
      `UPDATE rpg_colosseum_progress
          SET display_name = $3, rank_idx = $4, streak = $5, points = $6, claimed_ranks = $7::jsonb, daily_date = $8, daily_count = $9, updated_at = NOW()
        WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId, ctx.displayName, out.rankIdx, out.streak, out.points, JSON.stringify(out.claimedRanks), today, used + 1]
    );

    return { ok: true, match, promoted: out.promoted, message: out.message };
  });

  if (!txResult.ok) return txResult;
  const v = await getColosseumView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, match: txResult.match, promoted: txResult.promoted, message: txResult.message };
}
