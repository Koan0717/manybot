/**
 * 強化工房｜エンチャントの純粋ロジック（強化テーブル・刻印10種・ステータス上乗せ計算）。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import { isGearType, type RpgItemDef } from './items';
import { EMPTY_ALLOC, RPG_STAT_KEYS, type RpgAlloc } from './stats';

export const MAX_ENHANCE_LV = 10;

export interface EnhanceStepSpec {
  next_lv: number;
  /** 成功率（%） */
  rate: number;
  /** 必要通貨 */
  cost: number;
  material_id: string;
  material_qty: number;
}

/** +1〜+10 の強化テーブル。失敗しても装備の破損・強化値ダウンは一切なし */
export const ENHANCE_TABLE: Record<number, EnhanceStepSpec> = {
  1: { next_lv: 1, rate: 100, cost: 100, material_id: 'enhance_shard', material_qty: 1 },
  2: { next_lv: 2, rate: 100, cost: 150, material_id: 'enhance_shard', material_qty: 1 },
  3: { next_lv: 3, rate: 100, cost: 220, material_id: 'enhance_shard', material_qty: 2 },
  4: { next_lv: 4, rate: 90, cost: 320, material_id: 'enhance_shard', material_qty: 2 },
  5: { next_lv: 5, rate: 80, cost: 450, material_id: 'enhance_shard', material_qty: 3 },
  6: { next_lv: 6, rate: 70, cost: 650, material_id: 'enhance_crystal', material_qty: 1 },
  7: { next_lv: 7, rate: 60, cost: 900, material_id: 'enhance_crystal', material_qty: 2 },
  8: { next_lv: 8, rate: 50, cost: 1250, material_id: 'enhance_crystal', material_qty: 2 },
  9: { next_lv: 9, rate: 40, cost: 1700, material_id: 'enhance_crystal', material_qty: 3 },
  10: { next_lv: 10, rate: 30, cost: 2400, material_id: 'enhance_crystal', material_qty: 4 },
};

export const ENCHANT_IDS = ['flame', 'frost', 'bolt', 'gale', 'terra', 'radiant', 'abyss', 'prism', 'sylph', 'ancient'] as const;
export type RpgEnchantId = (typeof ENCHANT_IDS)[number];

export interface RpgEnchantDef {
  id: RpgEnchantId;
  name: string;
  color: string;
  material_id: string;
  material_qty: number;
  cost: number;
  stats: RpgAlloc;
  spd: number;
  /** 回復効果の加算（例: 0.08 = +8%） */
  heal_rate: number;
  summary: string;
}

export const ENCHANT_DEFS: Record<RpgEnchantId, RpgEnchantDef> = {
  flame: {
    id: 'flame',
    name: '炎の刻印',
    color: '#ff6a3d',
    material_id: 'stone_fire',
    material_qty: 1,
    cost: 300,
    stats: { hp: 0, atk: 3, mag: 2, def: 0 },
    spd: 0,
    heal_rate: 0,
    summary: 'ATK +3 / MAG +2',
  },
  frost: {
    id: 'frost',
    name: '氷の刻印',
    color: '#7dd3fc',
    material_id: 'stone_ice',
    material_qty: 1,
    cost: 300,
    stats: { hp: 0, atk: 0, mag: 2, def: 3 },
    spd: 0,
    heal_rate: 0,
    summary: 'DEF +3 / MAG +2',
  },
  bolt: {
    id: 'bolt',
    name: '雷の刻印',
    color: '#fde047',
    material_id: 'stone_thunder',
    material_qty: 1,
    cost: 300,
    stats: { hp: 0, atk: 2, mag: 0, def: 0 },
    spd: 3,
    heal_rate: 0,
    summary: 'SPD +3 / ATK +2',
  },
  gale: {
    id: 'gale',
    name: '風の刻印',
    color: '#6ee7b7',
    material_id: 'stone_wind',
    material_qty: 1,
    cost: 300,
    stats: { hp: 10, atk: 0, mag: 0, def: 0 },
    spd: 4,
    heal_rate: 0,
    summary: 'SPD +4 / HP +10',
  },
  terra: {
    id: 'terra',
    name: '土の刻印',
    color: '#d97706',
    material_id: 'stone_earth',
    material_qty: 1,
    cost: 300,
    stats: { hp: 15, atk: 0, mag: 0, def: 4 },
    spd: 0,
    heal_rate: 0,
    summary: 'DEF +4 / HP +15',
  },
  radiant: {
    id: 'radiant',
    name: '光の刻印',
    color: '#ffe58f',
    material_id: 'stone_light',
    material_qty: 1,
    cost: 300,
    stats: { hp: 15, atk: 0, mag: 0, def: 0 },
    spd: 0,
    heal_rate: 0.08,
    summary: 'HP +15 / 回復効果 +8%',
  },
  abyss: {
    id: 'abyss',
    name: '闇の刻印',
    color: '#a855f7',
    material_id: 'stone_dark',
    material_qty: 1,
    cost: 300,
    stats: { hp: -10, atk: 3, mag: 3, def: 0 },
    spd: 0,
    heal_rate: 0,
    summary: 'ATK +3 / MAG +3 / HP -10',
  },
  prism: {
    id: 'prism',
    name: '無色の刻印',
    color: '#e4e4e7',
    material_id: 'colorless_ether_core',
    material_qty: 1,
    cost: 400,
    stats: { hp: 10, atk: 2, mag: 2, def: 2 },
    spd: 2,
    heal_rate: 0,
    summary: 'HP +10 / ATK +2 / MAG +2 / DEF +2 / SPD +2',
  },
  sylph: {
    id: 'sylph',
    name: '妖精の刻印',
    color: '#f9a8d4',
    material_id: 'fairy_moon_blossom',
    material_qty: 1,
    cost: 300,
    stats: { hp: 15, atk: 0, mag: 0, def: 2 },
    spd: 0,
    heal_rate: 0.08,
    summary: 'HP +15 / DEF +2 / 回復効果 +8%',
  },
  ancient: {
    id: 'ancient',
    name: '古代の刻印',
    color: '#f59e0b',
    material_id: 'relic_core',
    material_qty: 1,
    cost: 450,
    stats: { hp: 0, atk: 4, mag: 4, def: 2 },
    spd: 0,
    heal_rate: 0,
    summary: 'ATK +4 / MAG +4 / DEF +2',
  },
};

