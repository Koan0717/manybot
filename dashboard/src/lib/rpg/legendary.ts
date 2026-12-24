/**
 * 伝説武具収集（Legendary Gear Collection）の純粋定義（DOM / DB 非依存）。
 * - 4コンテンツの証＋希少素材＋通貨で10種の伝説武具を鍛造
 * - 図鑑達成数（1/3/5/7/10種）で限定称号・通貨・希少素材を解放
 */

export interface LegendaryRecipe {
  item_id: string;
  slot: 'weapon' | 'armor' | 'accessory';
  cost_currency: number;
  materials: { item_id: string; qty: number }[];
}

export const LEGENDARY_RECIPES: LegendaryRecipe[] = [
  // 武器 (4)
  {
    item_id: 'leg_star_blade',
    slot: 'weapon',
    cost_currency: 3000,
    materials: [
      { item_id: 'labyrinth_crest', qty: 4 },
      { item_id: 'raid_crest', qty: 4 },
      { item_id: 'relic_core', qty: 2 },
    ],
  },
  {
    item_id: 'leg_inferno_staff',
    slot: 'weapon',
    cost_currency: 3000,
    materials: [
      { item_id: 'raid_crest', qty: 5 },
      { item_id: 'expedition_crest', qty: 3 },
      { item_id: 'stone_fire', qty: 3 },
    ],
  },
  {
    item_id: 'leg_thunder_spear',
    slot: 'weapon',
    cost_currency: 3200,
    materials: [
      { item_id: 'colosseum_crest', qty: 5 },
      { item_id: 'labyrinth_crest', qty: 3 },
      { item_id: 'stone_thunder', qty: 3 },
    ],
  },
  {
    item_id: 'leg_void_scythe',
    slot: 'weapon',
    cost_currency: 4000,
    materials: [
      { item_id: 'labyrinth_crest', qty: 4 },
      { item_id: 'colosseum_crest', qty: 4 },
      { item_id: 'abyss_shard', qty: 3 },
    ],
  },
  // 防具 (3)
  {
    item_id: 'leg_aegis_plate',
    slot: 'armor',
    cost_currency: 2800,
    materials: [
      { item_id: 'raid_crest', qty: 4 },
      { item_id: 'colosseum_crest', qty: 3 },
      { item_id: 'stone_earth', qty: 3 },
    ],
  },
  {
    item_id: 'leg_astral_robe',
    slot: 'armor',
    cost_currency: 2800,
    materials: [
      { item_id: 'expedition_crest', qty: 4 },
      { item_id: 'labyrinth_crest', qty: 3 },
      { item_id: 'relic_core', qty: 2 },
    ],
  },
  {
    item_id: 'leg_glacier_mail',
    slot: 'armor',
    cost_currency: 2800,
    materials: [
      { item_id: 'labyrinth_crest', qty: 4 },
      { item_id: 'raid_crest', qty: 3 },
      { item_id: 'stone_ice', qty: 3 },
    ],
  },
  // 魔装具 (3)
  {
    item_id: 'leg_elysia_crown',
    slot: 'accessory',
    cost_currency: 3500,
    materials: [
      { item_id: 'labyrinth_crest', qty: 3 },
      { item_id: 'raid_crest', qty: 3 },
      { item_id: 'colosseum_crest', qty: 3 },
      { item_id: 'expedition_crest', qty: 3 },
    ],
  },
  {
    item_id: 'leg_wind_wings',
    slot: 'accessory',
    cost_currency: 2600,
    materials: [
      { item_id: 'expedition_crest', qty: 5 },
      { item_id: 'colosseum_crest', qty: 2 },
      { item_id: 'stone_wind', qty: 3 },
    ],
  },
  {
    item_id: 'leg_abyss_heart',
    slot: 'accessory',
    cost_currency: 4500,
    materials: [
      { item_id: 'raid_crest', qty: 4 },
      { item_id: 'expedition_crest', qty: 4 },
      { item_id: 'abyss_shard', qty: 4 },
    ],
  },
];

export interface LegendaryMilestone {
  count: number;
  label: string;
  currency: number;
  items: { item_id: string; qty: number }[];
}

export const LEGENDARY_MILESTONES: LegendaryMilestone[] = [
  { count: 1, label: '伝説武具 1種収集', currency: 1000, items: [] },
  { count: 3, label: '伝説武具 3種収集', currency: 2000, items: [{ item_id: 'title_endgame_seeker', qty: 1 }] },
  { count: 5, label: '伝説武具 5種収集', currency: 4000, items: [{ item_id: 'enhance_crystal', qty: 5 }] },
  { count: 7, label: '伝説武具 7種収集', currency: 6000, items: [{ item_id: 'relic_core', qty: 2 }, { item_id: 'abyss_shard', qty: 2 }] },
  { count: 10, label: '伝説武具 全10種コンプリート', currency: 10000, items: [{ item_id: 'title_endgame_legend', qty: 1 }] },
];

export function findLegendaryRecipe(itemId: string): LegendaryRecipe | null {
  return LEGENDARY_RECIPES.find((r) => r.item_id === itemId) ?? null;
}

export function findLegendaryMilestone(count: number): LegendaryMilestone | null {
  return LEGENDARY_MILESTONES.find((m) => m.count === count) ?? null;
}
