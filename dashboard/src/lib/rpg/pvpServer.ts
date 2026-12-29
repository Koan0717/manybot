/**
 * 闘技場（AI対戦・リアルタイム対戦）の DB 処理。
 * 勝敗はサーバーが battle/pvp.ts で計算し、ブラウザには出来事だけ返す。
 * 強さには「各プレイヤーのレベル ＋ VC 振り分け ＋ 装備 ＋ 派閥 ＋ 魔導書の魔法」を反映する。
 */
import { randomInt } from 'crypto';
import type { Pool, PoolClient } from 'pg';
import { ensureCasinoTables, recordGameResult, withTransaction } from '@/lib/casino/db';
import {
  PVP_BASE_LEVEL,
  buildFighter,
  calcFighterPower,
  playVsAi,
  resolveTurn,
  sanitizeMove,
  startBattle,
  type PvpBattle,
  type PvpEvent,
  type PvpFighter,
  type PvpFighterState,
  type PvpMode,
  type PvpSide,
} from './battle/pvp';
import { statsAt } from './game/data';
import type { RpgRank } from './items';
import { ensureRpgSchema, loadPlayerCharacter, loadRpgProfile } from './server';
import { RPG_ATTRS, type RpgAttr, type RpgCharacter, type RpgSettings } from './shared';
import { EMPTY_ALLOC, allocBonus, type RpgAlloc } from './stats';

type Fail = { ok: false; error: string; status: number };

export const PVP_GAME_TYPE = 'rpg_pvp';
/** 1日の区切り（日本時間） */
const DAY_TZ = 'Asia/Tokyo';
const ID_RE = /^\d{1,20}$/;

/** その人の今のランクとロール。サーバーにいなければ null */
export type RankOf = (userId: string) => Promise<{ rank: RpgRank; roles: string[]; downgraded?: boolean } | null>;

export type PvpMatchStatus = 'waiting' | 'active' | 'done' | 'cancelled';

export interface PvpView {
  match_id: string;
  turn: number;
  me: PvpFighterState;
  foe: PvpFighterState;
  foe_avatar?: RpgCharacter | null;
  over: boolean;
  result: 'win' | 'lose' | 'draw' | null;
  mode?: PvpMode;
  status?: PvpMatchStatus;
  my_side?: PvpSide;
  waiting_for?: 'accept' | 'my_move' | 'foe_move' | null;
  last_events?: PvpEvent[];
}

export interface PvpIncomingChallenge {
  match_id: string;
  challenger_id: string;
  name: string;
  attr: RpgAttr;
  lv: number;
  power: number;
}

/** ブラウザに渡す形（乱数の状態は渡さない）。mySide に応じて me/foe を入れ替える */
function toView(
  matchId: string,
  s: PvpBattle,
  opts: {
    foeAvatar?: RpgCharacter | null;
    mode?: PvpMode;
    status?: PvpMatchStatus;
    mySide?: PvpSide;
    waitingFor?: 'accept' | 'my_move' | 'foe_move' | null;
    lastEvents?: PvpEvent[];
  } = {}
): PvpView {
  const side: PvpSide = opts.mySide ?? 'a';
  const me = side === 'a' ? s.a : s.b;
  const foe = side === 'a' ? s.b : s.a;
  const result =
    s.winner === null ? null : s.winner === 'draw' ? 'draw' : s.winner === side ? 'win' : 'lose';
  return {
    match_id: matchId,
    turn: s.turn,
    me,
    foe,
    ...(opts.foeAvatar !== undefined ? { foe_avatar: opts.foeAvatar } : {}),
    over: s.over,
    result,
    ...(opts.mode ? { mode: opts.mode } : {}),
    ...(opts.status ? { status: opts.status } : {}),
    my_side: side,
    ...(opts.waitingFor !== undefined ? { waiting_for: opts.waitingFor } : {}),
    ...(opts.lastEvents ? { last_events: opts.lastEvents } : {}),
  };
}

/** 相手のマイキャラ（カスタムアバター設定が有効なときだけ読む） */
async function loadFoeAvatar(pool: Pool, guildId: string, userId: string, settings: RpgSettings): Promise<RpgCharacter | null> {
  if (!settings.allow_custom_avatar) return null;
  return loadPlayerCharacter(pool, guildId, userId);
}

