import { describe, expect, it } from 'vitest';
import { BASE_ITEM_DEFS, sanitizeItemDef } from './items';
import { LEGENDARY_MILESTONES, LEGENDARY_RECIPES, resolveLegendaryRecipes, timingScoreToInitialLevel } from './legendary';

describe('伝説武具収集 (legendary.ts)', () => {
  it('全10種の伝説武具レシピと材料がすべて BASE_ITEM_DEFS に存在し、legendary フラグが保持される', () => {
    expect(LEGENDARY_RECIPES).toHaveLength(10);
    const map = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));

    for (const r of LEGENDARY_RECIPES) {
      const def = map.get(r.item_id);
      expect(def).toBeDefined();
      expect(def?.type).toBe(r.slot);
      expect(def?.legendary).toBe(true);
      const sanitized = sanitizeItemDef(def);
      expect(sanitized?.legendary).toBe(true);
      for (const m of r.materials) {
        expect(map.has(m.item_id)).toBe(true);
      }
    }

    for (const ms of LEGENDARY_MILESTONES) {
      for (const it of ms.items) {
        expect(map.has(it.item_id)).toBe(true);
      }
    }
  });

  it('resolveLegendaryRecipes が公開ON/OFF・費用・必須アイテム・条件メモの上書きを反映する', () => {
    const resolved = resolveLegendaryRecipes({
      legendary_overrides: {
        leg_star_blade: {
          enabled: false,
          cost_currency: 5555,
          materials: [{ item_id: 'enhance_crystal', qty: 3 }],
          condition_note: 'イベント限定',
          required_item_id: 'relic_core',
        },
      },
    });
    const blade = resolved.find((r) => r.item_id === 'leg_star_blade')!;
    expect(blade.enabled).toBe(false);
    expect(blade.cost_currency).toBe(5555);
    expect(blade.materials).toEqual([{ item_id: 'enhance_crystal', qty: 3 }]);
    expect(blade.condition_note).toBe('イベント限定');
    expect(blade.required_item_id).toBe('relic_core');

    const staff = resolved.find((r) => r.item_id === 'leg_inferno_staff')!;
    expect(staff.enabled).toBe(true);
    expect(staff.required_item_id).toBeNull();
  });

  it('timingScoreToInitialLevel がスコアを 0〜300 に丸め、出来栄えに応じた初期Lvを返す', () => {
    expect(timingScoreToInitialLevel(999)).toEqual({ score: 300, initial_lv: 20, grade: '神業精錬' });
    expect(timingScoreToInitialLevel(250)).toEqual({ score: 250, initial_lv: 20, grade: '神業精錬' });
    expect(timingScoreToInitialLevel(180)).toEqual({ score: 180, initial_lv: 12, grade: '大成功' });
    expect(timingScoreToInitialLevel(100)).toEqual({ score: 100, initial_lv: 6, grade: '成功' });
    expect(timingScoreToInitialLevel(99)).toEqual({ score: 99, initial_lv: 1, grade: '完成' });
    expect(timingScoreToInitialLevel(-50)).toEqual({ score: 0, initial_lv: 1, grade: '完成' });
  });
});
