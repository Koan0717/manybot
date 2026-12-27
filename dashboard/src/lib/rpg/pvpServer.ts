/**
 * 闘技場（非同期 PvP）の DB 処理。勝敗はサーバーが battle/pvp.ts で計算し、ブラウザには出来事だけ返す。
 * 相手の強さは「VC 振り分け ＋ サーバー装備 ＋ 魔導書の魔法」だけ（ストーリーのセーブは使わない）。
 */
import { randomInt } from 'crypto';
import type { Pool, PoolClient } from 'pg';
import { ensureCasinoTables, recordGameResult, withTransaction } from '@/lib/casino/db';
import { buildFighter, playVsAi, sanitizeMove, startBattle, type PvpBattle, type PvpEvent, type PvpFighter, type PvpFighterState } from './battle/pvp';
import type { RpgRank } from './items';
import { ensureRpgSchema, loadPlayerCharacter, loadRpgProfile } from './server';
import { RPG_ATTRS, type RpgAttr, type RpgCharacter, type RpgSettings } from './shared';

type Fail = { ok: false; error: string; status: number };

export const PVP_GAME_TYPE = 'rpg_pvp';
/** 1日の区切り（日本時間） */
const DAY_TZ = 'Asia/Tokyo';
const ID_RE = /^\d{1,20}$/;

/** その人の今のランクとロール。サーバーにいなければ null */
export type RankOf = (userId: string) => Promise<{ rank: RpgRank; roles: string[]; downgraded?: boolean } | null>;

export interface PvpView {
  match_id: string;
  turn: number;
  me: PvpFighterState;
  foe: PvpFighterState;
  foe_avatar?: RpgCharacter | null;
  over: boolean;
  result: 'win' | 'lose' | 'draw' | null;
}

/** ブラウザに渡す形（乱数の状態は渡さない） */
function toView(matchId: string, s: PvpBattle, foeAvatar?: RpgCharacter | null): PvpView {
  return {
    match_id: matchId,
    turn: s.turn,
    me: s.a,
    foe: s.b,
    ...(foeAvatar !== undefined ? { foe_avatar: foeAvatar } : {}),
    over: s.over,
    result: s.winner === 'a' ? 'win' : s.winner === 'b' ? 'lose' : s.winner === 'draw' ? 'draw' : null,
  };
}

/** 相手のマイキャラ（カスタムアバター設定が有効なときだけ読む） */
async function loadFoeAvatar(pool: Pool, guildId: string, userId: string, settings: RpgSettings): Promise<RpgCharacter | null> {
  if (!settings.allow_custom_avatar) return null;
  return loadPlayerCharacter(pool, guildId, userId);
}

/** セーブから名前と属性だけ読む（強さには使わない） */
function saveInfo(row: any): { name: string; attr: RpgAttr } | null {
  const d = row?.data;
  if (!d || typeof d !== 'object' || !(RPG_ATTRS as readonly string[]).includes(d.attr)) return null;
  return { name: nameOf(row), attr: d.attr };
}

/** 表示する名前（ゲームのキャラ名、なければ Discord の表示名） */
function nameOf(row: any): string {
  const d = row?.data;
  const n = d && typeof d === 'object' && typeof d.name === 'string' ? d.name.trim().slice(0, 20) : '';
  return n || String(row?.display_name || '').slice(0, 20) || 'だれか';
}

async function record(client: PoolClient, guildId: string, userId: string, result: 'win' | 'lose' | 'draw', kind: 'challenge' | 'defend') {
  await recordGameResult(client, { guildId, userId, game: PVP_GAME_TYPE, isWin: result === 'win', isDraw: result === 'draw', bet: 0, payout: 0, kind });
}

/** 決着した対戦の戦績を2人に書く（挑んだ側 a、挑まれた側 b） */
async function recordBoth(client: PoolClient, guildId: string, challenger: string, opponent: string, winner: PvpBattle['winner']) {
  const a = winner === 'a' ? 'win' : winner === 'b' ? 'lose' : 'draw';
  const b = winner === 'b' ? 'win' : winner === 'a' ? 'lose' : 'draw';
  const rows: [string, 'win' | 'lose' | 'draw', 'challenge' | 'defend'][] = [
    [challenger, a, 'challenge'],
    [opponent, b, 'defend'],
  ];
  // いつも同じ順（user_id の小さい順）で書く。逆向きの対戦が同時に終わっても行の取り合い（デッドロック）にならない
  rows.sort((x, y) => (BigInt(x[0]) < BigInt(y[0]) ? -1 : 1));
  for (const [u, r, k] of rows) await record(client, guildId, u, r, k);
}

