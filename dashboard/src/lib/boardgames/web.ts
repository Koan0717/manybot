import { randomUUID } from 'crypto';
import type { Pool, PoolClient } from 'pg';
import { DiscordGuildMember, botRequest, fetchGuildMemberCached, memberAvatarUrl, memberDisplayName } from '@/lib/discordApi';
import { CasinoError, recordGameResult, withTransaction } from '@/lib/casino/db';
import { recordTransfer } from '@/lib/transferLogs';
import * as O from './othello';
import * as C from './chess';
import * as S from './shogi';

/**
 * アクティビティ・Web のボードゲーム（オセロ・チェス・将棋）。
 * AI対戦と、メンバー同士の対戦（招待 → 受ける → 交互に指す。画面は数秒ごとに最新を取りに来る）。
 * ルール・AI・賭け・戦績は Bot（cogs/othello.py, cogs/board_games.py）と同じ。
 */

export const BOARD_GAMES = ['othello', 'chess', 'shogi'] as const;
export type BoardGame = (typeof BOARD_GAMES)[number];
export const BOARD_GAME_LABEL: Record<BoardGame, string> = { othello: 'オセロ', chess: 'チェス', shogi: '将棋' };
export const WEB_BOARDGAMES_KEY = 'WEB_BOARDGAMES_ENABLED';
export const isBoardGame = (v: unknown): v is BoardGame => typeof v === 'string' && (BOARD_GAMES as readonly string[]).includes(v);

const IDLE_LIMIT_MIN = 10; // 対人戦でこれだけ指さなければ時間切れ負け
const INVITE_LIMIT_MIN = 10;

// ---------------- 設定 ----------------

export interface BoardGameSettings {
  currencyName: string;
  enabled: Record<BoardGame, boolean>;
  /** ポーカー（AI対戦）を「ゲーム」タブで遊べるか。中身は lib/casino/poker.ts */
  pokerEnabled: boolean;
  /** aiMult: AI に勝ったときの倍率（賭けられるのはレベル AI_BET_MIN_LEVEL 以上だけ） */
  /** aiMaxBet: AI対戦の賭け金上限（キーはレベル。0 は上限なし） */
  bet: Record<BoardGame, { enabled: boolean; aiMult: Record<number, number>; aiMaxBet: Record<number, number> }>;
}

