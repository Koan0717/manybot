import { describe, expect, it } from 'vitest';
import { BASE_RECIPES, GATHER_POINTS, MAX_DROP_ENEMIES, RPG_DROP_TABLE, rollDrops, sanitizeRecipe } from './crafting';
import { BASE_ITEM_DEFS } from './items';
import { ENEMIES } from './game/data';
import { MAPS } from './game/maps';
import { TILE_INFO } from './game/art';

const defs = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));
const recipe = {
  id: 'r1',
  output: { item_id: 'iron_sword', qty: 1 },
  inputs: [{ item_id: 'iron_ore', qty: 4 }],
  cost: 0,
  min_rank: 'none',
  is_active: true,
  sort: 0,
};

describe('レシピ', () => {
  it('BASE_RECIPES はすべて通り、ID が重複しない', () => {
    for (const r of BASE_RECIPES) expect(sanitizeRecipe(r, defs)).toEqual(r);
    expect(new Set(BASE_RECIPES.map((r) => r.id)).size).toBe(BASE_RECIPES.length);
    expect(BASE_RECIPES.some((r) => defs.get(r.output.item_id)?.type === 'tome')).toBe(true);
    // 新しく入った人（ランクなし）でも作れる基本レシピがある
    expect(BASE_RECIPES.filter((r) => r.min_rank === 'none').length).toBeGreaterThanOrEqual(4);
  });
  it('おかしなレシピは断る', () => {
    expect(sanitizeRecipe(recipe, defs)).toEqual(recipe);
    expect(sanitizeRecipe({ ...recipe, id: 'Bad-ID' }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, inputs: [{ item_id: 'oak_staff', qty: 1 }] }, defs)).toBeNull(); // 材料が素材でない
    expect(sanitizeRecipe({ ...recipe, inputs: [{ item_id: 'nope', qty: 1 }] }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, inputs: [] }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, inputs: [{ item_id: 'herb', qty: 0 }] }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, inputs: [{ item_id: 'herb', qty: 100 }] }, defs)).toBeNull();
    const seven = ['herb', 'iron_ore', 'magic_crystal', 'oak_wood', 'wolf_fang', 'wisp_dust', 'herb2'];
    const defs7 = new Map(defs).set('herb2', { ...defs.get('herb')!, id: 'herb2' });
    expect(sanitizeRecipe({ ...recipe, inputs: seven.map((item_id) => ({ item_id, qty: 1 })) }, defs7)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, output: { item_id: 'herb', qty: 1 } }, defs)).toBeNull(); // できる物が素材
    expect(sanitizeRecipe({ ...recipe, output: { item_id: 'iron_sword', qty: 11 } }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, cost: -1 }, defs)).toBeNull();
    expect(sanitizeRecipe({ ...recipe, cost: 1_000_001 }, defs)).toBeNull();
  });
  it('同じ材料はまとめる', () => {
    const r = sanitizeRecipe(
      {
        ...recipe,
        inputs: [
          { item_id: 'herb', qty: 2 },
          { item_id: 'herb', qty: 3 },
        ],
      },
      defs
    );
    expect(r?.inputs).toEqual([{ item_id: 'herb', qty: 5 }]);
  });
});

describe('落とす物', () => {
  it('表の敵と素材はすべて存在する', () => {
    for (const [k, list] of Object.entries(RPG_DROP_TABLE)) {
      expect(ENEMIES[k]).toBeDefined();
      for (const d of list) expect(defs.get(d.item_id)?.type).toBe('material');
    }
  });
  it('知らない敵は無視し、3体まで、同じ素材はまとめる', () => {
    const got = rollDrops(['slime', 'nope', 'slime'], () => 0);
    expect(got.every((g) => defs.has(g.item_id))).toBe(true);
    const total = (keys: string[]) => rollDrops(keys, () => 0).reduce((a, g) => a + g.qty, 0);
    expect(total(['nope'])).toBe(0);
    expect(total(Array(9).fill('slime'))).toBe(total(Array(3).fill('slime')));
    expect(new Set(got.map((g) => g.item_id)).size).toBe(got.length);
    expect(rollDrops(['slime'], () => 0.9999)).toEqual([]);
    expect(rollDrops('slime' as any, () => 0)).toEqual([]);
  });
});

describe('落とす物の申告を書きかえても増やしすぎない', () => {
  it('ボス（物語で1回だけ戦う）は申告では落とさない', () => {
    for (const [k, e] of Object.entries(ENEMIES)) if (e.boss) expect(RPG_DROP_TABLE[k], k).toBeUndefined();
    expect(rollDrops(['nox', 'nox', 'golem', 'guardian'], () => 0)).toEqual([]);
  });
  it('数える敵は、マップで一度に出る最大の数（3体）まで', () => {
    expect(MAX_DROP_ENEMIES).toBe(3);
    for (const m of Object.values(MAPS)) for (const g of m.encounter?.groups ?? []) expect(g.length).toBeLessThanOrEqual(MAX_DROP_ENEMIES);
  });
});

describe('採集ポイント', () => {
  it('歩ける床にあり、NPC・宝箱・ワープ・看板と重ならず、ID が重複しない', () => {
    expect(new Set(GATHER_POINTS.map((p) => p.id)).size).toBe(GATHER_POINTS.length);
    expect(GATHER_POINTS.length).toBeGreaterThanOrEqual(5);
    for (const p of GATHER_POINTS) {
      const m = MAPS[p.map];
      expect(m, p.id).toBeDefined();
      const ch = m.tiles[p.y]?.[p.x];
      expect(TILE_INFO[ch]?.solid, `${p.id} ${ch}`).toBe(false);
      const on = (o: { x: number; y: number }) => o.x === p.x && o.y === p.y;
      expect(m.npcs.some(on) || m.chests.some(on) || m.warps.some(on) || m.signs.some(on), p.id).toBe(false);
      expect(defs.get(p.item_id)?.type).toBe('material');
      expect(p.qty).toBeGreaterThanOrEqual(1);
    }
  });
});