/** セーブから名前・属性・レベルを読む */
function saveInfo(row: any): { name: string; attr: RpgAttr; lv: number } | null {
  const d = row?.data;
  if (!d || typeof d !== 'object' || !(RPG_ATTRS as readonly string[]).includes(d.attr)) return null;
  const rawLv = Number(d.lv);
  const lv = Number.isFinite(rawLv) && rawLv >= 1 ? Math.floor(rawLv) : 1;
  return { name: nameOf(row), attr: d.attr, lv };
}

/** 表示する名前（ゲームのキャラ名、なければ Discord の表示名） */
function nameOf(row: any): string {
  const d = row?.data;
  const n = d && typeof d === 'object' && typeof d.name === 'string' ? d.name.trim().slice(0, 20) : '';
  return n || String(row?.display_name || '').slice(0, 20) || 'だれか';
}

function parseAllocSafe(raw: unknown): RpgAlloc {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_ALLOC };
  const r = raw as Record<string, unknown>;
  const n = (k: keyof RpgAlloc) => Math.max(0, Math.floor(Number(r[k]) || 0));
  return { hp: n('hp'), atk: n('atk'), mag: n('mag'), def: n('def') };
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

/** 放置された AI 対戦を挑んだ側の負けで閉じる時間（分） */
const STALE_MIN = 30;
/** リアルタイム対戦の申し込み期限（分） */
const WAITING_EXPIRE_MIN = 10;