/** これだけ動きのない対戦は、挑んだ側の負けで閉じる（途中で抜けて負けを消せないように） */
const STALE_MIN = 30;

/** 放っておかれた対戦を負けで閉じる（だれかが闘技場を開いたとき・挑んだときに行う） */
async function expireStaleMatches(pool: Pool, guildId: string) {
  await withTransaction(pool, async (client) => {
    const r = await client.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id FROM rpg_pvp_matches
        WHERE guild_id = $1 AND status = 'active' AND updated_at < NOW() - make_interval(mins => ${STALE_MIN})
        ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`,
      [guildId]
    );
    for (const row of r.rows) {
      await client.query(`UPDATE rpg_pvp_matches SET status = 'done', winner = 'b', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
      await recordBoth(client, guildId, String(row.challenger_id), String(row.opponent_id), 'b');
    }
  });
}

const num = (v: unknown) => Number(v) || 0;

export interface PvpOverview {
  opt_out: boolean;
  record: { wins: number; losses: number; draws: number };
  opponents: { user_id: string; name: string; attr: RpgAttr; wins: number; losses: number; left_today: number }[];
  ranking: { user_id: string; name: string; wins: number; losses: number; rate: number }[];
  active: PvpView | null;
  daily_limit: number;
}

/** 闘技場の画面に出すもの: 自分の戦績・挑める相手・ランキング・終わっていない対戦 */
export async function pvpOverview(pool: Pool, guildId: string, me: string, settings: RpgSettings): Promise<PvpOverview> {
  await ensureRpgSchema(pool);
  await ensureCasinoTables(pool);
  await expireStaleMatches(pool, guildId);
  const limit = settings.pvp_daily_per_opponent;
  const [opt, rec, opp, rank, act] = await Promise.all([
    pool.query('SELECT pvp_opt_out FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2', [guildId, me]),
    pool.query('SELECT wins, losses, draws FROM user_game_stats WHERE guild_id = $1 AND user_id = $2 AND game_type = $3', [guildId, me, PVP_GAME_TYPE]),
    pool.query(
      `SELECT s.user_id::text AS user_id, s.display_name, s.data,
              COALESCE(g.wins, 0) AS wins, COALESCE(g.losses, 0) AS losses,
              (SELECT COUNT(*) FROM rpg_pvp_matches m
                WHERE m.guild_id = s.guild_id AND m.challenger_id = $2 AND m.opponent_id = s.user_id
                  AND (m.created_at AT TIME ZONE $3)::date = (NOW() AT TIME ZONE $3)::date)::int AS today
         FROM rpg_saves s
         LEFT JOIN rpg_profiles p ON p.guild_id = s.guild_id AND p.user_id = s.user_id
         LEFT JOIN user_game_stats g ON g.guild_id = s.guild_id AND g.user_id = s.user_id AND g.game_type = $4
        WHERE s.guild_id = $1 AND s.user_id <> $2 AND COALESCE(p.pvp_opt_out, false) = false
        ORDER BY s.updated_at DESC LIMIT 200`,
      [guildId, me, DAY_TZ, PVP_GAME_TYPE]
    ),
    pool.query(
      `SELECT g.user_id::text AS user_id, g.wins, g.losses, s.display_name, s.data
         FROM user_game_stats g
         LEFT JOIN rpg_saves s ON s.guild_id = g.guild_id AND s.user_id = g.user_id
        WHERE g.guild_id = $1 AND g.game_type = $2 AND g.plays > 0
        ORDER BY g.wins DESC, (g.wins::float / GREATEST(1, g.wins + g.losses)) DESC, g.user_id
        LIMIT 10`,
      [guildId, PVP_GAME_TYPE]
    ),
    pool.query(`SELECT id::text AS id, state FROM rpg_pvp_matches WHERE guild_id = $1 AND challenger_id = $2 AND status = 'active' ORDER BY id DESC LIMIT 1`, [
      guildId,
      me,
    ]),
  ]);
  const r = rec.rows[0] ?? {};
  return {
    opt_out: opt.rows[0]?.pvp_opt_out === true,
    record: { wins: num(r.wins), losses: num(r.losses), draws: num(r.draws) },
    opponents: opp.rows.flatMap((row: any) => {
      const info = saveInfo(row);
      return info
        ? [
            {
              user_id: String(row.user_id),
              name: info.name,
              attr: info.attr,
              wins: num(row.wins),
              losses: num(row.losses),
              left_today: Math.max(0, limit - num(row.today)),
            },
          ]
        : [];
    }),
    ranking: rank.rows.map((row: any) => {
      const wins = num(row.wins);
      const losses = num(row.losses);
      return { user_id: String(row.user_id), name: nameOf(row), wins, losses, rate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0 };
    }),
    active: act.rows[0]
      ? toView(
          String(act.rows[0].id),
          act.rows[0].state,
          await loadFoeAvatar(pool, guildId, String((act.rows[0].state as PvpBattle).b.user_id), settings)
        )
      : null,
    daily_limit: limit,
  };
}

