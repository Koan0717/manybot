/**
 * 3系統9つの専門店＋特別枠（無色の庭 専用交換所）の定義・割引計算・初期プリセット出品。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import { FACTION_DEFS, type FactionShopDiscountCategory, type RpgFaction, type RpgFactionState } from './factions';
import type { RpgItemDef, RpgItemType, RpgRank } from './items';

export const RPG_SHOP_GROUPS = ['equip', 'consumable', 'growth'] as const;
export type RpgShopGroup = (typeof RPG_SHOP_GROUPS)[number];
export const RPG_SHOP_GROUP_LABELS: Record<RpgShopGroup, string> = {
  equip: '装備系',
  consumable: '回復・消耗品系',
  growth: '強化・育成系',
};

export const RPG_SHOP_IDS = [
  'arms_forge',
  'guardian',
  'arcana_atelier',
  'potion_lab',
  'magia_store',
  'travelers',
  'enchant_workshop',
  'crystal_vein',
  'lost_relic',
] as const;
export type RpgShopId = (typeof RPG_SHOP_IDS)[number];

/** 通常の購入出品を置ける8店舗（enchant_workshop は強化工房 UI 専用） */
export const PURCHASE_SHOP_IDS = [
  'arms_forge',
  'guardian',
  'arcana_atelier',
  'potion_lab',
  'magia_store',
  'travelers',
  'crystal_vein',
  'lost_relic',
] as const;
export type PurchaseShopId = (typeof PURCHASE_SHOP_IDS)[number];

export interface RpgShopDef {
  id: RpgShopId;
  name: string;
  shortName: string;
  group: RpgShopGroup;
  kind: 'shop' | 'workshop';
  desc: string;
  defaultDiscountCat: FactionShopDiscountCategory;
}

export const SHOP_DEFS: Record<RpgShopId, RpgShopDef> = {
  arms_forge: {
    id: 'arms_forge',
    name: '武装鍛冶店｜アームズ・フォージ',
    shortName: '武装鍛冶店',
    group: 'equip',
    kind: 'shop',
    desc: '剣・槍・斧・杖など攻撃の要となる武器を扱う鍛冶店。',
    defaultDiscountCat: 'attack',
  },
  guardian: {
    id: 'guardian',
    name: '防具工房｜ガーディアン',
    shortName: '防具工房',
    group: 'equip',
    kind: 'shop',
    desc: 'コート・ローブ・重鎧など身を守る防具の専門店。',
    defaultDiscountCat: 'defense',
  },
  arcana_atelier: {
    id: 'arcana_atelier',
    name: '魔装具店｜アルカナ・アトリエ',
    shortName: '魔装具店',
    group: 'equip',
    kind: 'shop',
    desc: '指輪・首飾り・お守り・盾など魔装具を仕立てる工房。',
    defaultDiscountCat: null,
  },
  potion_lab: {
    id: 'potion_lab',
    name: '薬品調合店｜ポーション・ラボ',
    shortName: '薬品調合店',
    group: 'consumable',
    kind: 'shop',
    desc: '回復薬や戦闘用バフ薬を調合する薬局。',
    defaultDiscountCat: 'heal',
  },
  magia_store: {
    id: 'magia_store',
    name: '魔導具店｜マギア・ストア',
    shortName: '魔導具店',
    group: 'consumable',
    kind: 'shop',
    desc: '攻撃巻物・魔導球・魔導書を取り揃える専門店。',
    defaultDiscountCat: 'attack',
  },
  travelers: {
    id: 'travelers',
    name: '冒険用品店｜トラベラーズ',
    shortName: '冒険用品店',
    group: 'consumable',
    kind: 'shop',
    desc: '松明・脱出の縄・罠解除道具など探索を支える道具屋。',
    defaultDiscountCat: 'explore',
  },
  enchant_workshop: {
    id: 'enchant_workshop',
    name: '強化工房｜エンチャント',
    shortName: '強化工房',
    group: 'growth',
    kind: 'workshop',
    desc: '装備を +1〜+10 へ強化し、属性魔石で刻印を刻む工房（破損・低下なし）。',
    defaultDiscountCat: null,
  },
  crystal_vein: {
    id: 'crystal_vein',
    name: '魔石商｜クリスタル・ヴェイン',
    shortName: '魔石商',
    group: 'growth',
    kind: 'shop',
    desc: '強化素材や7属性の魔石、希少素材を取り扱う専門店。',
    defaultDiscountCat: null,
  },
  lost_relic: {
    id: 'lost_relic',
    name: '古物商｜ロスト・レリック',
    shortName: '古物商',
    group: 'growth',
    kind: 'shop',
    desc: '古代の銘剣や秘薬、古遺物の核など一点物の逸品を扱う店。',
    defaultDiscountCat: null,
  },
};

