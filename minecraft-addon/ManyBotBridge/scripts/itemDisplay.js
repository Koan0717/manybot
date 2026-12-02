// アイテムの表示（ボタンのアイコン・ゲームの言語に翻訳される名前）
import { system, BlockTypes } from '@minecraft/server';
import { PREFIX } from './core.js';

// ボタンのアイコンは標準リソースパックのテクスチャ。IDとファイル名が違うものだけここに書く
export const ICON_OVERRIDES = {
  'minecraft:redstone': 'textures/items/redstone_dust',
  'minecraft:lapis_lazuli': 'textures/items/dye_powder_blue_new',
  'minecraft:ink_sac': 'textures/items/dye_powder_black',
  'minecraft:slime_ball': 'textures/items/slimeball',
  'minecraft:sugar_cane': 'textures/items/reeds',
  'minecraft:melon_slice': 'textures/items/melon',
  'minecraft:golden_apple': 'textures/items/apple_golden',
  'minecraft:beef': 'textures/items/beef_raw',
  'minecraft:cooked_beef': 'textures/items/beef_cooked',
  'minecraft:porkchop': 'textures/items/porkchop_raw',
  'minecraft:cooked_porkchop': 'textures/items/porkchop_cooked',
  'minecraft:chicken': 'textures/items/chicken_raw',
  'minecraft:cooked_chicken': 'textures/items/chicken_cooked',
  'minecraft:cod': 'textures/items/fish_raw',
  'minecraft:cooked_cod': 'textures/items/fish_cooked',
  'minecraft:salmon': 'textures/items/fish_salmon_raw',
  'minecraft:cooked_salmon': 'textures/items/fish_salmon_cooked',
  'minecraft:wheat_seeds': 'textures/items/seeds_wheat',
  'minecraft:experience_bottle': 'textures/items/experience_bottle',
  'minecraft:oak_log': 'textures/blocks/log_oak',
  'minecraft:spruce_log': 'textures/blocks/log_spruce',
  'minecraft:birch_log': 'textures/blocks/log_birch',
  'minecraft:jungle_log': 'textures/blocks/log_jungle',
  'minecraft:acacia_log': 'textures/blocks/log_acacia',
  'minecraft:dark_oak_log': 'textures/blocks/log_big_oak',
  'minecraft:oak_planks': 'textures/blocks/planks_oak',
  'minecraft:spruce_planks': 'textures/blocks/planks_spruce',
  'minecraft:birch_planks': 'textures/blocks/planks_birch',
  'minecraft:jungle_planks': 'textures/blocks/planks_jungle',
  'minecraft:acacia_planks': 'textures/blocks/planks_acacia',
  'minecraft:dark_oak_planks': 'textures/blocks/planks_big_oak',
  'minecraft:oak_sapling': 'textures/blocks/sapling_oak',
  'minecraft:torch': 'textures/blocks/torch_on',
  'minecraft:pumpkin': 'textures/blocks/pumpkin_face_off',
  'minecraft:white_wool': 'textures/blocks/wool_colored_white',
  'minecraft:grass_block': 'textures/blocks/grass_side_carried',
};

export function iconOf(typeId) {
  if (ICON_OVERRIDES[typeId]) return ICON_OVERRIDES[typeId];
  if (!typeId.startsWith('minecraft:')) return undefined;
  const name = typeId.slice('minecraft:'.length);
  let isBlock = false;
  try {
    isBlock = !!BlockTypes.get(typeId);
  } catch {}
  return isBlock ? `textures/blocks/${name}` : `textures/items/${name}`;
}

export function localizationKeyOf(item) {
  try {
    return item.localizationKey || null;
  } catch {
    return null;
  }
}

/** アイテム名（ゲームの言語に翻訳される）の RawMessage 部品 */
export function nameParts(typeId, key, label) {
  return label ? { text: label } : key ? { translate: key } : { text: typeId.replace(/^minecraft:/, '') };
}

/** 名前＋後ろの文字列のボタン用 RawMessage */
export function nameMsg(typeId, key, label, after = '') {
  return { rawtext: [nameParts(typeId, key, label), { text: after }] };
}

/** 文字列とアイテム名を混ぜた RawMessage。['購入しました ', item(...), ' ×3'] のように使う */
export const raw = (...parts) => ({ rawtext: parts.map((p) => (typeof p === 'string' ? { text: p } : p)) });
export const sayRaw = (player, msg) => system.run(() => player.isValid && player.sendMessage({ rawtext: [{ text: PREFIX }, ...msg.rawtext] }));