/** AI対戦で賭けられる最低レベル */
export const AI_BET_MIN_LEVEL = 4;
const AI_MULT_DEFAULT: Record<number, number> = { 4: 2, 5: 3, 6: 5 };
/** AI のレベル（1〜AI_MAX_LEVEL） */
export const AI_MAX_LEVEL = 6;
const BET_LEVELS = [4, 5, 6];
const multOf = (raw: unknown, fallback: number) => {
  const n = Number(raw);
  return raw !== undefined && raw !== null && raw !== '' && Number.isFinite(n) && n >= 1 ? Math.min(100, n) : fallback;
};
const maxBetOf = (raw: unknown) => {
  const n = Math.floor(Number(raw));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export async function loadBoardGameSettings(pool: Pool, guildId: string): Promise<BoardGameSettings> {
  const s: Record<string, string> = {};
  try {
    const res = await pool.query(
      `SELECT setting_key, setting_value FROM bot_settings WHERE guild_id = $1 AND (setting_key IN
         ($2, 'CURRENCY_NAME', 'OTHELLO_BET_ENABLED', 'CHESS_BET_ENABLED', 'SHOGI_BET_ENABLED') OR setting_key = ANY($3))`,
      [guildId, WEB_BOARDGAMES_KEY, BOARD_GAMES.flatMap((g) => BET_LEVELS.flatMap((lv) => [`${g.toUpperCase()}_AI_MULT_${lv}`, `${g.toUpperCase()}_AI_MAX_BET_${lv}`]))]
    );
    for (const r of res.rows) s[r.setting_key] = r.setting_value;
  } catch (e: any) {
    if (e?.code !== '42P01') throw e;
  }
  let enabledRaw: any = {};
  try {
    enabledRaw = s[WEB_BOARDGAMES_KEY] ? JSON.parse(s[WEB_BOARDGAMES_KEY]) : {};
  } catch {}
  const t = (v: unknown) => v === 'true' || v === true;
  const cur = s.CURRENCY_NAME ? String(s.CURRENCY_NAME).replace(/^"|"$/g, '') : 'コイン';
  return {
    currencyName: cur || 'コイン',
    enabled: Object.fromEntries(BOARD_GAMES.map((g) => [g, t(enabledRaw?.[g])])) as Record<BoardGame, boolean>,
    pokerEnabled: t(enabledRaw?.poker),
    bet: Object.fromEntries(
      BOARD_GAMES.map((g) => {
        const P = g.toUpperCase();
        const aiMult: Record<number, number> = Object.fromEntries(BET_LEVELS.map((lv) => [lv, multOf(s[`${P}_AI_MULT_${lv}`], AI_MULT_DEFAULT[lv])]));
        const aiMaxBet: Record<number, number> = Object.fromEntries(BET_LEVELS.map((lv) => [lv, maxBetOf(s[`${P}_AI_MAX_BET_${lv}`])]));
        return [g, { enabled: t(s[`${P}_BET_ENABLED`]), aiMult, aiMaxBet }];
      })
    ) as BoardGameSettings['bet'],
  };
}

// ---------------- ゲームごとの違い（指し手は文字で受け渡す） ----------------

interface Engine {
  init(): any;
  /** 手番: 1 = 黒石/白/先手、2 = 白石/黒/後手 */
  turn(state: any): 1 | 2;
  legal(state: any): string[];
  /** 手を指す。text は棋譜用、last は画面の「直前の手」表示用 */
  apply(state: any, wire: string): { state: any; text: string; last: any; notes?: string[] } | null;
  result(state: any): { winner: 0 | 1 | 2; reason: string } | null;
  ai(state: any, level: number): string | null;
}

const othello: Engine = {
  init: () => ({ board: O.newBoard(), turn: 1 }),
  turn: (s) => s.turn,
  legal: (s) => O.validMoves(s.board, s.turn).map(([r, c]) => `${r},${c}`),
  apply(s, wire) {
    if (!/^[0-7],[0-7]$/.test(wire)) return null;
    const [r, c] = wire.split(',').map(Number);
    const res = O.applyMove(s.board, r, c, s.turn);
    if (!res) return null;
    let turn = 3 - s.turn;
    const notes: string[] = [];
    // 置ける場所がなければパス
    if (!O.validMoves(res.board, turn).length && O.validMoves(res.board, 3 - turn).length) {
      notes.push(`${turn === 1 ? '⚫ 黒' : '⚪ 白'} は置ける場所がないためパス`);
      turn = 3 - turn;
    }
    const label = `${'ABCDEFGH'[r]}${c + 1}`;
    return { state: { board: res.board, turn }, text: `${s.turn === 1 ? '⚫' : '⚪'}${label}`, last: { at: [r, c], flipped: res.flipped }, notes };
  },
  result(s) {
    if (!O.isGameOver(s.board)) return null;
    const [b, w] = O.countStones(s.board);
    return { winner: O.winner(s.board), reason: `${b} 対 ${w}` };
  },
  ai(s, level) {
    const m = O.aiMove(s.board, s.turn, level);
    return m ? `${m[0]},${m[1]}` : null;
  },
};

const CHESS_REASON: Record<string, string> = { checkmate: 'チェックメイト', stalemate: 'ステイルメイト', fifty: '50手ルール', material: '駒不足' };
const chess: Engine = {
  init: () => ({ fen: C.START_FEN }),
  turn: (s) => (C.fromFen(s.fen).turn === 'w' ? 1 : 2),
  legal: (s) => C.legalMoves(C.fromFen(s.fen)).map(C.moveToUci),
  apply(s, wire) {
    const st = C.fromFen(s.fen);
    const legal = C.legalMoves(st);
    const m = legal.find((x) => C.moveToUci(x) === wire);
    if (!m) return null;
    return { state: { fen: C.toFen(C.applyMove(st, m)) }, text: C.moveToSan(st, m, legal), last: { from: m[0], to: m[1] } };
  },
  result(s) {
    const r = C.gameResult(C.fromFen(s.fen));
    return r ? { winner: r.winner === null ? 0 : r.winner === 'w' ? 1 : 2, reason: CHESS_REASON[r.reason] ?? r.reason } : null;
  },
  ai(s, level) {
    const m = C.aiMove(C.fromFen(s.fen), level);
    return m ? C.moveToUci(m) : null;
  },
};

const shogi: Engine = {
  init: () => ({ sfen: S.START_SFEN }),
  turn: (s) => (S.fromSfen(s.sfen).turn === 'b' ? 1 : 2),
  legal: (s) => S.legalMoves(S.fromSfen(s.sfen)).map(S.moveToUsi),
  apply(s, wire) {
    const st = S.fromSfen(s.sfen);
    const m = S.legalMoves(st).find((x) => S.moveToUsi(x) === wire);
    if (!m) return null;
    return { state: { sfen: S.toSfen(S.applyMove(st, m)) }, text: S.moveToText(st, m), last: { from: m[0], to: m[1] } };
  },
  result(s) {
    const r = S.gameResult(S.fromSfen(s.sfen));
    return r ? { winner: r.winner === null ? 0 : r.winner === 'b' ? 1 : 2, reason: r.reason === 'checkmate' ? '詰み' : `${S.MAX_PLIES}手で引き分け` } : null;
  },
  ai(s, level) {
    const m = S.aiMove(S.fromSfen(s.sfen), level);
    return m ? S.moveToUsi(m) : null;
  },
};

export const ENGINES: Record<BoardGame, Engine> = { othello, chess, shogi };

// ---------------- テーブル ----------------

const ensured = new WeakSet<Pool>();
const ensuring = new WeakMap<Pool, Promise<void>>();
const BOARD_GAME_COLUMNS = ['settlement', 'ai_mult'];

export async function ensureBoardGameTable(pool: Pool) {
  if (ensured.has(pool)) return;
  const inflight = ensuring.get(pool);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      const r = await pool.query(
        `SELECT
          EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'web_board_games')
          AND
          (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'web_board_games' AND column_name = ANY($1::text[])) = $2
        AS ready`,
        [BOARD_GAME_COLUMNS, BOARD_GAME_COLUMNS.length]
      );
      if (r.rows[0]?.ready === true) {
        ensured.add(pool);
        return;
      }
    } catch {}

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS web_board_games (
            id TEXT PRIMARY KEY,
            guild_id BIGINT NOT NULL,
            game TEXT NOT NULL,
            mode TEXT NOT NULL,
            status TEXT NOT NULL,
            first_id BIGINT,
            second_id BIGINT,
            inviter_id BIGINT,
            ai_level INTEGER DEFAULT 1,
            bet BIGINT DEFAULT 0,
            state JSONB NOT NULL,
            history JSONB NOT NULL DEFAULT '[]'::jsonb,
            last_move JSONB,
            notes JSONB,
            winner INTEGER,
            reason TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
        await pool.query('CREATE INDEX IF NOT EXISTS idx_web_board_games_guild ON web_board_games (guild_id, status)');
        // 精算の内容（誰がいくら賭けて、いくら受け取り、所持金がいくらになったか）
        await pool.query('ALTER TABLE web_board_games ADD COLUMN IF NOT EXISTS settlement JSONB');
        // AI に勝ったときの倍率（対局開始時の設定で固定する）
        await pool.query('ALTER TABLE web_board_games ADD COLUMN IF NOT EXISTS ai_mult REAL');
        ensured.add(pool);
        return;
      } catch (e: any) {
        if ((e?.code === '23505' || e?.code === '40P01') && attempt < 2) {
          await new Promise<void>((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
          continue;
        }
        throw e;
      }
    }
  })().finally(() => {
    ensuring.delete(pool);
  });
  ensuring.set(pool, p);
  return p;
}

