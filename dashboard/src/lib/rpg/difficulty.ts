/**
 * 強さに合わせたストーリーの難しさ。
 * - 強さに合わせる: VC ポイントなどで伸ばした能力に向き合う敵の能力を上げる
 * - 挑戦度: 楽勝が続くと上がり、負けると下がる。難しいほどごほうびも増える
 */
import type { RpgAlloc } from './stats';

export const MAX_CHALLENGE = 5;

/**
 * 敵の能力ごとの倍率。プレイヤーが伸ばした能力に向き合う敵の能力だけを上げる。
 * - 敵の HP: プレイヤーの攻撃力・魔力の伸び（倒すまでのターン数が変わらない）
 * - 敵の攻撃: プレイヤーの体力・防御力の伸びの平方根（耐えられるターンは伸びたまま。強くなったぶんは少し楽になる）
 * どれか1つに全部振っても、上乗せが無いときより勝ちにくくはならない。
 */
export function enemyScales(base: { maxhp: number; atk: number; mag: number; def: number }, bonus: RpgAlloc): { hp: number; atk: number } {
  const ratio = (b: number, add: number) => (b > 0 ? (b + Math.max(0, add)) / b : 1);
  const offense = ratio(base.atk + base.mag, bonus.atk + bonus.mag);
  const survive = ratio(base.maxhp, bonus.hp) * ratio(base.def, bonus.def);
  return { hp: offense, atk: Math.sqrt(survive) };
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
/** 苦戦 = 勝ったが HP を半分以上減らされた */
const isHardWin = (o: BattleOutcome) => o.result === 'win' && o.hpLostRatio >= 0.5;

/**
 * 戦いぶりで挑戦度を変える。streak は 正 = 楽勝の連続、負 = 苦戦の連続。
 * 楽勝3連続で1段上げ、負けるか苦戦2連続で1段下げる。
 */
export function nextChallenge(s: ChallengeState, o: BattleOutcome): ChallengeState {
  if (o.result === 'escape') return { ...s };
  if (o.result === 'lose') return { challenge: Math.max(0, s.challenge - 1), streak: 0 };
  if (isEasyWin(o)) {
    const streak = Math.max(0, s.streak) + 1;
    if (streak >= 3) return { challenge: Math.min(MAX_CHALLENGE, s.challenge + 1), streak: 0 };
    return { challenge: s.challenge, streak };
  }
  if (isHardWin(o)) {
    const streak = Math.min(0, s.streak) - 1;
    if (streak <= -2) return { challenge: Math.max(0, s.challenge - 1), streak: 0 };
    return { challenge: s.challenge, streak };
  }
  return { challenge: s.challenge, streak: 0 };
}

export const challengeEnemyRate = (challenge: number) => 1 + 0.15 * challenge;
export const challengeRewardRate = (challenge: number) => 1 + 0.1 * challenge;

/**
 * 高レベル（既定: Lv16〜）向けのゆるやかな敵補正と報酬補正。
 * Lv1〜baseLv では常に 1.0 で、レベル上昇に対して平方根で緩やかに上がり上限で止まるため、
 * 高レベルほど有利な前提を保ちつつ少しだけ歯ごたえと報酬が増える。
 */
export function levelEnemyScales(playerLv: number, baseLv = 15): { hp: number; atk: number; def: number; reward: number } {
  const excess = Math.max(0, Math.floor(playerLv) - baseLv);
  if (excess <= 0) return { hp: 1, atk: 1, def: 1, reward: 1 };
  const root = Math.sqrt(excess);
  return {
    hp: Math.min(2.0, 1 + 0.065 * root),
    atk: Math.min(1.5, 1 + 0.035 * root),
    def: Math.min(1.35, 1 + 0.025 * root),
    reward: Math.min(1.5, 1 + 0.035 * root),
  };
}