export const isRpgShopId = (v: unknown): v is RpgShopId => typeof v === 'string' && (RPG_SHOP_IDS as readonly string[]).includes(v);
export const isPurchaseShopId = (v: unknown): v is PurchaseShopId => typeof v === 'string' && (PURCHASE_SHOP_IDS as readonly string[]).includes(v);

/** 既存の手動出品を品物の種類から既定店舗へ振り分ける */
export function defaultShopIdForItemType(type: RpgItemType): PurchaseShopId {
  switch (type) {
    case 'armor':
      return 'guardian';
    case 'accessory':
      return 'arcana_atelier';
    case 'consumable':
      return 'potion_lab';
    case 'tome':
      return 'magia_store';
    case 'material':
      return 'crystal_vein';
    default:
      return 'arms_forge';
  }
}

/** 派閥割引（15% OFF）を適用した購入価格を返す */
export function effectiveShopPrice(
  listing: { price: number; shop_id: RpgShopId; item: Pick<RpgItemDef, 'discount_cat'> },
  faction: RpgFactionState
): { price: number; discounted_price: number; discount_pct: number } {
  const cat = listing.item.discount_cat ?? SHOP_DEFS[listing.shop_id]?.defaultDiscountCat ?? null;
  const eligible = faction !== 'none' && cat !== null && FACTION_DEFS[faction].shopDiscountCategory === cat;
  if (!eligible) {
    return { price: listing.price, discounted_price: listing.price, discount_pct: 0 };
  }
  const discounted = listing.price === 0 ? 0 : Math.max(1, Math.floor(listing.price * 0.85));
  return { price: listing.price, discounted_price: discounted, discount_pct: 15 };
}

export interface PresetShopListing {
  preset_key: string;
  shop_id: PurchaseShopId;
  item_id: string;
  price: number;
  min_rank: RpgRank;
  faction_only: RpgFaction | null;
  sort: number;
}

const p = (
  shop_id: PurchaseShopId,
  item_id: string,
  price: number,
  sort: number,
  opts: { min_rank?: RpgRank; faction_only?: RpgFaction | null } = {}
): PresetShopListing => ({
  preset_key: `${shop_id}:${item_id}`,
  shop_id,
  item_id,
  price,
  min_rank: opts.min_rank ?? 'none',
  faction_only: opts.faction_only ?? null,
  sort,
});