interface Row {
  id: string;
  guild_id: string;
  game: BoardGame;
  mode: 'ai' | 'pvp';
  status: 'invited' | 'active' | 'finished' | 'declined' | 'cancelled';
  first_id: string | null;
  second_id: string | null;
  inviter_id: string | null;
  ai_level: number;
  ai_mult: number | null;
  bet: string;
  state: any;
  history: string[];
  last_move: any;
  notes: string[] | null;
  winner: number | null;
  reason: string | null;
  settlement: Record<string, { bet: number; payout: number; balance: number }> | null;
  updated_at: string;
  created_at: string;
}

const COLS = `id, guild_id::text AS guild_id, game, mode, status, first_id::text AS first_id, second_id::text AS second_id,
  inviter_id::text AS inviter_id, ai_level, ai_mult, bet::text AS bet, state, history, last_move, notes, winner, reason, settlement,
  updated_at, created_at`;

// ---------------- 名前（表示用。少しの間覚えておく） ----------------

const nameCache = new Map<string, { at: number; name: string; avatar: string }>();
async function memberInfo(guildId: string, userId: string | null) {
  if (!userId) return null;
  const key = `${guildId}:${userId}`;
  const hit = nameCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return { id: userId, name: hit.name, avatar_url: hit.avatar };
  try {
    const m = await fetchGuildMemberCached(guildId, userId);
    const v = { at: Date.now(), name: memberDisplayName(m), avatar: memberAvatarUrl(guildId, m) };
    nameCache.set(key, v);
    return { id: userId, name: v.name, avatar_url: v.avatar };
  } catch {
    return { id: userId, name: `ID: ${userId}`, avatar_url: '' };
  }
}

