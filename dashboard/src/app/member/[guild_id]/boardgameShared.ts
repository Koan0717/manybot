/** メンバー画面のボードゲーム（オセロ・チェス・将棋）で使う型・表示用の定義・通信 */
import { memberFetch } from '@/lib/memberClient';
import { PokerInfo, PokerView } from './Poker';

export type GameKey = 'othello' | 'chess' | 'shogi';

export interface Player { id: string; name: string; avatar_url: string }
export interface BoardGameView {
  id: string;
  game: GameKey;
  mode: 'ai' | 'pvp';
  status: 'invited' | 'active' | 'finished' | 'declined' | 'cancelled';
  ai_level: number;
  bet: number;
  you: 0 | 1 | 2;
  first: Player | null;
  second: Player | null;
  inviter_id: string | null;
  state: any;
  turn: 1 | 2;
  my_turn: boolean;
  legal: string[];
  history: string[];
  last_move: any;
  notes: string[];
  winner: number | null;
  reason: string | null;
  /** 自分の精算（賭けがあった対局だけ）: 賭けた額・受け取った額・精算後の所持金 */
  settlement?: { bet: number; payout: number; balance: number } | null;
}
/** GET /api/member/guilds/[guild_id]/boardgames の中身（enabled: true のとき） */
export interface GamesInfo {
  enabled: true;
  currency_name: string;
  /** ai_mult: AI に勝ったときの倍率（キーはレベル。賭けられるのはレベル AI_BET_MIN_LEVEL 以上） */
  /** ai_max_bet: AI対戦の賭け金上限（キーはレベル。0 は上限なし） */
  games: { key: GameKey; label: string; bet_enabled: boolean; ai_mult?: Record<string, number>; ai_max_bet?: Record<string, number> }[];
  mine: BoardGameView[];
  /** アクティビティを通話で開いているとき、その通話にいる人 */
  voice_peers?: Player[];
  /** ポーカー（AI対戦）。Webアクティビティ設定でONのとき（または対戦の途中のとき） */
  poker?: { info: PokerInfo; active: PokerView | null; balance: number } | null;
}

export const GAME_META: Record<GameKey, { icon: string; label: string; sides: [string, string]; color: string }> = {
  othello: { icon: '⚫', label: 'オセロ', sides: ['⚫ 黒', '⚪ 白'], color: 'from-emerald-700/40 to-emerald-950/40 border-emerald-700/60' },
  chess: { icon: '♟️', label: 'チェス', sides: ['⚪ 白', '⚫ 黒'], color: 'from-amber-700/40 to-stone-900/40 border-amber-700/60' },
  shogi: { icon: '☗', label: '将棋', sides: ['☗ 先手', '☖ 後手'], color: 'from-orange-700/40 to-amber-950/40 border-orange-700/60' },
};
export const LEVELS = ['簡単', '普通', '中級', '難しい', '最難関', '超難関'];
/** AI対戦で賭けられる最低レベル（lib/boardgames/web.ts と同じ） */
export const AI_BET_MIN_LEVEL = 4;
export const fmt = (n: number) => n.toLocaleString('ja-JP');

export async function api(path: string, body?: object) {
  const res = await memberFetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || 'エラーが発生しました');
  return data;
}
