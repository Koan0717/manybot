/**
 * 秘境探索（Uncharted Expedition）の純粋ロジック（DOM / DB 非依存）。
 * - 4エリア × 所要時間（2/4/8時間）× 3方針（安全/素材/希少狙い）
 * - 風の第3弾特権: 探索イベント報酬 +25%
 * - 闇の第3弾特権: 完了時に特殊報酬枠（abyss_shard 等）を追加抽選
 */
import { SeededRng } from './battle/rng';
import type { RpgFactionState } from './factions';

const rngInt = (rng: SeededRng, min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));

export type ExpeditionDuration = 2 | 4 | 8;
export type ExpeditionStrategy = 'safe' | 'material' | 'rare';

export const EXPEDITION_DURATIONS: readonly ExpeditionDuration[] = [2, 4, 8];
export const EXPEDITION_STRATEGIES: Record<ExpeditionStrategy, { label: string; desc: string }> = {
  safe: { label: '安全重視', desc: '安定した通貨と基本素材を確実に確保' },
  material: { label: '素材重視', desc: '強化素材・魔石の獲得量を増やす' },
  rare: { label: '希少狙い', desc: '古遺物の核や深淵の結晶の出現率を上げる' },
};

export interface ExpeditionAreaDef {
  id: string;
  name: string;
  color: string;
  desc: string;
  base_currency: number;
  common_items: string[];
  rare_items: string[];
}

export const EXPEDITION_AREAS: ExpeditionAreaDef[] = [
  {
    id: 'star_valley',
    name: '星屑の渓谷',
    color: '#60a5fa',
    desc: '魔石と強化結晶が豊富に採れる星光の渓谷。',
    base_currency: 180,
    common_items: ['enhance_shard', 'enhance_crystal', 'stone_light', 'stone_wind'],
    rare_items: ['colorless_ether_core', 'relic_core'],
  },
  {
    id: 'forgotten_ruins',
    name: '忘却の遺跡',
    color: '#f59e0b',
    desc: '失われた古代魔導文明の遺物が眠る遺跡。',
    base_currency: 210,
    common_items: ['enhance_crystal', 'stone_earth', 'stone_fire', 'adv_key_bundle'],
    rare_items: ['relic_core', 'abyss_shard'],
  },
  {
    id: 'abyss_rift',
    name: '深淵の裂け目',
    color: '#a855f7',
    desc: '虚無の魔力が渦巻く高難度秘境。深淵の結晶が採れる。',
    base_currency: 240,
    common_items: ['stone_dark', 'stone_ice', 'enhance_crystal'],
    rare_items: ['abyss_shard', 'relic_core'],
  },
  {
    id: 'spirit_sanctuary',
    name: '精霊の聖域',
    color: '#f9a8d4',
    desc: '精霊の加護が満ちる秘境。月光の精霊花が咲く。',
    base_currency: 200,
    common_items: ['herb', 'wisp_dust', 'stone_thunder', 'enhance_shard'],
    rare_items: ['fairy_moon_blossom', 'colorless_ether_core'],
  },
];

export function findExpeditionArea(areaId: string): ExpeditionAreaDef | null {
  return EXPEDITION_AREAS.find((a) => a.id === areaId) ?? null;
}

export interface ExpeditionRewardResult {
  currency: number;
  items: { item_id: string; qty: number }[];
  events: string[];
  wind_bonus: boolean;
  dark_bonus: boolean;
}

export function resolveExpeditionRewards(params: {
  area: ExpeditionAreaDef;
  duration: ExpeditionDuration;
  strategy: ExpeditionStrategy;
  faction: RpgFactionState;
  seed: number;
}): ExpeditionRewardResult {
  const { area, duration, strategy, faction } = params;
  const rng = new SeededRng(params.seed);
  const mult = duration === 8 ? 3.2 : duration === 4 ? 1.8 : 1;
  const windBonus = faction === 'wind';
  const darkBonus = faction === 'dark';

  const curMult = strategy === 'safe' ? 1.25 : strategy === 'rare' ? 0.9 : 1;
  let currency = Math.round(area.base_currency * mult * curMult * (0.9 + rng.next() * 0.2));
  if (windBonus) currency = Math.ceil(currency * 1.25);

  const bag = new Map<string, number>();
  const add = (id: string, qty: number) => {
    if (qty > 0) bag.set(id, (bag.get(id) ?? 0) + qty);
  };

  // 秘境の証: 2h=1, 4h=2, 8h=3
  const crests = duration === 8 ? 3 : duration === 4 ? 2 : 1;
  add('expedition_crest', crests);

  const events: string[] = [`${area.name}（${duration}時間・${EXPEDITION_STRATEGIES[strategy].label}）の探索を終えて帰還した！`];

  // 通常素材ドロップ
  const commonRolls = (duration === 8 ? 3 : duration === 4 ? 2 : 1) + (strategy === 'material' ? 1 : 0);
  for (let i = 0; i < commonRolls; i++) {
    const id = area.common_items[rngInt(rng, 0, area.common_items.length - 1)];
    const qty = windBonus ? 2 : 1;
    add(id, qty);
  }

  // 希少素材イベント判定
  const rareChance = (duration === 8 ? 0.65 : duration === 4 ? 0.42 : 0.25) + (strategy === 'rare' ? 0.22 : 0) + (windBonus ? 0.1 : 0);
  if (rng.next() < rareChance) {
    const rareId = area.rare_items[rngInt(rng, 0, area.rare_items.length - 1)];
    add(rareId, 1);
    events.push('隠し通路を発見し、希少な秘境素材を手に入れた！');
  } else {
    events.push('道中の魔物を避けながら堅実に探索を進めた。');
  }

  if (windBonus) {
    events.push('風の特権発動！ 探索イベントの通貨・素材報酬が +25% 増加した！');
  }

  // 闇の派閥第3弾特権: 特殊報酬枠を追加抽選
  if (darkBonus) {
    const darkDrop = rng.next() < 0.7 ? 'abyss_shard' : 'relic_core';
    add(darkDrop, 1);
    events.push('闇の特権発動！ 通常の探索では見つからない深淵の特殊報酬を獲得した！');
  }

  return {
    currency,
    items: Array.from(bag, ([item_id, qty]) => ({ item_id, qty })),
    events,
    wind_bonus: windBonus,
    dark_bonus: darkBonus,
  };
}