// ---------------- 精算 ----------------

/** winner: 1 / 2 / 0 = 引き分け（Bot の end_game と同じ賭け・戦績） */
async function settle(client: PoolClient, row: Row, winner: 0 | 1 | 2, reason: string) {
  const bet = Number(row.bet) || 0;
  const players = [row.first_id, row.mode === 'ai' ? null : row.second_id];
  const settlement: NonNullable<Row['settlement']> = {};
  for (let i = 0; i < 2; i++) {
    const uid = players[i];
    if (!uid) continue;
    const me = i + 1;
    const isDraw = winner === 0;
    const isWin = winner === me;
    // 勝ち: 対人戦は 2 倍（相手の賭け金をもらう）、AI 戦は設定の倍率。引き分けは返金
    const winMult = row.mode === 'ai' ? Number(row.ai_mult) || 2 : 2;
    const payout = bet > 0 ? (isWin ? Math.floor(bet * winMult) : isDraw ? bet : 0) : 0;
    const bal = await client.query(
      'UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance',
      [payout, row.guild_id, uid]
    );
    settlement[uid] = { bet, payout, balance: Number(bal.rows[0]?.balance) || 0 };
    const mode = row.mode === 'ai' ? 'ai' : 'pvp';
    await recordGameResult(client, {
      guildId: row.guild_id, userId: uid, game: row.game, isWin, isDraw, bet, payout,
      kind: `${mode}_${isDraw ? 'draws' : isWin ? 'wins' : 'losses'}`,
    });
  }
  // 送金履歴に「負けた人 → 勝った人」へ賭け金分を残す
  const firstId = row.first_id;
  const secondId = row.second_id;
  if (bet > 0 && row.mode === 'pvp' && winner !== 0 && firstId && secondId) {
    const winId = winner === 1 ? firstId : secondId;
    const loseId = winner === 1 ? secondId : firstId;
    await recordTransfer(client, { guildId: row.guild_id, senderId: loseId, receiverId: winId, amount: bet, source: row.game });
  }
  await client.query(
    `UPDATE web_board_games SET status = 'finished', winner = $2, reason = $3, settlement = $4::jsonb, updated_at = NOW() WHERE id = $1`,
    [row.id, winner, reason, JSON.stringify(settlement)]
  );
  row.status = 'finished';
  row.winner = winner;
  row.reason = reason;
  row.settlement = settlement;
}

// ---------------- 表示 ----------------