export const isEnchantId = (v: unknown): v is RpgEnchantId => typeof v === 'string' && (ENCHANT_IDS as readonly string[]).includes(v);

/** 装備の強化段階 (+1..+10) によるステータス上昇 */
export function enhanceStatBonus(item: Pick<RpgItemDef, 'type' | 'stats'>, enhanceLv: number): RpgAlloc {
  const out = { ...EMPTY_ALLOC };
  const lv = Math.max(0, Math.min(MAX_ENHANCE_LV, Math.floor(enhanceLv || 0)));
  if (lv <= 0 || !isGearType(item.type)) return out;
  let anyPositive = false;
  for (const k of RPG_STAT_KEYS) {
    const base = item.stats[k];
    if (base > 0) {
      anyPositive = true;
      out[k] = k === 'hp' ? Math.max(lv * 3, Math.round(base * 0.12 * lv)) : Math.max(lv, Math.round(base * 0.12 * lv));
    }
  }
  if (!anyPositive) {
    if (item.type === 'weapon') out.atk = lv;
    else if (item.type === 'armor') out.def = lv;
    else if (item.type === 'accessory') out.mag = lv;
  }
  return out;
}

export function enchantBonus(enchantId: string | null | undefined): { stats: RpgAlloc; spd: number; heal_rate: number } {
  if (!isEnchantId(enchantId)) return { stats: { ...EMPTY_ALLOC }, spd: 0, heal_rate: 0 };
  const d = ENCHANT_DEFS[enchantId];
  return { stats: { ...d.stats }, spd: d.spd, heal_rate: d.heal_rate };
}

export const MAX_GEAR_ASC = 4;
export const MAX_GEAR_LV = 100;

export const gearLevelCap = (asc: number): number => 20 * (Math.min(MAX_GEAR_ASC, Math.max(0, Math.floor(asc || 0))) + 1);
export const gearExpToNext = (lv: number): number => 80 + Math.max(1, Math.floor(lv || 1)) * 35;

export interface GearExpMaterialSpec {
  item_id: string;
  exp: number;
  cost: number;
}

export const GEAR_EXP_MATERIALS: Record<string, GearExpMaterialSpec> = {
  enhance_shard: { item_id: 'enhance_shard', exp: 150, cost: 20 },
  enhance_crystal: { item_id: 'enhance_crystal', exp: 600, cost: 60 },
  magic_crystal: { item_id: 'magic_crystal', exp: 100, cost: 15 },
};

export interface GearAscensionSpec {
  from_cap: number;
  to_cap: number;
  cost: number;
  materials: { item_id: string; qty: number }[];
}

export const GEAR_ASCENSION_SPECS: Record<number, GearAscensionSpec> = {
  0: {
    from_cap: 20,
    to_cap: 40,
    cost: 800,
    materials: [
      { item_id: 'enhance_crystal', qty: 2 },
      { item_id: 'stone_fire', qty: 2 },
    ],
  },
  1: {
    from_cap: 40,
    to_cap: 60,
    cost: 1600,
    materials: [
      { item_id: 'enhance_crystal', qty: 4 },
      { item_id: 'relic_core', qty: 1 },
    ],
  },
  2: {
    from_cap: 60,
    to_cap: 80,
    cost: 3000,
    materials: [
      { item_id: 'relic_core', qty: 2 },
      { item_id: 'labyrinth_crest', qty: 1 },
      { item_id: 'raid_crest', qty: 1 },
    ],
  },
  3: {
    from_cap: 80,
    to_cap: 100,
    cost: 5000,
    materials: [
      { item_id: 'abyss_shard', qty: 3 },
      { item_id: 'relic_core', qty: 3 },
      { item_id: 'colosseum_crest', qty: 2 },
    ],
  },
};

