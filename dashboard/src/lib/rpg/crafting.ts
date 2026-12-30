/**
 * クラフト（素材・レシピ）、戦闘で落とす素材、マップの採集ポイントの定義と検査。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import { ITEM_ID_RE, RPG_RANKS, type RpgItemDef, type RpgRank } from './items';
import { MAX_RPG_REWARD } from './shared';

export interface RpgRecipe {
  id: string;
  /** できる物 */
  output: { item_id: string; qty: number };
  /** 材料（素材だけ） */
  inputs: { item_id: string; qty: number }[];
  /** 必要な通貨（0 でなし） */
  cost: number;
  /** 作れる最低ランク */
  min_rank: RpgRank;
  is_active: boolean;
  /** 並び順（小さいほど上） */
  sort: number;
}

export const MAX_RECIPE_INPUTS = 6;

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** レシピを検査する。おかしなところがあれば null */
export function sanitizeRecipe(raw: unknown, defs: Map<string, RpgItemDef>): RpgRecipe | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (typeof r.id !== 'string' || !ITEM_ID_RE.test(r.id)) return null;
  const out = r.output;
  if (!out || typeof out !== 'object') return null;
  const outDef = typeof out.item_id === 'string' ? defs.get(out.item_id) : undefined;
  if (!outDef || outDef.type === 'material' || !isInt(out.qty, 1, 10)) return null;
  if (!Array.isArray(r.inputs)) return null;
  const merged = new Map<string, number>();
  for (const it of r.inputs) {
    if (!it || typeof it !== 'object' || typeof it.item_id !== 'string') return null;
    if (defs.get(it.item_id)?.type !== 'material' || !isInt(it.qty, 1, 99)) return null;
    merged.set(it.item_id, (merged.get(it.item_id) ?? 0) + it.qty);
  }
  if (merged.size < 1 || merged.size > MAX_RECIPE_INPUTS) return null;
  if (Array.from(merged.values()).some((q) => q > 99)) return null;
  const cost = r.cost ?? 0;
  if (!isInt(cost, 0, MAX_RPG_REWARD)) return null;
  const sort = r.sort ?? 0;
  if (!isInt(sort, -999, 999)) return null;
  return {
    id: r.id,
    output: { item_id: out.item_id, qty: out.qty },
    inputs: Array.from(merged, ([item_id, qty]) => ({ item_id, qty })),
    cost,
    min_rank: (RPG_RANKS as readonly string[]).includes(r.min_rank) ? r.min_rank : 'none',
    is_active: typeof r.is_active === 'boolean' ? r.is_active : true,
    sort,
  };
}

const recipe = (id: string, output: string, inputs: [string, number][], opts: { cost?: number; min_rank?: RpgRank; sort: number }): RpgRecipe => ({
  id,
  output: { item_id: output, qty: 1 },
  inputs: inputs.map(([item_id, qty]) => ({ item_id, qty })),
  cost: opts.cost ?? 0,
  min_rank: opts.min_rank ?? 'none',
  is_active: true,
  sort: opts.sort,
});

/** 最初から入るレシピ（運営がダッシュボードで編集・追加できる） */
export const BASE_RECIPES: RpgRecipe[] = [
  recipe('craft_oak_staff', 'oak_staff', [['oak_wood', 3]], { sort: 0 }),
  recipe(
    'craft_iron_sword',
    'iron_sword',
    [
      ['iron_ore', 4],
      ['oak_wood', 1],
    ],
    { sort: 1 }
  ),
  recipe(
    'craft_leather_coat',
    'leather_coat',
    [
      ['wolf_fang', 3],
      ['herb', 2],
    ],
    { sort: 2 }
  ),
  recipe(
    'craft_tome_cure',
    'tome_cure',
    [
      ['herb', 5],
      ['wisp_dust', 1],
    ],
    { sort: 3 }
  ),
  recipe(
    'craft_tome_frost',
    'tome_frost',
    [
      ['magic_crystal', 2],
      ['wisp_dust', 2],
    ],
    { cost: 100, sort: 4 }
  ),
  recipe(
    'craft_crystal_wand',
    'crystal_wand',
    [
      ['magic_crystal', 3],
      ['oak_wood', 2],
    ],
    { min_rank: 'sub', sort: 5 }
  ),
];

