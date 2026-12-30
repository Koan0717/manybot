import { describe, expect, it } from 'vitest';
import {
  ENCHANT_DEFS,
  ENCHANT_IDS,
  ENHANCE_TABLE,
  MAX_ENHANCE_LV,
  enchantBonus,
  enhanceStatBonus,
  gearLevelCap,
  gearLevelStatBonus,
  isEnchantId,
  resolveGearLevelState,
  simulateGearLevelUp,
  totalGearBonus,
} from './enchant';
import { BASE_ITEM_DEFS } from './items';

const itemMap = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));

describe('強化・エンチャントの純粋ロジック', () => {
  it('強化テーブルは +1〜+10 まで定義され、必要素材がすべて存在する', () => {
    expect(MAX_ENHANCE_LV).toBe(10);
    for (let lv = 1; lv <= MAX_ENHANCE_LV; lv++) {
      const step = ENHANCE_TABLE[lv];
      expect(step).toBeDefined();
      expect(step.next_lv).toBe(lv);
      expect(step.rate).toBeGreaterThan(0);
      expect(step.rate).toBeLessThanOrEqual(100);
      expect(itemMap.has(step.material_id)).toBe(true);
    }
  });

  it('刻印10種すべてが定義され、必要素材が BASE_ITEM_DEFS に存在する', () => {
    expect(ENCHANT_IDS).toHaveLength(10);
    for (const id of ENCHANT_IDS) {
      expect(isEnchantId(id)).toBe(true);
      const def = ENCHANT_DEFS[id];
      expect(itemMap.has(def.material_id), `missing enchant material: ${def.material_id}`).toBe(true);
      expect(def.material_qty).toBeGreaterThan(0);
      expect(def.cost).toBeGreaterThan(0);
    }
    expect(isEnchantId('invalid')).toBe(false);
    expect(isEnchantId(null)).toBe(false);
  });

  it('強化値と刻印が装備種別ごとの合計ステータス・spd・heal_rate に正しく合算される', () => {
    const sword = itemMap.get('iron_sword')!;
    const acc = BASE_ITEM_DEFS.find((d) => d.type === 'accessory')!;

    const enh = enhanceStatBonus(sword, 3);
    expect(enh.atk).toBeGreaterThan(0);

    const enc = enchantBonus('radiant');
    expect(enc.heal_rate).toBeGreaterThan(0);

    const total = totalGearBonus([
      { ...sword, enhance_lv: 3, enchant_id: 'flame' },
      { ...acc, enhance_lv: 2, enchant_id: 'radiant' },
    ]);
    expect(total.stats.atk).toBe(sword.stats.atk + enh.atk + ENCHANT_DEFS.flame.stats.atk + acc.stats.atk + enhanceStatBonus(acc, 2).atk);
    expect(total.spd).toBe((sword.spd ?? 0) + (acc.spd ?? 0) + ENCHANT_DEFS.flame.spd + ENCHANT_DEFS.radiant.spd);
    expect(total.heal_rate).toBeCloseTo(ENCHANT_DEFS.radiant.heal_rate);
  });

  it('装備レベル・20Lv限界突破・旧enhance_lv移行・totalGearBonus計算が正しく動作する', () => {
    expect(gearLevelCap(0)).toBe(20);
    expect(gearLevelCap(1)).toBe(40);
    expect(gearLevelCap(4)).toBe(100);

    // 旧 enhance_lv からの自動換算
    expect(resolveGearLevelState({ enhance_lv: 4 })).toEqual({ gear_lv: 20, gear_exp: 0, gear_asc: 0 });
    expect(resolveGearLevelState({ enhance_lv: 5 })).toEqual({ gear_lv: 25, gear_exp: 0, gear_asc: 1 });

    // 上限でEXP消費が停止する
    const sim = simulateGearLevelUp(19, 0, 0, 99999);
    expect(sim.lv).toBe(20);
    expect(sim.exp).toBe(0);
    expect(sim.cap).toBe(20);
    expect(sim.gained_levels).toBe(1);

    const sword = itemMap.get('iron_sword')!;
    const lvBonus = gearLevelStatBonus(sword, 25, 1);
    expect(lvBonus.atk).toBeGreaterThan(0);
    const total = totalGearBonus([{ ...sword, gear_lv: 25, gear_asc: 1, enchant_id: 'flame' }]);
    expect(total.stats.atk).toBe(sword.stats.atk + lvBonus.atk + ENCHANT_DEFS.flame.stats.atk);
  });
});