/** 全8購入店舗の初期プリセット出品（初回シード時のみ投入、運営の編集・削除を尊重する） */
export const BASE_SHOP_LISTINGS: PresetShopListing[] = [
  // 武装鍛冶店
  p('arms_forge', 'oak_staff', 180, 10),
  p('arms_forge', 'iron_sword', 240, 20),
  p('arms_forge', 'steel_spear', 420, 30),
  p('arms_forge', 'battle_axe', 520, 40),
  p('arms_forge', 'gale_dagger', 460, 50),
  p('arms_forge', 'crystal_wand', 650, 60, { min_rank: 'sub' }),
  p('arms_forge', 'fire_greatsword', 900, 70, { faction_only: 'fire' }),
  p('arms_forge', 'thunder_lance', 900, 80, { faction_only: 'thunder' }),
  p('arms_forge', 'dark_eclipse_blade', 1100, 90, { faction_only: 'dark' }),

  // 防具工房
  p('guardian', 'leather_coat', 200, 10),
  p('guardian', 'mage_robe', 280, 20),
  p('guardian', 'iron_chainmail', 480, 30),
  p('guardian', 'knight_plate', 780, 40),
  p('guardian', 'ice_crystal_mail', 920, 50, { faction_only: 'ice' }),
  p('guardian', 'earth_bastion_armor', 960, 60, { faction_only: 'earth' }),

  // 魔装具店
  p('arcana_atelier', 'silver_ring', 260, 10),
  p('arcana_atelier', 'ruby_necklace', 380, 20),
  p('arcana_atelier', 'guard_charm', 380, 30),
  p('arcana_atelier', 'arcana_brooch', 560, 40),
  p('arcana_atelier', 'thunder_anklet', 720, 50, { faction_only: 'thunder' }),
  p('arcana_atelier', 'earth_greatshield', 760, 60, { faction_only: 'earth' }),
  p('arcana_atelier', 'dark_abyss_ring', 880, 70, { faction_only: 'dark' }),
  p('arcana_atelier', 'colorless_blank_ring', 750, 80, { faction_only: 'colorless' }),
  p('arcana_atelier', 'fairy_blessing_crown', 820, 90, { faction_only: 'fairy' }),

  // 薬品調合店
  p('potion_lab', 'potion_hp', 80, 10),
  p('potion_lab', 'potion_hi_hp', 180, 20),
  p('potion_lab', 'potion_mp', 120, 30),
  p('potion_lab', 'potion_cure', 100, 40),
  p('potion_lab', 'light_elixir', 260, 50, { faction_only: 'light' }),
  p('potion_lab', 'fire_rage_tonic', 220, 60, { faction_only: 'fire' }),
  p('potion_lab', 'ice_still_ward', 220, 70, { faction_only: 'ice' }),
  p('potion_lab', 'thunder_swift_tonic', 220, 80, { faction_only: 'thunder' }),

  // 魔導具店
  p('magia_store', 'scroll_flame', 160, 10),
  p('magia_store', 'scroll_storm', 240, 20),
  p('magia_store', 'tome_frost', 420, 30),
  p('magia_store', 'tome_cure', 420, 40),
  p('magia_store', 'fire_hell_scroll', 340, 50, { faction_only: 'fire' }),
  p('magia_store', 'fire_boss_seal', 480, 60, { faction_only: 'fire' }),
  p('magia_store', 'ice_silence_orb', 300, 70, { faction_only: 'ice' }),
  p('magia_store', 'dark_tri_scroll', 380, 80, { faction_only: 'dark' }),
  p('magia_store', 'dark_void_orb', 360, 90, { faction_only: 'dark' }),
  p('magia_store', 'colorless_prism_orb', 320, 100, { faction_only: 'colorless' }),
  p('magia_store', 'fairy_spirit_bell', 280, 110, { faction_only: 'fairy' }),
  p('magia_store', 'tome_fairy_glow', 680, 120, { faction_only: 'fairy' }),

  // 冒険用品店
  p('travelers', 'adv_torch', 90, 10),
  p('travelers', 'adv_rope', 100, 20),
  p('travelers', 'adv_key_bundle', 120, 30),
  p('travelers', 'adv_trap_kit', 140, 40),
  p('travelers', 'wind_feather', 180, 50, { faction_only: 'wind' }),

  // 魔石商
  p('crystal_vein', 'enhance_shard', 120, 10),
  p('crystal_vein', 'enhance_crystal', 450, 20),
  p('crystal_vein', 'stone_fire', 350, 30),
  p('crystal_vein', 'stone_ice', 350, 40),
  p('crystal_vein', 'stone_thunder', 350, 50),
  p('crystal_vein', 'stone_wind', 350, 60),
  p('crystal_vein', 'stone_earth', 350, 70),
  p('crystal_vein', 'stone_light', 350, 80),
  p('crystal_vein', 'stone_dark', 350, 90),
  p('crystal_vein', 'colorless_ether_core', 500, 100, { faction_only: 'colorless' }),
  p('crystal_vein', 'fairy_moon_blossom', 420, 110, { faction_only: 'fairy' }),

  // 古物商
  p('lost_relic', 'relic_blade', 1600, 10, { min_rank: 'main' }),
  p('lost_relic', 'relic_cloak', 1500, 20, { min_rank: 'main' }),
  p('lost_relic', 'relic_monocle', 1200, 30, { min_rank: 'sub' }),
  p('lost_relic', 'relic_elixir', 520, 40),
  p('lost_relic', 'relic_core', 680, 50),
];

export interface ColorlessExchangeRecipe {
  id: string;
  name: string;
  result_item_id: string;
  result_qty: number;
  materials: { item_id: string; qty: number }[];
  cost: number;
  exclusive?: boolean;
}

/** 無色の庭 専用交換所の固定レシピ（無色の派閥限定） */
export const COLORLESS_EXCHANGES: ColorlessExchangeRecipe[] = [
  {
    id: 'ex_ether_core',
    name: '無垢のエーテル核 ×1',
    result_item_id: 'colorless_ether_core',
    result_qty: 1,
    materials: [
      { item_id: 'magic_crystal', qty: 3 },
      { item_id: 'wisp_dust', qty: 2 },
    ],
    cost: 0,
  },
  {
    id: 'ex_enhance_crystal',
    name: '強化結晶 ×1',
    result_item_id: 'enhance_crystal',
    result_qty: 1,
    materials: [
      { item_id: 'iron_ore', qty: 4 },
      { item_id: 'magic_crystal', qty: 1 },
    ],
    cost: 0,
  },
  {
    id: 'ex_prism_orb',
    name: '無色のプリズム ×2',
    result_item_id: 'colorless_prism_orb',
    result_qty: 2,
    materials: [
      { item_id: 'wisp_dust', qty: 3 },
      { item_id: 'herb', qty: 3 },
    ],
    cost: 50,
  },
  {
    id: 'ex_blank_ring',
    name: '無銘の魔装環 ×1',
    result_item_id: 'colorless_blank_ring',
    result_qty: 1,
    materials: [
      { item_id: 'colorless_ether_core', qty: 2 },
      { item_id: 'iron_ore', qty: 4 },
    ],
    cost: 200,
  },
  {
    id: 'ex_astral_blade',
    name: '無色の星剣 ×1',
    result_item_id: 'colorless_astral_blade',
    result_qty: 1,
    materials: [
      { item_id: 'colorless_ether_core', qty: 3 },
      { item_id: 'wolf_fang', qty: 5 },
      { item_id: 'magic_crystal', qty: 3 },
    ],
    cost: 500,
    exclusive: true,
  },
];
