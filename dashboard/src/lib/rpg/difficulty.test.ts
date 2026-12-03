import { describe, expect, it } from 'vitest';
import { nextChallenge, strengthScale } from './difficulty';
import { EMPTY_ALLOC } from './stats';

describe('強さに合わせた難しさ', () => {
  it('上乗せが無ければ 1', () => expect(strengthScale({ maxhp: 40, atk: 10, mag: 10, def: 8 }, EMPTY_ALLOC)).toBe(1));
  it('上乗せが大きいほど大きい', () => {
    expect(strengthScale({ maxhp: 40, atk: 10, mag: 10, def: 8 }, { hp: 40, atk: 10, mag: 10, def: 8 })).toBeCloseTo(2);
  });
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
