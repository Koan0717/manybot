import { describe, expect, it } from 'vitest';
import { BASE_ITEM_DEFS, sanitizeItemDef } from './items';
import { LEGENDARY_MILESTONES, LEGENDARY_RECIPES } from './legendary';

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
});