export async function gameView(row: Row, viewerId: string) {
  const eng = ENGINES[row.game];
  const you = row.first_id === viewerId ? 1 : row.second_id === viewerId ? 2 : 0;
  const active = row.status === 'active';
  const turn = eng.turn(row.state);
  const myTurn = active && you === turn && !(row.mode === 'ai' && turn === 2);
  const [first, second] = await Promise.all([memberInfo(row.guild_id, row.first_id), memberInfo(row.guild_id, row.second_id)]);
  return {
    id: row.id,
    game: row.game,
    mode: row.mode,
    status: row.status,
    ai_level: row.ai_level,
    ai_mult: row.mode === 'ai' && (Number(row.bet) || 0) > 0 ? Number(row.ai_mult) || 2 : null,
    bet: Number(row.bet) || 0,
    you,
    first,
    second,
    inviter_id: row.inviter_id,
    state: row.state,
    turn,
    my_turn: myTurn,
    legal: myTurn ? eng.legal(row.state) : [],
    history: row.history ?? [],
    last_move: row.last_move,
    notes: row.notes ?? [],
    winner: row.winner,
    reason: row.reason,
    // 自分の精算（賭けがあったときだけ）
    settlement: row.settlement?.[viewerId] && (Number(row.bet) || 0) > 0 ? row.settlement[viewerId] : null,
    updated_at: row.updated_at,
  };
}

// ---------------- 時間切れ ----------------

const EXPIRE_COOLDOWN_MS = 30_000;
let expireLastRun = new WeakMap<Pool, Map<string, number>>();
let expireInFlight = new WeakMap<Pool, Map<string, Promise<void>>>();

export function clearExpireGamesCooldown() {
  expireLastRun = new WeakMap();
  expireInFlight = new WeakMap();
}

/** 対人戦で長く指されていない対局・古い招待を片付ける */
export async function expireGames(pool: Pool, guildId: string) {
  const now = Date.now();
  const lastMap = expireLastRun.get(pool) ?? new Map<string, number>();
  expireLastRun.set(pool, lastMap);
  const lastAt = lastMap.get(guildId);
  if (lastAt !== undefined && now - lastAt < EXPIRE_COOLDOWN_MS) return;

  const flightMap = expireInFlight.get(pool) ?? new Map<string, Promise<void>>();
  expireInFlight.set(pool, flightMap);
  const existing = flightMap.get(guildId);
  if (existing) return existing;

  const p = (async () => {
    const stale = await pool.query(
      `SELECT id FROM web_board_games WHERE guild_id = $1 AND (
         (status = 'active' AND mode = 'pvp' AND updated_at < NOW() - make_interval(mins => $2)) OR
         (status = 'invited' AND updated_at < NOW() - make_interval(mins => $3)))`,
      [guildId, IDLE_LIMIT_MIN, INVITE_LIMIT_MIN]
    );
    for (const { id } of stale.rows) {
      try {
        await withTransaction(pool, async (client) => {
          const r = await client.query(`SELECT ${COLS} FROM web_board_games WHERE id = $1 FOR UPDATE`, [id]);
          const row: Row | undefined = r.rows[0];
          if (!row) return;
          if (row.status === 'invited') {
            await client.query(`UPDATE web_board_games SET status = 'cancelled', reason = '期限切れ', updated_at = NOW() WHERE id = $1`, [id]);
          } else if (row.status === 'active') {
            const loser = ENGINES[row.game].turn(row.state);
            await settle(client, row, loser === 1 ? 2 : 1, '時間切れ');
          }
        });
      } catch (e) {
        console.error('expireGames failed:', e);
      }
    }
    lastMap.set(guildId, Date.now());
  })().finally(() => {
    flightMap.delete(guildId);
  });
  flightMap.set(guildId, p);
  return p;
}

// ---------------- 一覧・作成 ----------------

export async function listGames(pool: Pool, guildId: string, userId: string) {
  const res = await pool.query(
    `SELECT ${COLS} FROM web_board_games
      WHERE guild_id = $1 AND (first_id = $2 OR second_id = $2 OR inviter_id = $2)
        AND (status IN ('active', 'invited') OR (status = 'finished' AND updated_at > NOW() - INTERVAL '1 day'))
      ORDER BY (status = 'finished'), updated_at DESC LIMIT 20`,
    [guildId, userId]
  );
  return Promise.all(res.rows.map((r: Row) => gameView(r, userId)));
}