/** 「挑戦を受けない」を切りかえる */
export async function setPvpOptOut(pool: Pool, guildId: string, me: string, value: boolean): Promise<void> {
  await ensureRpgSchema(pool);
  await pool.query(
    `INSERT INTO rpg_profiles (guild_id, user_id, pvp_opt_out) VALUES ($1, $2, $3)
     ON CONFLICT (guild_id, user_id) DO UPDATE SET pvp_opt_out = $3, updated_at = NOW()`,
    [guildId, me, value === true]
  );
}

/** 闘技場で使う強さ（VC 振り分け ＋ 装備 ＋ 派閥 ＋ 魔導書の魔法） */
async function loadFighter(
  pool: Pool,
  guildId: string,
  userId: string,
  info: { name: string; attr: RpgAttr },
  settings: RpgSettings,
  who: { rank: RpgRank; roles: string[]; downgraded?: boolean }
): Promise<PvpFighter> {
  const p = await loadRpgProfile(pool, guildId, userId, settings, who.rank, who.roles, who.downgraded ?? false);
  const add = (k: 'hp' | 'atk' | 'mag' | 'def') => p.bonus[k] + p.gear_bonus[k] + p.faction_bonus[k];
  const bonus = { hp: add('hp'), atk: add('atk'), mag: add('mag'), def: add('def') };
  return buildFighter({
    user_id: userId,
    name: info.name,
    attr: info.attr,
    bonus,
    learned: p.spells,
    heal_rate: p.heal_rate,
    spd_bonus: p.faction_bonus.spd + p.gear_spd,
    faction: p.faction,
    faction_skill: p.faction_skill,
    faction_spells: p.faction_spells,
    endure_once: p.endure_once,
    first_strike_bonus: p.first_strike_bonus,
  });
}

