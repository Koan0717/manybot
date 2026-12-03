import { describe, expect, it } from 'vitest';
import { enemyScales, nextChallenge } from './difficulty';
import { EMPTY_ALLOC } from './stats';

describe('強さに合わせた難しさ', () => {
  it('楽勝3回で挑戦度+1、負けると-1', () => {
    const easy = { result: 'win', turns: 2, hpLostRatio: 0.05 } as const;
    let s = { challenge: 0, streak: 0 };
    s = nextChallenge(s, easy);
    s = nextChallenge(s, easy);
    expect(s).toEqual({ challenge: 0, streak: 2 });
    s = nextChallenge(s, easy);
    expect(s).toEqual({ challenge: 1, streak: 0 });
    expect(nextChallenge(s, { result: 'lose', turns: 5, hpLostRatio: 1 })).toEqual({ challenge: 0, streak: 0 });
    expect(nextChallenge({ challenge: 0, streak: 0 }, { result: 'lose', turns: 5, hpLostRatio: 1 }).challenge).toBe(0);
    expect(nextChallenge({ challenge: 5, streak: 2 }, easy).challenge).toBe(5);
  });
});

describe('強さに合わせた敵の倍率（能力ごと）', () => {
  const base = { maxhp: 56, atk: 10, mag: 10, def: 8 };
  it('上乗せが無ければ全部 1', () => expect(enemyScales(base, EMPTY_ALLOC)).toEqual({ hp: 1, atk: 1 }));
  it('体力だけに振ると、敵のHPは変わらず攻撃が少し上がる（勝てなくならない）', () => {
    const s = enemyScales(base, { hp: 435, atk: 0, mag: 0, def: 0 });
    expect(s.hp).toBe(1);
    expect(s.atk).toBeGreaterThan(1);
    // 生き残れるターンの伸び（HP の倍率）より、敵の攻撃の伸びが小さい
    expect(s.atk).toBeLessThan((56 + 435) / 56);
  });
  it('攻撃・魔力に振ると、敵のHPが同じだけ増え、攻撃は変わらない', () => {
    const s = enemyScales(base, { hp: 0, atk: 10, mag: 10, def: 0 });
    expect(s.hp).toBeCloseTo(2);
    expect(s.atk).toBe(1);
  });
});

describe('挑戦度は苦戦が続いても下がる', () => {
  const hard = { result: 'win', turns: 6, hpLostRatio: 0.6 } as const;
  it('苦戦の勝ちが2回続くと1段下がる', () => {
    let s = { challenge: 2, streak: 0 };
    s = nextChallenge(s, hard);
    expect(s.challenge).toBe(2);
    s = nextChallenge(s, hard);
    expect(s).toEqual({ challenge: 1, streak: 0 });
  });
  it('楽勝と苦戦が交互なら変わらない', () => {
    let s = { challenge: 2, streak: 0 };
    for (let i = 0; i < 4; i++) s = nextChallenge(nextChallenge(s, hard), { result: 'win', turns: 2, hpLostRatio: 0.05 });
    expect(s.challenge).toBe(2);
  });
});