async function takeBet(client: PoolClient, guildId: string, userId: string, bet: number, who: string) {
  if (bet <= 0) return;
  await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
  const r = await client.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2 FOR UPDATE', [guildId, userId]);
  if ((Number(r.rows[0]?.balance) || 0) < bet) throw new CasinoError(`${who}の残高が足りません`);
  await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3', [bet, guildId, userId]);
}

export async function createAiGame(pool: Pool, s: BoardGameSettings, guildId: string, userId: string, game: BoardGame, level: unknown, betRaw: unknown) {
  const lv = Number(level);
  if (!Number.isInteger(lv) || lv < 1 || lv > AI_MAX_LEVEL) throw new CasinoError('AIの強さを選んでください');
  let bet = 0;
  if (s.bet[game].enabled && betRaw !== undefined && betRaw !== null && betRaw !== '' && Number(betRaw) !== 0) {
    if (lv < AI_BET_MIN_LEVEL) throw new CasinoError(`AI対戦で賭けられるのはレベル${AI_BET_MIN_LEVEL}以上です`);
    bet = Number(betRaw);
    if (!Number.isSafeInteger(bet) || bet < 1) throw new CasinoError('賭け金は1以上の整数で入力してください');
    const maxBet = s.bet[game].aiMaxBet[lv] ?? 0;
    if (maxBet > 0 && bet > maxBet) throw new CasinoError(`レベル${lv}の賭け金の上限は ${maxBet.toLocaleString()} ${s.currencyName} です`);
  }
  const aiMult = bet > 0 ? s.bet[game].aiMult[lv] ?? 2 : null;
  const id = randomUUID();
  const row = await withTransaction(pool, async (client) => {
    const active = await client.query(
      `SELECT 1 FROM web_board_games WHERE guild_id = $1 AND game = $2 AND mode = 'ai' AND status = 'active' AND first_id = $3`,
      [guildId, game, userId]
    );
    if (active.rows.length) throw new CasinoError(`${BOARD_GAME_LABEL[game]}のAI対戦が進行中です。先に終わらせてください`);
    await takeBet(client, guildId, userId, bet, 'あなた');
    const r = await client.query(
      `INSERT INTO web_board_games (id, guild_id, game, mode, status, first_id, inviter_id, ai_level, ai_mult, bet, state)
       VALUES ($1, $2, $3, 'ai', 'active', $4, $4, $5, $6, $7, $8::jsonb) RETURNING ${COLS}`,
      [id, guildId, game, userId, lv, aiMult, bet, JSON.stringify(ENGINES[game].init())]
    );
    return r.rows[0] as Row;
  });
  return gameView(row, userId);
}

export async function createInvite(pool: Pool, s: BoardGameSettings, guildId: string, userId: string, game: BoardGame, opponentId: unknown, betRaw?: unknown) {
  if (typeof opponentId !== 'string' || !/^\d{15,25}$/.test(opponentId)) throw new CasinoError('対戦相手を選んでください');
  if (opponentId === userId) throw new CasinoError('自分自身とは対戦できません');
  let opp: DiscordGuildMember;
  try {
    opp = await botRequest<DiscordGuildMember>(`/guilds/${guildId}/members/${opponentId}`);
  } catch {
    throw new CasinoError('相手がこのサーバーにいません', 404);
  }
  if (opp.user.bot) throw new CasinoError('Botとは対戦できません。AI対戦を選んでください');
  // 賭けがONなら、申し込む人が金額を決める
  let bet = 0;
  if (s.bet[game].enabled) {
    // 申し込む人が決めた金額（空欄・0 は賭けなし）。受けた人も同じ額を賭ける
    bet = betRaw === undefined || betRaw === null || betRaw === '' ? 0 : Number(betRaw);
    if (!Number.isSafeInteger(bet) || bet < 0) throw new CasinoError('賭け金は0以上の整数で入力してください');
  }
  if (bet > 0) {
    const bal = await pool.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
    if ((Number(bal.rows[0]?.balance) || 0) < bet) throw new CasinoError('残高が足りません');
  }
  const id = randomUUID();
  const row = await withTransaction(pool, async (client) => {
    const dup = await client.query(
      `SELECT 1 FROM web_board_games WHERE guild_id = $1 AND game = $2 AND status IN ('invited', 'active') AND mode = 'pvp'
         AND ((first_id = $3 AND second_id = $4) OR (first_id = $4 AND second_id = $3))`,
      [guildId, game, userId, opponentId]
    );
    if (dup.rows.length) throw new CasinoError('この相手とはすでに招待中か対局中です');
    // 先手（黒石・白・先手）はランダム
    const [first, second] = Math.random() < 0.5 ? [userId, opponentId] : [opponentId, userId];
    const r = await client.query(
      `INSERT INTO web_board_games (id, guild_id, game, mode, status, first_id, second_id, inviter_id, bet, state)
       VALUES ($1, $2, $3, 'pvp', 'invited', $4, $5, $6, $7, $8::jsonb) RETURNING ${COLS}`,
      [id, guildId, game, first, second, userId, bet, JSON.stringify(ENGINES[game].init())]
    );
    return r.rows[0] as Row;
  });
  await notifyInvite(pool, s, guildId, userId, opponentId, game, bet, id);
  return gameView(row, userId);
}

