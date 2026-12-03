import { describe, expect, it } from 'vitest';
import { jobBonus, jobDropLimit, jobFeePct, jobHealRate, jobOptions, jobRecipeInputs, resolveJob, sanitizeJobRoles, suggestJob } from './jobs';
import type { RpgRecipe } from './crafting';

describe('ロール名から職業の案', () => {
  it.each([
    ['職人', 'smith'],
    ['パティシエ', 'smith'],
    ['焼印係', 'smith'],
    ['司祭', 'priest'],
    ['店長', 'merchant'],
    ['店員', 'merchant'],
    ['商人ギルド', 'merchant'],
    ['キャスト', 'bard'],
    ['騎士団', 'swordsman'],
    ['剣士', 'swordsman'],
    ['魔法使い', 'mage'],
  ])('%s → %s', (name, job) => expect(suggestJob(name)).toBe(job));
  it('当たらなければ null', () => {
    expect(suggestJob('@everyone')).toBeNull();
    expect(suggestJob('本メンバー')).toBeNull();
  });
});

describe('職業の決め方', () => {
  const map = { '111': 'smith', '222': 'priest' } as const;
  it('当たる職業の一覧（重複なし）、無ければ学生', () => {
    expect(jobOptions(['111', '222', '111', '999'], map)).toEqual(['smith', 'priest']);
    expect(jobOptions(['999'], map)).toEqual(['student']);
  });
  it('選んだものが一覧にあればそれ、無ければ最初', () => {
    expect(resolveJob(['smith', 'priest'], 'priest')).toBe('priest');
    expect(resolveJob(['smith', 'priest'], 'mage')).toBe('smith');
    expect(resolveJob(['smith'], null)).toBe('smith');
  });
  it('設定の検査: ロールIDと知っている職業だけ', () => {
    expect(sanitizeJobRoles({ '123456789012345678': 'mage', abc: 'mage', '223456789012345678': 'king', '323456789012345678': 'student' })).toEqual({
      '123456789012345678': 'mage',
      '323456789012345678': 'student',
    });
    expect(sanitizeJobRoles(null)).toEqual({});
  });
});

describe('職業の効果（控えめ）', () => {
  const r = (inputs: [string, number][]): RpgRecipe => ({
    id: 'x',
    output: { item_id: 'o', qty: 1 },
    inputs: inputs.map(([item_id, qty]) => ({ item_id, qty })),
    cost: 0,
    min_rank: 'none',
    is_active: true,
    sort: 0,
  });
  it('剣士は攻撃+3、ほかは 0', () => {
    expect(jobBonus('swordsman')).toEqual({ hp: 0, atk: 3, mag: 0, def: 0 });
    expect(jobBonus('mage')).toEqual({ hp: 0, atk: 0, mag: 0, def: 0 });
  });
  it('僧侶は回復 ×1.15', () => {
    expect(jobHealRate('priest')).toBe(1.15);
    expect(jobHealRate('student')).toBe(1);
  });
  it('鍛冶師は武器・防具、魔導士は魔導書のレシピの素材が ×0.8（切り上げ、最低1）', () => {
    const rec = r([
      ['iron_ore', 4],
      ['oak_wood', 1],
      ['herb', 5],
    ]);
    expect(jobRecipeInputs(rec, 'weapon', 'smith').map((i) => i.qty)).toEqual([4, 1, 4]);
    expect(jobRecipeInputs(rec, 'armor', 'smith').map((i) => i.qty)).toEqual([4, 1, 4]);
    expect(jobRecipeInputs(rec, 'tome', 'smith').map((i) => i.qty)).toEqual([4, 1, 5]);
    expect(jobRecipeInputs(rec, 'tome', 'mage').map((i) => i.qty)).toEqual([4, 1, 4]);
    expect(jobRecipeInputs(r([['a', 10]]), 'weapon', 'smith')[0].qty).toBe(8);
  });
  it('吟遊詩人は1日の素材 +10（0 で止めているときは 0 のまま）・商人は手数料半分（切り捨て）', () => {
    expect(jobDropLimit(30, 'bard')).toBe(40);
    expect(jobDropLimit(0, 'bard')).toBe(0);
    expect(jobDropLimit(30, 'smith')).toBe(30);
    expect(jobFeePct(5, 'merchant')).toBe(2);
    expect(jobFeePct(5, 'bard')).toBe(5);
  });
});