export function resolveGearLevelState(raw: {
  gear_lv?: number | null;
  gear_exp?: number | null;
  gear_asc?: number | null;
  enhance_lv?: number | null;
}): { gear_lv: number; gear_exp: number; gear_asc: number } {
  const rawLv = Math.floor(Number(raw.gear_lv) || 1);
  const rawAsc = Math.floor(Number(raw.gear_asc) || 0);
  const rawExp = Math.max(0, Math.floor(Number(raw.gear_exp) || 0));
  const rawEnh = Math.max(0, Math.floor(Number(raw.enhance_lv) || 0));
  if (rawLv <= 1 && rawAsc === 0 && rawEnh > 0) {
    const lv = Math.min(MAX_GEAR_LV, Math.max(1, rawEnh * 5));
    const asc = Math.min(MAX_GEAR_ASC, Math.floor((lv - 1) / 20));
    return { gear_lv: lv, gear_exp: 0, gear_asc: asc };
  }
  const lv = Math.min(MAX_GEAR_LV, Math.max(1, rawLv));
  let asc = Math.min(MAX_GEAR_ASC, Math.max(0, rawAsc));
  while (asc < MAX_GEAR_ASC && lv > gearLevelCap(asc)) asc += 1;
  return { gear_lv: lv, gear_exp: lv >= gearLevelCap(asc) ? 0 : rawExp, gear_asc: asc };
}

export function simulateGearLevelUp(
  curLv: number,
  curExp: number,
  curAsc: number,
  addExp: number
): { lv: number; exp: number; cap: number; gained_levels: number } {
  const asc = Math.min(MAX_GEAR_ASC, Math.max(0, Math.floor(curAsc || 0)));
  const cap = gearLevelCap(asc);
  const startLv = Math.min(cap, Math.max(1, Math.floor(curLv || 1)));
  let lv = startLv;
  let exp = Math.max(0, Math.floor(curExp || 0)) + Math.max(0, Math.floor(addExp || 0));
  while (lv < cap) {
    const need = gearExpToNext(lv);
    if (exp >= need) {
      exp -= need;
      lv += 1;
    } else {
      break;
    }
  }
  if (lv >= cap) exp = 0;
  return { lv, exp, cap, gained_levels: lv - startLv };
}

/** 装備レベル (Lv.1..100) と突破段階 (0..4) によるステータス上昇 */
export function gearLevelStatBonus(item: Pick<RpgItemDef, 'type' | 'stats'>, gearLv: number, gearAsc: number): RpgAlloc {
  const out = { ...EMPTY_ALLOC };
  const lv = Math.min(MAX_GEAR_LV, Math.max(1, Math.floor(gearLv || 1)));
  const asc = Math.min(MAX_GEAR_ASC, Math.max(0, Math.floor(gearAsc || 0)));
  if ((lv <= 1 && asc <= 0) || !isGearType(item.type)) return out;
  const bonusRate = (lv - 1) * 0.045 + asc * 0.18;
  let anyPositive = false;
  for (const k of RPG_STAT_KEYS) {
    const base = item.stats[k];
    if (base > 0) {
      anyPositive = true;
      out[k] = k === 'hp' ? Math.max(Math.floor((lv - 1) * 1.5), Math.round(base * bonusRate)) : Math.max(Math.floor((lv - 1) * 0.5), Math.round(base * bonusRate));
    }
  }
  if (!anyPositive) {
    const extra = Math.max(1, Math.round((lv - 1) * 0.5 + asc * 3));
    if (item.type === 'weapon') out.atk = extra;
    else if (item.type === 'armor') out.def = extra;
    else if (item.type === 'accessory') out.mag = extra;
  }
  return out;
}

export type EquippedGearLike = RpgItemDef & {
  enhance_lv?: number;
  enchant_id?: string | null;
  gear_lv?: number;
  gear_exp?: number;
  gear_asc?: number;
};

/** 装備3部位の基礎値＋強化値（または装備レベル＋突破段階）＋エンチャントの合計 */
export function totalGearBonus(items: (EquippedGearLike | null | undefined)[]): {
  stats: RpgAlloc;
  spd: number;
  heal_rate: number;
} {
  const stats = { ...EMPTY_ALLOC };
  let spd = 0;
  let heal_rate = 0;
  for (const it of items) {
    if (!it || !isGearType(it.type)) continue;
    for (const k of RPG_STAT_KEYS) stats[k] += it.stats[k];
    spd += it.spd ?? 0;
    const hasGearLv = (it.gear_lv ?? 1) > 1 || (it.gear_asc ?? 0) > 0;
    const enh = hasGearLv
      ? gearLevelStatBonus(it, it.gear_lv ?? 1, it.gear_asc ?? 0)
      : enhanceStatBonus(it, it.enhance_lv ?? 0);
    for (const k of RPG_STAT_KEYS) stats[k] += enh[k];
    const enc = enchantBonus(it.enchant_id);
    for (const k of RPG_STAT_KEYS) stats[k] += enc.stats[k];
    spd += enc.spd;
    heal_rate += enc.heal_rate;
  }
  return { stats, spd, heal_rate };
}