// ---------------- 招待の通知・アクティビティ連携 ----------------

/** 相手にDMで知らせ、相手が通話中ならその通話のチャットにも出す。「アクティビティで参加」ボタンを押すとアクティビティが起動する */
async function notifyInvite(pool: Pool, s: BoardGameSettings, guildId: string, fromId: string, toId: string, game: BoardGame, bet: number, gameId: string) {
  const me = await memberInfo(guildId, fromId);
  const text = `🎮 **${me?.name ?? 'メンバー'}** さんから **${BOARD_GAME_LABEL[game]}** の対局の申し込みが届きました！${
    bet ? `（賭け金 ${bet.toLocaleString()} ${s.currencyName}）` : ''
  }\n下のボタンでアクティビティが開き、そのまま対局に参加できます（${INVITE_LIMIT_MIN}分以内）。`;
  const components = [
    { type: 1, components: [{ type: 2, style: 3, label: 'アクティビティで参加', emoji: { name: '🎮' }, custom_id: `bgjoin:${guildId}:${gameId}` }] },
  ];
  try {
    const dm = await botRequest<{ id: string }>('/users/@me/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient_id: toId }),
    });
    await botRequest(`/channels/${dm.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, components, allowed_mentions: { parse: [] } }),
    });
  } catch (e) {
    console.error('board game invite DM failed:', e);
  }
  // 相手が通話中なら、その通話のチャットにも（押すとその通話でアクティビティが起動する）
  try {
    const vc = await pool.query('SELECT channel_id::text AS channel_id FROM voice_presence WHERE guild_id = $1 AND user_id = $2', [guildId, toId]);
    const channelId = vc.rows[0]?.channel_id;
    if (channelId) {
      await botRequest(`/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `<@${toId}> ${text}`, components, allowed_mentions: { users: [toId] } }),
      });
    }
  } catch (e: any) {
    if (e?.code !== '42P01') console.error('board game invite VC post failed:', e);
  }
}

/** 同じ通話にいる人（Bot が記録している voice_presence から。自分とBotは除く） */
export async function voicePeers(pool: Pool, guildId: string, channelId: string, me: string) {
  if (!/^\d{15,25}$/.test(channelId)) return [];
  try {
    const res = await pool.query(
      'SELECT user_id::text AS user_id FROM voice_presence WHERE guild_id = $1 AND channel_id = $2 AND user_id <> $3 ORDER BY updated_at LIMIT 20',
      [guildId, channelId, me]
    );
    return (await Promise.all(res.rows.map((r) => memberInfo(guildId, r.user_id)))).filter(Boolean);
  } catch (e: any) {
    if (e?.code === '42P01') return [];
    throw e;
  }
}

/** 「アクティビティで参加」を押してから5分以内なら、その対局のIDを返す（1回だけ） */
export async function consumeJoinIntent(pool: Pool, guildId: string, userId: string): Promise<string | null> {
  try {
    const res = await pool.query(
      `DELETE FROM activity_join_intents WHERE guild_id = $1 AND user_id = $2 RETURNING game_id, created_at > NOW() - INTERVAL '5 minutes' AS fresh`,
      [guildId, userId]
    );
    const row = res.rows[0];
    return row?.fresh ? String(row.game_id) : null;
  } catch (e: any) {
    if (e?.code === '42P01') return null;
    throw e;
  }
}