/** 放っておかれた対戦を閉じる（だれかが闘技場を開いたとき・挑んだときに行う） */
async function expireStaleMatches(pool: Pool, guildId: string) {
  await withTransaction(pool, async (client) => {
    // 応答待ちのまま期限切れになったリアルタイム申し込みはキャンセル（戦績に影響なし）
    await client.query(
      `UPDATE rpg_pvp_matches SET status = 'cancelled', updated_at = NOW()
        WHERE guild_id = $1 AND status = 'waiting' AND updated_at < NOW() - make_interval(mins => ${WAITING_EXPIRE_MIN})`,
      [guildId]
    );
    // 進行中で放置された AI 対戦は挑んだ側の負け、リアルタイム対戦はキャンセル
    const r = await client.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id, mode FROM rpg_pvp_matches
        WHERE guild_id = $1 AND status = 'active' AND updated_at < NOW() - make_interval(mins => ${STALE_MIN})
        ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`,
      [guildId]
    );
    for (const row of r.rows) {
      if (row.mode === 'realtime') {
        await client.query(`UPDATE rpg_pvp_matches SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
      } else {
        await client.query(`UPDATE rpg_pvp_matches SET status = 'done', winner = 'b', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
        await recordBoth(client, guildId, String(row.challenger_id), String(row.opponent_id), 'b');
      }
    }
  });
}

const num = (v: unknown) => Number(v) || 0;

export interface PvpOverview {
  opt_out: boolean;
  record: { wins: number; losses: number; draws: number };
  opponents: {
    user_id: string;
    name: string;
    attr: RpgAttr;
    lv: number;
    power: number;
    stats: { hp: number; atk: number; mag: number; def: number; spd: number };
    wins: number;
    losses: number;
    left_today: number;
  }[];
  ranking: { user_id: string; name: string; wins: number; losses: number; rate: number }[];
  active: PvpView | null;
  incoming?: PvpIncomingChallenge[];
  daily_limit: number;
}

function waitingForOf(row: any, mySide: PvpSide): 'accept' | 'my_move' | 'foe_move' | null {
  if (row.status === 'waiting') return mySide === 'a' ? 'accept' : null;
  if (row.status !== 'active' || row.mode !== 'realtime') return null;
  const myMove = mySide === 'a' ? row.move_a : row.move_b;
  return myMove ? 'foe_move' : 'my_move';
}

/** 闘技場の画面に出すもの: 自分の戦績・挑める相手・ランキング・終わっていない対戦・届いているリアルタイム挑戦 */
export async function pvpOverview(pool: Pool, guildId: string, me: string, settings: RpgSettings): Promise<PvpOverview> {
  await ensureRpgSchema(pool);
  await ensureCasinoTables(pool);
  await expireStaleMatches(pool, guildId);
  const limit = settings.pvp_daily_per_opponent;
  const [opt, rec, opp, rank, act, inc] = await Promise.all([
    pool.query('SELECT pvp_opt_out FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2', [guildId, me]),
    pool.query('SELECT wins, losses, draws FROM user_game_stats WHERE guild_id = $1 AND user_id = $2 AND game_type = $3', [guildId, me, PVP_GAME_TYPE]),
    pool.query(
      `SELECT s.user_id::text AS user_id, s.display_name, s.data,
              p.alloc AS profile_alloc,
              COALESCE(g.wins, 0) AS wins, COALESCE(g.losses, 0) AS losses,
              (SELECT COUNT(*) FROM rpg_pvp_matches m
                WHERE m.guild_id = s.guild_id AND m.challenger_id = $2 AND m.opponent_id = s.user_id
                  AND m.status <> 'cancelled'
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
    pool.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id, state, mode, status, move_a, move_b, last_events
         FROM rpg_pvp_matches
        WHERE guild_id = $1
          AND ((challenger_id = $2 AND status IN ('active', 'waiting'))
               OR (opponent_id = $2 AND status = 'active' AND mode = 'realtime'))
        ORDER BY id DESC LIMIT 1`,
      [guildId, me]
    ),
    pool.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, state
         FROM rpg_pvp_matches
        WHERE guild_id = $1 AND opponent_id = $2 AND mode = 'realtime' AND status = 'waiting'
        ORDER BY id DESC LIMIT 10`,
      [guildId, me]
    ),
  ]);
  const r = rec.rows[0] ?? {};
  const actRow = act.rows[0];
  let active: PvpView | null = null;
  if (actRow) {
    const mySide: PvpSide = actRow.challenger_id && String(actRow.challenger_id) !== me ? 'b' : 'a';
    const state = actRow.state as PvpBattle;
    const foeId = mySide === 'a' ? String(state.b.user_id) : String(state.a.user_id);
    active = toView(String(actRow.id), state, {
      foeAvatar: await loadFoeAvatar(pool, guildId, foeId, settings),
      mode: (actRow.mode === 'realtime' ? 'realtime' : 'ai') as PvpMode,
      status: actRow.status as PvpMatchStatus,
      mySide,
      waitingFor: waitingForOf(actRow, mySide),
      lastEvents: Array.isArray(actRow.last_events) ? (actRow.last_events as PvpEvent[]) : undefined,
    });
  }
  const incoming: PvpIncomingChallenge[] = inc.rows.map((row: any) => {
    const a = (row.state as PvpBattle).a;
    return {
      match_id: String(row.id),
      challenger_id: String(row.challenger_id),
      name: a.name,
      attr: a.attr,
      lv: a.lv ?? PVP_BASE_LEVEL,
      power: calcFighterPower(a),
    };
  });
  return {
    opt_out: opt.rows[0]?.pvp_opt_out === true,
    record: { wins: num(r.wins), losses: num(r.losses), draws: num(r.draws) },
    opponents: opp.rows.flatMap((row: any) => {
      const info = saveInfo(row);
      if (!info) return [];
      const base = statsAt(info.attr, info.lv);
      const bonus = allocBonus(parseAllocSafe(row.profile_alloc), settings.stat_gain);
      const stats = {
        hp: Math.max(1, Math.floor(base.hp + bonus.hp)),
        atk: Math.max(1, Math.floor(base.atk + bonus.atk)),
        mag: Math.max(1, Math.floor(base.mag + bonus.mag)),
        def: Math.max(1, Math.floor(base.def + bonus.def)),
        spd: Math.max(1, Math.floor(base.spd)),
      };
      const power = calcFighterPower({ maxhp: stats.hp, atk: stats.atk, def: stats.def, mag: stats.mag, spd: stats.spd });
      return [
        {
          user_id: String(row.user_id),
          name: info.name,
          attr: info.attr,
          lv: info.lv,
          power,
          stats,
          wins: num(row.wins),
          losses: num(row.losses),
          left_today: Math.max(0, limit - num(row.today)),
        },
      ];
    }),
    ranking: rank.rows.map((row: any) => {
      const wins = num(row.wins);
      const losses = num(row.losses);
      return { user_id: String(row.user_id), name: nameOf(row), wins, losses, rate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0 };
    }),
    active,
    incoming,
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

/** 闘技場で使う強さ（レベル ＋ VC 振り分け ＋ 装備 ＋ 派閥 ＋ 魔導書の魔法） */
async function loadFighter(
  pool: Pool,
  guildId: string,
  userId: string,
  info: { name: string; attr: RpgAttr; lv: number },
  settings: RpgSettings,
  who: { rank: RpgRank; roles: string[]; downgraded?: boolean }
): Promise<PvpFighter> {
  const p = await loadRpgProfile(pool, guildId, userId, settings, who.rank, who.roles, who.downgraded ?? false);
  const effectiveLv = Math.max(info.lv, p.rpg_level ?? 0, 1);
  const add = (k: 'hp' | 'atk' | 'mag' | 'def') => p.bonus[k] + p.gear_bonus[k] + p.faction_bonus[k];
  const bonus = { hp: add('hp'), atk: add('atk'), mag: add('mag'), def: add('def') };
  return buildFighter({
    user_id: userId,
    name: info.name,
    attr: info.attr,
    lv: effectiveLv,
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

/** 終わっていない自分の対戦を閉じる（途中で抜けて負けを消せないように） */
async function forfeitActive(client: PoolClient, guildId: string, me: string) {
  const r = await client.query(
    `SELECT id::text AS id, opponent_id::text AS opponent_id, mode, status FROM rpg_pvp_matches
      WHERE guild_id = $1 AND challenger_id = $2 AND status IN ('active', 'waiting') FOR UPDATE`,
    [guildId, me]
  );
  for (const row of r.rows) {
    if (row.status === 'waiting' || row.mode === 'realtime') {
      await client.query(`UPDATE rpg_pvp_matches SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
    } else {
      await client.query(`UPDATE rpg_pvp_matches SET status = 'done', winner = 'b', updated_at = NOW() WHERE id = $1`, [String(row.id)]);
      await recordBoth(client, guildId, me, String(row.opponent_id), 'b');
    }
  }
}

export type StartResult = { ok: true; view: PvpView } | Fail;

/** 挑む。相手のレベルと強さを固め、mode に応じて即開始（ai）または応答待ち（realtime）を記録する */
export async function startPvpMatch(
  pool: Pool,
  guildId: string,
  me: string,
  opponentId: unknown,
  settings: RpgSettings,
  me_: { rank: RpgRank; roles: string[]; downgraded?: boolean },
  rankOf: RankOf,
  rawMode: unknown = 'ai'
): Promise<StartResult> {
  const notFound: Fail = { ok: false, error: '挑める相手ではありません', status: 404 };
  if (typeof opponentId !== 'string' || !ID_RE.test(opponentId)) return notFound;
  if (opponentId === me) return { ok: false, error: '自分には挑めません', status: 400 };
  const mode: PvpMode = rawMode === 'realtime' ? 'realtime' : 'ai';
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
          AND status <> 'cancelled'
          AND (created_at AT TIME ZONE $4)::date = (NOW() AT TIME ZONE $4)::date`,
      [guildId, me, opponentId, DAY_TZ]
    );
    if (num(c.rows[0]?.n) >= limit) return { ok: false, error: `今日は${theirs.name}さんにはもう挑めません（1日${limit}回まで）`, status: 429 };
    await forfeitActive(client, guildId, me);
    const status: PvpMatchStatus = mode === 'realtime' ? 'waiting' : 'active';
    const state = startBattle(a, b, randomInt(0, 0xffffffff));
    const ins = await client.query(
      `INSERT INTO rpg_pvp_matches (guild_id, challenger_id, opponent_id, state, status, mode)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING id::text AS id`,
      [guildId, me, opponentId, JSON.stringify(state), status, mode]
    );
    return {
      ok: true,
      view: toView(String(ins.rows[0].id), state, {
        foeAvatar,
        mode,
        status,
        mySide: 'a',
        waitingFor: mode === 'realtime' ? 'accept' : 'my_move',
      }),
    };
  });
}

/** リアルタイム対戦の申し込みに応答する（accept / decline / cancel） */
export async function respondPvpMatch(
  pool: Pool,
  guildId: string,
  me: string,
  matchId: unknown,
  action: unknown,
  settings: RpgSettings
): Promise<StartResult> {
  const notFound: Fail = { ok: false, error: '対戦の申し込みが見つかりません', status: 404 };
  if (typeof matchId !== 'string' || !/^\d{1,18}$/.test(matchId)) return notFound;
  if (action !== 'accept' && action !== 'decline' && action !== 'cancel') {
    return { ok: false, error: 'action は accept / decline / cancel のいずれかにしてください', status: 400 };
  }
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client): Promise<StartResult> => {
    const r = await client.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id, state, status, mode
         FROM rpg_pvp_matches
        WHERE id = $1 AND guild_id = $2 FOR UPDATE`,
      [matchId, guildId]
    );
    const row = r.rows[0];
    if (!row || row.mode !== 'realtime') return notFound;
    const isChallenger = String(row.challenger_id) === me;
    const isOpponent = String(row.opponent_id) === me;
    if (!isChallenger && !isOpponent) return notFound;
    if (row.status !== 'waiting') {
      return { ok: false, error: 'この申し込みはすでに処理されたか、期限切れです', status: 409 };
    }
    if (action === 'cancel') {
      if (!isChallenger) return { ok: false, error: '取り消しできるのは申し込んだ側だけです', status: 403 };
      await client.query(`UPDATE rpg_pvp_matches SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [matchId]);
      return {
        ok: true,
        view: toView(matchId, row.state as PvpBattle, { mode: 'realtime', status: 'cancelled', mySide: 'a', waitingFor: null }),
      };
    }
    if (!isOpponent) return { ok: false, error: '応答できるのは申し込まれた側だけです', status: 403 };
    if (action === 'decline') {
      await client.query(`UPDATE rpg_pvp_matches SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [matchId]);
      return {
        ok: true,
        view: toView(matchId, row.state as PvpBattle, { mode: 'realtime', status: 'cancelled', mySide: 'b', waitingFor: null }),
      };
    }
    await client.query(`UPDATE rpg_pvp_matches SET status = 'active', updated_at = NOW() WHERE id = $1`, [matchId]);
    const state = row.state as PvpBattle;
    const foeAvatar = await loadFoeAvatar(pool, guildId, String(state.a.user_id), settings);
    return {
      ok: true,
      view: toView(matchId, state, { foeAvatar, mode: 'realtime', status: 'active', mySide: 'b', waitingFor: 'my_move' }),
    };
  });
}

/** 対戦の現在状態を取得する（リアルタイム対戦のポーリング用） */
export async function getPvpMatch(
  pool: Pool,
  guildId: string,
  me: string,
  matchId: unknown,
  settings: RpgSettings
): Promise<StartResult> {
  const notFound: Fail = { ok: false, error: '対戦が見つかりません', status: 404 };
  if (typeof matchId !== 'string' || !/^\d{1,18}$/.test(matchId)) return notFound;
  await ensureRpgSchema(pool);
  const r = await pool.query(
    `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id, state, mode, status, move_a, move_b, last_events
       FROM rpg_pvp_matches
      WHERE id = $1 AND guild_id = $2`,
    [matchId, guildId]
  );
  const row = r.rows[0];
  if (!row) return notFound;
  const isChallenger = String(row.challenger_id) === me;
  const isOpponent = String(row.opponent_id) === me;
  if (!isChallenger && !isOpponent) return notFound;
  const mySide: PvpSide = isChallenger ? 'a' : 'b';
  const state = row.state as PvpBattle;
  const foeId = mySide === 'a' ? String(state.b.user_id) : String(state.a.user_id);
  const foeAvatar = await loadFoeAvatar(pool, guildId, foeId, settings);
  return {
    ok: true,
    view: toView(matchId, state, {
      foeAvatar,
      mode: row.mode === 'realtime' ? 'realtime' : 'ai',
      status: row.status as PvpMatchStatus,
      mySide,
      waitingFor: waitingForOf(row, mySide),
      lastEvents: Array.isArray(row.last_events) ? (row.last_events as PvpEvent[]) : undefined,
    }),
  };
}

export type ActResult = { ok: true; events: PvpEvent[]; view: PvpView } | Fail;

/** 自分の行動を送って1ターン進める（AI対戦は即進行、リアルタイム対戦は2人の行動が揃ったら進行） */
export async function pvpAct(pool: Pool, guildId: string, me: string, matchId: unknown, rawMove: unknown): Promise<ActResult> {
  const notFound: Fail = { ok: false, error: '対戦が見つかりません', status: 404 };
  if (typeof matchId !== 'string' || !/^\d{1,18}$/.test(matchId)) return notFound;
  await ensureRpgSchema(pool);
  await ensureCasinoTables(pool);
  return withTransaction(pool, async (client): Promise<ActResult> => {
    const r = await client.query(
      `SELECT id::text AS id, challenger_id::text AS challenger_id, opponent_id::text AS opponent_id, state, status, mode, move_a, move_b
         FROM rpg_pvp_matches
        WHERE id = $1 AND guild_id = $2 AND (challenger_id = $3 OR (mode = 'realtime' AND opponent_id = $3)) FOR UPDATE`,
      [matchId, guildId, me]
    );
    const row = r.rows[0];
    if (!row) return notFound;
    if (row.status !== 'active') return { ok: false, error: 'この対戦はもう終わっています', status: 409 };
    const challengerId = row.challenger_id ? String(row.challenger_id) : me;
    const mySide: PvpSide = row.mode === 'realtime' && challengerId !== me ? 'b' : 'a';
    const state = row.state as PvpBattle;
    const fighter = mySide === 'a' ? state.a : state.b;
    const move = sanitizeMove(fighter, rawMove);
    if (!move) return { ok: false, error: 'その行動はできません', status: 400 };

    if (row.mode !== 'realtime') {
      const next = playVsAi(state, move);
      const status: PvpMatchStatus = next.state.over ? 'done' : 'active';
      await client.query(
        `UPDATE rpg_pvp_matches SET state = $2::jsonb, status = $3, winner = $4, last_events = $5::jsonb, updated_at = NOW() WHERE id = $1`,
        [matchId, JSON.stringify(next.state), status, next.state.winner, JSON.stringify(next.events)]
      );
      if (next.state.over) await recordBoth(client, guildId, challengerId, String(row.opponent_id), next.state.winner);
      return {
        ok: true,
        events: next.events,
        view: toView(matchId, next.state, { mode: 'ai', status, mySide: 'a', waitingFor: next.state.over ? null : 'my_move', lastEvents: next.events }),
      };
    }

    // リアルタイム対戦: 降参は即決着
    if (move.kind === 'surrender') {
      const next = resolveTurn(state, mySide === 'a' ? move : { kind: 'guard' }, mySide === 'b' ? move : { kind: 'guard' });
      await client.query(
        `UPDATE rpg_pvp_matches SET state = $2::jsonb, status = 'done', winner = $3, move_a = NULL, move_b = NULL, last_events = $4::jsonb, updated_at = NOW() WHERE id = $1`,
        [matchId, JSON.stringify(next.state), next.state.winner, JSON.stringify(next.events)]
      );
      await recordBoth(client, guildId, challengerId, String(row.opponent_id), next.state.winner);
      return {
        ok: true,
        events: next.events,
        view: toView(matchId, next.state, { mode: 'realtime', status: 'done', mySide, waitingFor: null, lastEvents: next.events }),
      };
    }

    const moveA = mySide === 'a' ? move : row.move_a;
    const moveB = mySide === 'b' ? move : row.move_b;
    if (!moveA || !moveB) {
      const col = mySide === 'a' ? 'move_a' : 'move_b';
      await client.query(`UPDATE rpg_pvp_matches SET ${col} = $2::jsonb, updated_at = NOW() WHERE id = $1`, [matchId, JSON.stringify(move)]);
      return {
        ok: true,
        events: [],
        view: toView(matchId, state, { mode: 'realtime', status: 'active', mySide, waitingFor: 'foe_move' }),
      };
    }

    const next = resolveTurn(state, moveA, moveB);
    const status: PvpMatchStatus = next.state.over ? 'done' : 'active';
    await client.query(
      `UPDATE rpg_pvp_matches SET state = $2::jsonb, status = $3, winner = $4, move_a = NULL, move_b = NULL, last_events = $5::jsonb, updated_at = NOW() WHERE id = $1`,
      [matchId, JSON.stringify(next.state), status, next.state.winner, JSON.stringify(next.events)]
    );
    if (next.state.over) await recordBoth(client, guildId, challengerId, String(row.opponent_id), next.state.winner);
    return {
      ok: true,
      events: next.events,
      view: toView(matchId, next.state, { mode: 'realtime', status, mySide, waitingFor: next.state.over ? null : 'my_move', lastEvents: next.events }),
    };
  });
}
