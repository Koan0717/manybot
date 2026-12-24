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
  simulateColosseumMatch,
  type ColosseumMatchResult,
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
  const today = jstDateKey();
  const [myR, rankR] = await Promise.all([
    pool.query(
      'SELECT rank_idx, streak, points, claimed_ranks, daily_date, daily_count FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2',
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
  const today = jstDateKey();
  const defs = await itemDefMap(pool, guildId);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; match: ColosseumMatchResult; promoted: boolean; message: string } | EndgameFail> => {
    await client.query(
      'INSERT INTO rpg_colosseum_progress (guild_id, user_id, display_name) VALUES ($1, $2, $3) ON CONFLICT (guild_id, user_id) DO NOTHING',
      [guildId, userId, ctx.displayName]
    );
    const r = await client.query(
      'SELECT rank_idx, streak, points, claimed_ranks, daily_date, daily_count FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2 FOR UPDATE',
      [guildId, userId]
    );
    const row = r.rows[0];
    const used = row.daily_date === today ? Number(row.daily_count) : 0;
    if (used >= COLOSSEUM_DAILY_LIMIT) {
      return { ok: false, error: `本日の挑戦上限（${COLOSSEUM_DAILY_LIMIT}回）に達しました`, status: 400 };
    }
    let rankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(row.rank_idx ?? 0)));
    const fightIdx =
      typeof targetRankIdx === 'number' && Number.isInteger(targetRankIdx) && targetRankIdx >= 0 && targetRankIdx <= rankIdx
        ? targetRankIdx
        : rankIdx;
    const rankDef = COLOSSEUM_RANKS[fightIdx];
    const claimedRanks: string[] = Array.isArray(row.claimed_ranks) ? row.claimed_ranks.map(String) : [];

    const match = simulateColosseumMatch(ctx.fighter, rankDef, randomInt(1, 0x7fffffff));
    let streak = Number(row.streak ?? 0);
    let points = Number(row.points ?? 0);
    let promoted = false;
    let rewardCur = 0;
    const rewardItems: { item_id: string; qty: number }[] = [];
    let message = '';

    if (match.win) {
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

    await client.query(
      `UPDATE rpg_colosseum_progress
          SET display_name = $3, rank_idx = $4, streak = $5, points = $6, claimed_ranks = $7::jsonb, daily_date = $8, daily_count = $9, updated_at = NOW()
        WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId, ctx.displayName, rankIdx, streak, points, JSON.stringify(claimedRanks), today, used + 1]
    );

    return { ok: true, match, promoted, message };
  });

  if (!txResult.ok) return txResult;
  const v = await getColosseumView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, match: txResult.match, promoted: txResult.promoted, message: txResult.message };
}
