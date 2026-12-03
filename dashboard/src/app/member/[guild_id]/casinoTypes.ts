/** カジノ画面で使う型と、表示・待ち時間の小さな関数 */
import type { HlView } from './HighLow';


/** GET /api/member/guilds/[guild_id]/casino の中身 */
export interface CasinoInfo {
  currency_name: string;
  games: { key: GameKey; label: string }[];
  limits: { max_bet: number; max_plays: number; daily_limit: number; tax_rate: number };
  status: { balance: number; plays_today: number; bet_today: number };
  multipliers: {
    coinflip: number;
    slot: { seven: number; star: number; three: number; two: number };
    roulette: { two: number; three: number; number: number };
    blackjack: { normal: number; bj: number };
    horse: { tan: number; fuku: number };
    highlow?: { mul: number; max_streak: number; muls?: number[] };
  };
  horses: { num: number; name: string; emoji: string }[];
  active_blackjack: BjView | null;
  active_highlow?: HlView | null;
}
export type GameKey = 'coinflip' | 'slot' | 'roulette' | 'blackjack' | 'chinchiro' | 'horse' | 'highlow';

export interface Card { suit: string; value: string }
export interface BjView {
  id: string | null;
  bet: number;
  finished: boolean;
  outcome?: string;
  payout?: number;
  tax?: number;
  player: Card[];
  player_score: number;
  dealer: (Card | null)[];
  dealer_score: number;
}

export const GAME_ICON: Record<GameKey, string> = {
  coinflip: '🪙', slot: '🎰', roulette: '🎡', blackjack: '🃏', chinchiro: '🎲', horse: '🏇', highlow: '🔼',
};
export const fmt = (n: number) => n.toLocaleString('ja-JP');
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export interface Outcome { tone: 'win' | 'lose' | 'draw'; title: string; detail: string }

export interface GameStat {
  plays: number; wins: number; losses: number; draws: number;
  total_bet: number; total_payout: number; net_profit: number; max_win: number;
  extra: Record<string, number>;
}
