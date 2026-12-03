import { describe, expect, it } from 'vitest';
import { allocBonus, availablePoints, planAllocChange, sanitizeAlloc } from './stats';

describe('VCポイント', () => {
  it('もらえるポイントは (VCレベル-1)×1レベルあたり', () => {
    expect(availablePoints(1, 3)).toBe(0);
    expect(availablePoints(11, 3)).toBe(30);
    expect(availablePoints(NaN as any, 3)).toBe(0);
  });
  it('おかしな振り分けは null', () => {
    expect(sanitizeAlloc({ hp: -1, atk: 0, mag: 0, def: 0 })).toBeNull();
    expect(sanitizeAlloc({ hp: 1.5, atk: 0, mag: 0, def: 0 })).toBeNull();
    expect(sanitizeAlloc({ hp: '3', atk: 0, mag: 0, def: 0 })).toBeNull();
    expect(sanitizeAlloc('x')).toBeNull();
    expect(sanitizeAlloc({ hp: 2, atk: 1, extra: 9 })).toEqual({ hp: 2, atk: 1, mag: 0, def: 0 });
  });
  it('足すだけなら無料、減らすと振り直しの値段', () => {
    const cur = { hp: 2, atk: 1, mag: 0, def: 0 };
    expect(planAllocChange(cur, { hp: 3, atk: 1, mag: 1, def: 0 }, 6, 1000)).toEqual({ ok: true, cost: 0 });
    expect(planAllocChange(cur, { hp: 0, atk: 3, mag: 0, def: 0 }, 6, 1000)).toEqual({ ok: true, cost: 1000 });
    expect(planAllocChange(cur, { hp: 5, atk: 2, mag: 0, def: 0 }, 6, 1000).ok).toBe(false);
  });
  it('上乗せは ポイント×上がり幅', () => {
    expect(allocBonus({ hp: 2, atk: 1, mag: 0, def: 3 }, { hp: 5, atk: 1, mag: 1, def: 1 })).toEqual({ hp: 10, atk: 1, mag: 0, def: 3 });
  });
});
