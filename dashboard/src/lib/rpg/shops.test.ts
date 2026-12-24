import { describe, expect, it } from 'vitest';
import { BASE_ITEM_DEFS } from './items';
import {
  BASE_SHOP_LISTINGS,
  COLORLESS_EXCHANGES,
  PURCHASE_SHOP_IDS,
  RPG_SHOP_GROUPS,
  RPG_SHOP_IDS,
  SHOP_DEFS,
  defaultShopIdForItemType,
  effectiveShopPrice,
} from './shops';

const itemMap = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));

describe('専門店・割引・交換所の定義', () => {
  it('3系統9店舗が定義され、強化工房以外は購入可能8店舗に含まれる', () => {
    expect(RPG_SHOP_GROUPS).toEqual(['equip', 'consumable', 'growth']);
    expect(RPG_SHOP_IDS).toHaveLength(9);
    expect(PURCHASE_SHOP_IDS).toHaveLength(8);
    expect(SHOP_DEFS.enchant_workshop.kind).toBe('workshop');
    for (const id of PURCHASE_SHOP_IDS) {
      expect(SHOP_DEFS[id].kind).toBe('shop');
    }
  });

  it('アイテム種別ごとの既定店舗が正しく割り当てられる', () => {
    expect(defaultShopIdForItemType('weapon')).toBe('arms_forge');
    expect(defaultShopIdForItemType('armor')).toBe('guardian');
    expect(defaultShopIdForItemType('accessory')).toBe('arcana_atelier');
    expect(defaultShopIdForItemType('consumable')).toBe('potion_lab');
    expect(defaultShopIdForItemType('tome')).toBe('magia_store');
    expect(defaultShopIdForItemType('material')).toBe('crystal_vein');
    expect(defaultShopIdForItemType('title')).toBe('arms_forge');
  });

  it('派閥カテゴリ割引が 15% 適用され、非対象・無所属・無色の庭は割引 0%', () => {
    const sword = itemMap.get('iron_sword')!;
    const healPotion = BASE_ITEM_DEFS.find((d) => d.type === 'consumable' && d.effect?.hp)!;

    // 火派閥は attack カテゴリ 15% 割引
    expect(effectiveShopPrice({ shop_id: 'arms_forge', price: 200, item: sword }, 'fire')).toMatchObject({
      discounted_price: 170,
      discount_pct: 15,
    });
    // 光派閥は heal カテゴリ 15% 割引、attack は割引なし
    expect(effectiveShopPrice({ shop_id: 'potion_lab', price: 100, item: healPotion }, 'light')).toMatchObject({
      discounted_price: 85,
      discount_pct: 15,
    });
    expect(effectiveShopPrice({ shop_id: 'arms_forge', price: 200, item: sword }, 'light')).toMatchObject({
      discounted_price: 200,
      discount_pct: 0,
    });
    // 無所属・無色の庭は割引なし
    expect(effectiveShopPrice({ shop_id: 'arms_forge', price: 200, item: sword }, 'none')).toMatchObject({
      discounted_price: 200,
      discount_pct: 0,
    });
    expect(effectiveShopPrice({ shop_id: 'arms_forge', price: 200, item: sword }, 'colorless')).toMatchObject({
      discounted_price: 200,
      discount_pct: 0,
    });
    // 1G の品物でも 1 以上を保つ
    expect(effectiveShopPrice({ shop_id: 'arms_forge', price: 1, item: sword }, 'fire').discounted_price).toBe(1);
  });

  it('全プリセット出品の item_id・shop_id・preset_key に不整合がない', () => {
    const keys = new Set<string>();
    for (const l of BASE_SHOP_LISTINGS) {
      expect(itemMap.has(l.item_id), `missing item_id: ${l.item_id}`).toBe(true);
      expect((PURCHASE_SHOP_IDS as readonly string[]).includes(l.shop_id), `invalid shop_id: ${l.shop_id}`).toBe(true);
      expect(keys.has(l.preset_key), `duplicate preset_key: ${l.preset_key}`).toBe(false);
      keys.add(l.preset_key);
      expect(l.price).toBeGreaterThan(0);
    }
  });

  it('無色の庭 専用交換所の5レシピのアイテム・素材がすべて BASE_ITEM_DEFS に存在する', () => {
    expect(COLORLESS_EXCHANGES).toHaveLength(5);
    for (const ex of COLORLESS_EXCHANGES) {
      expect(itemMap.has(ex.result_item_id), `missing result: ${ex.result_item_id}`).toBe(true);
      expect(ex.result_qty).toBeGreaterThan(0);
      for (const m of ex.materials) {
        expect(itemMap.has(m.item_id), `missing material: ${m.item_id}`).toBe(true);
        expect(m.qty).toBeGreaterThan(0);
      }
    }
  });
});
