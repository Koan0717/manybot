/**
 * 強さに合わせたストーリーの難しさ。
 * - 強さに合わせる: VC ポイントなどの上乗せぶんだけ敵を強くする
 * - 挑戦度: 楽勝が続くと上がり、負けると下がる。難しいほどごほうびも増える
 */
import type { RpgAlloc } from './stats';

export const MAX_CHALLENGE = 5;

/** 上乗せ前と後の強さの比（1 以上） */
export function strengthScale(base: { maxhp: number; atk: number; mag: number; def: number }, bonus: RpgAlloc): number {
  const ratio = (b: number, add: number) => (b > 0 ? (b + Math.max(0, add)) / b : 1);
  const r = (ratio(base.maxhp, bonus.hp) + ratio(base.atk + base.mag, bonus.atk + bonus.mag) + ratio(base.def, bonus.def)) / 3;
  return Math.max(1, r);
}

export interface ChallengeState {
  challenge: number;
  streak: number;
}

export interface BattleOutcome {
  result: 'win' | 'lose' | 'escape';
  turns: number;
  hpLostRatio: number;
}

/** 楽勝 = 3ターン以内に勝ち、減ったHPが15%未満 */
const isEasyWin = (o: BattleOutcome) => o.result === 'win' && o.turns <= 3 && o.hpLostRatio < 0.15;

export function nextChallenge(s: ChallengeState, o: BattleOutcome): ChallengeState {
  if (o.result === 'escape') return { ...s };
  if (o.result === 'lose') return { challenge: Math.max(0, s.challenge - 1), streak: 0 };
  if (!isEasyWin(o)) return { challenge: s.challenge, streak: 0 };
  const streak = s.streak + 1;
  if (streak >= 3) return { challenge: Math.min(MAX_CHALLENGE, s.challenge + 1), streak: 0 };
  return { challenge: s.challenge, streak };
}

export const challengeEnemyRate = (challenge: number) => 1 + 0.15 * challenge;
export const challengeRewardRate = (challenge: number) => 1 + 0.1 * challenge;