// ---------------- 1局の操作 ----------------

export async function getGame(pool: Pool, guildId: string, userId: string, id: string) {
  const r = await pool.query(`SELECT ${COLS} FROM web_board_games WHERE id = $1 AND guild_id = $2`, [id, guildId]);
  const row: Row | undefined = r.rows[0];
  if (!row || (row.first_id !== userId && row.second_id !== userId)) throw new CasinoError('対局が見つかりません', 404);
  return gameView(row, userId);
}

export async function gameAction(pool: Pool, guildId: string, userId: string, id: string, body: any) {
  const action = body?.action;
  const out = await withTransaction(pool, async (client) => {
    const r = await client.query(`SELECT ${COLS} FROM web_board_games WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [id, guildId]);
    const row: Row | undefined = r.rows[0];
    if (!row || (row.first_id !== userId && row.second_id !== userId)) throw new CasinoError('対局が見つかりません', 404);
    const eng = ENGINES[row.game];
    const me = row.first_id === userId ? 1 : 2;
    const bet = Number(row.bet) || 0;

    if (action === 'accept' || action === 'decline' || action === 'cancel') {
      if (row.status !== 'invited') throw new CasinoError('この招待はもう終わっています', 409);
      if (action === 'accept') {
        if (row.inviter_id === userId) throw new CasinoError('自分が送った招待は受けられません');
        await takeBet(client, guildId, row.inviter_id!, bet, '招待した人');
        await takeBet(client, guildId, userId, bet, 'あなた');
        await client.query(`UPDATE web_board_games SET status = 'active', updated_at = NOW() WHERE id = $1`, [id]);
        row.status = 'active';
      } else {
        await client.query(`UPDATE web_board_games SET status = $2, reason = $3, updated_at = NOW() WHERE id = $1`, [
          id,
          action === 'cancel' ? 'cancelled' : 'declined',
          action === 'cancel' ? '取り消し' : '断られました',
        ]);
        row.status = action === 'cancel' ? 'cancelled' : 'declined';
      }
      return row;
    }

    if (row.status !== 'active') throw new CasinoError('この対局は終わっています', 409);
    if (action === 'resign') {
      await settle(client, row, me === 1 ? 2 : 1, '投了');
      return row;
    }
    if (action !== 'move') throw new CasinoError('操作が不正です');
    if (eng.turn(row.state) !== me || (row.mode === 'ai' && me !== 1)) throw new CasinoError('今はあなたの番ではありません', 409);
    const wire = String(body?.move ?? '');

    const history = [...(row.history ?? [])];
    let state = row.state;
    let last: any = null;
    let notes: string[] = [];
    const play = (w: string, strict = false) => {
      const res = eng.apply(state, w);
      if (!res) {
        if (strict) throw new CasinoError('その手は指せません', 400);
        return false;
      }
      state = res.state;
      history.push(res.text);
      last = res.last;
      notes = [...notes, ...(res.notes ?? [])];
      return true;
    };
    play(wire, true);
    let result = eng.result(state);
    // AI の番なら続けて指す（オセロでこちらがパスのときは AI が何手か続く）
    while (!result && row.mode === 'ai' && eng.turn(state) === 2) {
      const mv = eng.ai(state, row.ai_level);
      if (!mv) break;
      notes = [];
      play(mv);
      result = eng.result(state);
    }
    row.state = state;
    row.history = history;
    row.last_move = last;
    row.notes = notes;
    await client.query(
      `UPDATE web_board_games SET state = $2::jsonb, history = $3::jsonb, last_move = $4::jsonb, notes = $5::jsonb, updated_at = NOW() WHERE id = $1`,
      [id, JSON.stringify(state), JSON.stringify(history), JSON.stringify(last), JSON.stringify(notes)]
    );
    if (result) await settle(client, row, result.winner, result.reason);
    return row;
  });
  return gameView(out, userId);
}
