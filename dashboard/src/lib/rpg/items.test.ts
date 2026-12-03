import { describe, expect, it } from 'vitest';
import { BASE_ITEM_DEFS, gearBonus, rankAtLeast, rankOf, sanitizeItemDef, sanitizeRewardSpec } from './items';
import { EMPTY_ALLOC } from './stats';

describe('品物の定義', () => {
  it('BASE_ITEM_DEFS はすべて sanitizeItemDef を通り、ID が重複しない', () => {
    for (const d of BASE_ITEM_DEFS) expect(sanitizeItemDef(d)).toEqual(d);
    expect(new Set(BASE_ITEM_DEFS.map((d) => d.id)).size).toBe(BASE_ITEM_DEFS.length);
    const count = (t: string) => BASE_ITEM_DEFS.filter((d) => d.type === t).length;
    expect(count('weapon')).toBeGreaterThanOrEqual(3);
    expect(count('armor')).toBeGreaterThanOrEqual(2);
    expect(count('material')).toBeGreaterThanOrEqual(4);
    expect(count('title')).toBeGreaterThanOrEqual(1);
  });
  it('素材の stats は 0 にされる', () => {
    expect(sanitizeItemDef({ id: 'herb2', name: '草', type: 'material', stats: { atk: 5 } })!.stats).toEqual(EMPTY_ALLOC);
  });
  it('不正な ID・種類・名前は null', () => {
    expect(sanitizeItemDef({ id: 'Bad-ID', name: 'a', type: 'weapon' })).toBeNull();
    expect(sanitizeItemDef({ id: 'ok', name: 'a', type: 'tome' })).toBeNull();
    expect(sanitizeItemDef({ id: 'ok', name: '', type: 'weapon' })).toBeNull();
  });
  it('能力は範囲に丸め、色は既定値', () => {
    const d = sanitizeItemDef({ id: 'big', name: '剣', type: 'weapon', stats: { atk: 99999, def: -5000 }, color: 'red' })!;
    expect(d.stats).toEqual({ hp: 0, atk: 9999, mag: 0, def: -999 });
    expect(d.color).toBe('#c9b8ff');
    expect(d.min_rank).toBe('none');
    expect(d.is_active).toBe(true);
  });
});

describe('ランク', () => {
  const kinds = { newIds: new Set(['n']), subIds: new Set(['s']), mainIds: new Set(['m']), downgradeIds: new Set(['d']), violatorIds: new Set(['v']) };
  it('一番高いランク。評価落ち・違反者は なし', () => {
    expect(rankOf(['n', 's'], kinds)).toBe('sub');
    expect(rankOf(['m'], kinds)).toBe('main');
    expect(rankOf(['m', 'd'], kinds)).toBe('none');
    expect(rankOf(['n', 'v'], kinds)).toBe('none');
    expect(rankOf([], kinds)).toBe('none');
  });
  it('rankAtLeast', () => {
    expect(rankAtLeast('sub', 'new')).toBe(true);
    expect(rankAtLeast('new', 'sub')).toBe(false);
    expect(rankAtLeast('none', 'none')).toBe(true);
  });
});

describe('装備の上乗せ', () => {
  it('武器と防具の合計。null は無視', () => {
    const w = sanitizeItemDef({ id: 'w', name: '剣', type: 'weapon', stats: { atk: 5, mag: 1 } });
    const a = sanitizeItemDef({ id: 'a', name: '服', type: 'armor', stats: { hp: 10, def: 3 } });
    expect(gearBonus([w, a, null, undefined])).toEqual({ hp: 10, atk: 5, mag: 1, def: 3 });
  });
});

describe('報酬の内容', () => {
  const known = new Set(['herb', 'iron_sword']);
  it('知らない品物・0個・空・負の通貨は null', () => {
    expect(sanitizeRewardSpec({ items: [{ item_id: 'nope', qty: 1 }], currency: 0 }, known)).toBeNull();
    expect(sanitizeRewardSpec({ items: [{ item_id: 'herb', qty: 0 }], currency: 0 }, known)).toBeNull();
    expect(sanitizeRewardSpec({ items: [], currency: 0 }, known)).toBeNull();
    expect(sanitizeRewardSpec({ items: [], currency: -1 }, known)).toBeNull();
  });
  it('同じ品物は合算して上限 99', () => {
    expect(
      sanitizeRewardSpec(
        {
          items: [
            { item_id: 'herb', qty: 60 },
            { item_id: 'herb', qty: 60 },
          ],
          currency: 100,
        },
        known
      )
    ).toEqual({ items: [{ item_id: 'herb', qty: 99 }], currency: 100 });
  });
});
