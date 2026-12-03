import { describe, expect, it } from 'vitest';
import {
  BASE_ITEM_DEFS,
  RPG_ITEM_TYPE_LABELS,
  gearBonus,
  rankAtLeast,
  rankOf,
  sanitizeItemDef,
  sanitizeRewardSpec,
  sanitizeSpellSpec,
  serverSpellId,
} from './items';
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

describe('魔導書', () => {
  const spell = { name: 'フロスト', mp: 5, kind: 'attack', target: 'one', power: 24, desc: '氷で攻撃', color: '#9ad8ff' };
  it('sanitizeSpellSpec は上限の内側だけ通し、外は丸めずに断る', () => {
    expect(sanitizeSpellSpec(spell)).toEqual(spell);
    expect(sanitizeSpellSpec({ ...spell, mp: 0 })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, mp: 41 })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, power: 81 })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, kind: 'heal', target: 'self', power: 200 })).not.toBeNull();
    expect(sanitizeSpellSpec({ ...spell, kind: 'heal', target: 'self', power: 201 })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, kind: 'heal', target: 'one' })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, target: 'self' })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, name: '' })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, power: 1.5 })).toBeNull();
    expect(sanitizeSpellSpec({ ...spell, name: 'あ'.repeat(20), desc: 'い'.repeat(60) })).toMatchObject({ name: 'あ'.repeat(12), desc: 'い'.repeat(40) });
  });
  it('魔導書は魔法が無い・不正なら断り、武器に付けた魔法は捨てる', () => {
    const base = { id: 'tome_x', name: 'Xの書', type: 'tome' };
    expect(sanitizeItemDef(base)).toBeNull();
    expect(sanitizeItemDef({ ...base, spell: { ...spell, mp: 99 } })).toBeNull();
    expect(sanitizeItemDef({ ...base, spell })?.spell).toEqual(spell);
    expect(sanitizeItemDef({ ...base, spell, stats: { atk: 5 } })?.stats).toEqual(EMPTY_ALLOC);
    expect(sanitizeItemDef({ id: 'w', name: '剣', type: 'weapon', spell })?.spell).toBeUndefined();
    expect(RPG_ITEM_TYPE_LABELS.tome).toBe('魔導書');
  });
  it('基本の品物に魔導書2つと素材が入っている', () => {
    for (const id of ['tome_frost', 'tome_cure']) expect(BASE_ITEM_DEFS.find((d) => d.id === id)?.type).toBe('tome');
    for (const id of ['wolf_fang', 'wisp_dust']) expect(BASE_ITEM_DEFS.find((d) => d.id === id)?.type).toBe('material');
    expect(serverSpellId('tome_frost')).toBe('srv_tome_frost');
  });
});