/** 終わっていない自分の対戦を負けにする（途中で抜けて負けを消せないように） */
async function forfeitActive(client: PoolClient, guildId: string, me: string) {
  const r = await client.query(
    `SELECT id::text AS id, opponent_id::text AS opponent_id FROM rpg_pvp_matches
      WHERE guild_id = $1 AND challenger_id = $2 AND status = 'active' FOR UPDATE`,
    [guildId, me]
  );
  for (const row of r.rows) {
    await client.query(`UPDATE rpg_pvp_matches SET status = 'done', winner = 'b', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
    await recordBoth(client, guildId, me, String(row.opponent_id), 'b');
  }
}

export type StartResult = { ok: true; view: PvpView } | Fail;

/** 挑む。相手の強さを固め、乱数の種を決めて対戦を記録する */
export async function startPvpMatch(
  pool: Pool,
  guildId: string,
  me: string,
  opponentId: unknown,
  settings: RpgSettings,
  me_: { rank: RpgRank; roles: string[]; downgraded?: boolean },
  rankOf: RankOf
): Promise<StartResult> {
  const notFound: Fail = { ok: false, error: '挑める相手ではありません', status: 404 };
  if (typeof opponentId !== 'string' || !ID_RE.test(opponentId)) return notFound;
  if (opponentId === me) return { ok: false, error: '自分には挑めません', status: 400 };
  await ensureRpgSchema(pool);
  await ensureCasinoTables(pool);
  await expireStaleMatches(pool, guildId);
  const ids = [me, opponentId];
  const [saves, opts] = await Promise.all([
    pool.query('SELECT user_id::text AS user_id, display_name, data FROM rpg_saves WHERE guild_id = $1 AND user_id = ANY($2::bigint[])', [guildId, ids]),
    pool.query('SELECT user_id::text AS user_id, pvp_opt_out FROM rpg_profiles WHERE guild_id = $1 AND user_id = ANY($2::bigint[])', [guildId, ids]),
  ]);
  const info = (u: string) => saveInfo(saves.rows.find((r: any) => String(r.user_id) === u));
  const optOut = (u: string) => opts.rows.some((r: any) => String(r.user_id) === u && r.pvp_opt_out === true);
  const mine = info(me);
  if (!mine) return { ok: false, error: '先にゲームを始めてください', status: 400 };
  if (optOut(me)) return { ok: false, error: '「挑戦を受けない」をオフにすると挑めます', status: 400 };
  const theirs = info(opponentId);
  if (!theirs || optOut(opponentId)) return notFound;
  const them = await rankOf(opponentId);
  if (!them) return { ok: false, error: 'その人は今サーバーにいません', status: 404 };

  const [a, b, foeAvatar] = await Promise.all([
    loadFighter(pool, guildId, me, mine, settings, me_),
    loadFighter(pool, guildId, opponentId, theirs, settings, them),
    loadFoeAvatar(pool, guildId, opponentId, settings),
  ]);
  const limit = settings.pvp_daily_per_opponent;
  return withTransaction(pool, async (client): Promise<StartResult> => {
    // 同じ人が同時に挑んでも、1日の回数をすり抜けないように
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`pvp:${guildId}:${me}`]);
    const c = await client.query(
      `SELECT COUNT(*)::int AS n FROM rpg_pvp_matches
        WHERE guild_id = $1 AND challenger_id = $2 AND opponent_id = $3
          AND (created_at AT TIME ZONE $4)::date = (NOW() AT TIME ZONE $4)::date`,
      [guildId, me, opponentId, DAY_TZ]
    );
    if (num(c.rows[0]?.n) >= limit) return { ok: false, error: `今日は${theirs.name}さんにはもう挑めません（1日${limit}回まで）`, status: 429 };
    await forfeitActive(client, guildId, me);
    const state = startBattle(a, b, randomInt(0, 0xffffffff));
    const ins = await client.query(
      `INSERT INTO rpg_pvp_matches (guild_id, challenger_id, opponent_id, state) VALUES ($1, $2, $3, $4::jsonb) RETURNING id::text AS id`,
      [guildId, me, opponentId, JSON.stringify(state)]
    );
    return { ok: true, view: toView(String(ins.rows[0].id), state, foeAvatar) };
  });
}

export type ActResult = { ok: true; events: PvpEvent[]; view: PvpView } | Fail;

/** 自分の行動を送って1ターン進める（相手の行動はコンピューター） */
export async function pvpAct(pool: Pool, guildId: string, me: string, matchId: unknown, rawMove: unknown): Promise<ActResult> {
  const notFound: Fail = { ok: false, error: '対戦が見つかりません', status: 404 };
  if (typeof matchId !== 'string' || !/^\d{1,18}$/.test(matchId)) return notFound;
  await ensureRpgSchema(pool);
  await ensureCasinoTables(pool);
  return withTransaction(pool, async (client): Promise<ActResult> => {
    const r = await client.query(
      `SELECT id::text AS id, opponent_id::text AS opponent_id, state, status FROM rpg_pvp_matches
        WHERE id = $1 AND guild_id = $2 AND challenger_id = $3 FOR UPDATE`,
      [matchId, guildId, me]
    );
    const row = r.rows[0];
    if (!row) return notFound;
    if (row.status !== 'active') return { ok: false, error: 'この対戦はもう終わっています', status: 409 };
    const state = row.state as PvpBattle;
    const move = sanitizeMove(state.a, rawMove);
    if (!move) return { ok: false, error: 'その行動はできません', status: 400 };
    const next = playVsAi(state, move);
    const status = next.state.over ? 'done' : 'active';
    await client.query(`UPDATE rpg_pvp_matches SET state = $2::jsonb, status = $3, winner = $4, updated_at = NOW() WHERE id = $1`, [
      matchId,
      JSON.stringify(next.state),
      status,
      next.state.winner,
    ]);
    if (next.state.over) await recordBoth(client, guildId, me, String(row.opponent_id), next.state.winner);
    return { ok: true, events: next.events, view: toView(matchId, next.state) };
  });
}