/**
 * 敵ごとに落とす素材（確率）。ボスは入れない（物語で1回だけ戦う相手なので、ブラウザの申告で何度も受け取れてしまう）。
 */
export const RPG_DROP_TABLE: Record<string, { item_id: string; rate: number }[]> = {
  slime: [{ item_id: 'herb', rate: 0.25 }],
  bat: [{ item_id: 'oak_wood', rate: 0.2 }],
  pixie: [
    { item_id: 'herb', rate: 0.2 },
    { item_id: 'wisp_dust', rate: 0.08 },
  ],
  wisp: [{ item_id: 'wisp_dust', rate: 0.3 }],
  mushroom: [{ item_id: 'herb', rate: 0.35 }],
  wolf: [{ item_id: 'wolf_fang', rate: 0.35 }],
  shadow: [{ item_id: 'iron_ore', rate: 0.3 }],
  gargoyle: [
    { item_id: 'iron_ore', rate: 0.35 },
    { item_id: 'magic_crystal', rate: 0.08 },
  ],
  grimoire: [{ item_id: 'magic_crystal', rate: 0.15 }],
};

/** 1回の戦闘で数える敵の数（マップで一度に出る最大の数） */
export const MAX_DROP_ENEMIES = 3;

/** 落とす素材を決める（サーバーで呼ぶ）。知らない敵は無視、最初の3体まで、同じ素材はまとめる */
export function rollDrops(enemyKeys: unknown, rng: () => number): { item_id: string; qty: number }[] {
  if (!Array.isArray(enemyKeys)) return [];
  const out = new Map<string, number>();
  for (const k of enemyKeys.slice(0, MAX_DROP_ENEMIES)) {
    const list = typeof k === 'string' && Object.prototype.hasOwnProperty.call(RPG_DROP_TABLE, k) ? RPG_DROP_TABLE[k] : null;
    if (!list) continue;
    for (const d of list) if (rng() < d.rate) out.set(d.item_id, (out.get(d.item_id) ?? 0) + 1);
  }
  return Array.from(out, ([item_id, qty]) => ({ item_id, qty }));
}

export interface RpgGatherPoint {
  id: string;
  map: string;
  x: number;
  y: number;
  item_id: string;
  qty: number;
  /** 調べたときの言葉（例「薬草が生えている」） */
  label: string;
}

/** マップの採集ポイント。同じ場所は一定時間ごとに1回（サーバーで判定） */
export const GATHER_POINTS: RpgGatherPoint[] = [
  { id: 'forest_herb1', map: 'forest', x: 14, y: 8, item_id: 'herb', qty: 2, label: '薬草が生えている' },
  { id: 'forest_herb2', map: 'forest', x: 24, y: 12, item_id: 'herb', qty: 2, label: '薬草が生えている' },
  { id: 'forest_wood', map: 'forest', x: 8, y: 11, item_id: 'oak_wood', qty: 2, label: '樫の枝が落ちている' },
  { id: 'tower_ore', map: 'tower', x: 3, y: 12, item_id: 'iron_ore', qty: 2, label: '壁から鉱石がのぞいている' },
  { id: 'tower_crystal', map: 'tower', x: 16, y: 6, item_id: 'magic_crystal', qty: 1, label: '魔力の結晶が光っている' },
  { id: 'campus_herb', map: 'campus', x: 28, y: 14, item_id: 'herb', qty: 1, label: '花壇のすみに薬草がある' },
  { id: 'outer_forest_herb', map: 'outer_forest', x: 15, y: 5, item_id: 'herb', qty: 2, label: '朝露に濡れた薬草が生えている' },
  { id: 'outer_forest_wood', map: 'outer_forest', x: 8, y: 14, item_id: 'oak_wood', qty: 2, label: '丈夫な樫の枝が落ちている' },
  { id: 'abyss_ore', map: 'abyss_dungeon', x: 3, y: 15, item_id: 'iron_ore', qty: 2, label: '古い石壁から鉄鉱石がのぞいている' },
  { id: 'abyss_crystal', map: 'abyss_dungeon', x: 15, y: 4, item_id: 'magic_crystal', qty: 1, label: '迷宮の魔力が結晶化している' },
];
