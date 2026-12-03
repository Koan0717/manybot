// インベントリ: 情報端末の見分け方、出品できるアイテムか、数える・取り除く・渡す
import { ItemStack } from '@minecraft/server';

// 情報端末の目印（説明文の最後の行）。名前は金床で変えられても説明文は変えられない。
// 以前配った「ショップ端末」（manybot:shop）も情報端末として使える
export const TERMINAL_TYPE = 'minecraft:compass';
export const TERMINAL_MARKER = '§r§8manybot:terminal';
export const LEGACY_SHOP_MARKER = '§r§8manybot:shop';

export function isTerminal(item) {
  if (!item || item.typeId !== TERMINAL_TYPE) return false;
  const lore = item.getLore();
  return lore.includes(TERMINAL_MARKER) || lore.includes(LEGACY_SHOP_MARKER);
}

export function createTerminal() {
  const item = new ItemStack(TERMINAL_TYPE, 1);
  item.nameTag = '§b§l情報端末';
  item.setLore(['§7右クリック / 長押し / 使用ボタンで', '§7プロフィール・ショップ・ロビーへ', TERMINAL_MARKER]);
  item.keepOnDeath = true;
  return item;
}

// 中身や種類（ポーションの効果・花火の飛距離など）を持つアイテムは、出品の記録（アイテムIDと個数）から
// 元に戻せないので出品できない
export const NOT_LISTABLE = /(shulker_box|bundle|potion|tipped_arrow|firework_rocket|firework_star|banner|enchanted_book|written_book|writable_book|filled_map|_map$|goat_horn|suspicious_stew|ominous_bottle)/;

/** 出品できる「ふつうの」アイテムか（名前・説明文・エンチャント・耐久の減りがなく、スタックできる） */
export function isPlain(item) {
  if (!item || isTerminal(item) || item.nameTag || item.getLore().length > 0) return false;
  if (item.maxAmount <= 1 || NOT_LISTABLE.test(item.typeId)) return false;
  try {
    if (item.getComponent('minecraft:enchantable')?.getEnchantments().length) return false;
    if ((item.getComponent('minecraft:durability')?.damage ?? 0) > 0) return false;
  } catch {}
  return true;
}

export function inventoryOf(player) {
  return player.getComponent('minecraft:inventory')?.container;
}

/** 名前や説明文を付けたアイテム（イベントの景品など）か。サーバー即売りでは売らない */
export function isNamed(item) {
  return !!item.nameTag || item.getLore().length > 0;
}

/**
 * インベントリにある typeId の個数（情報端末は数えない。plainOnly なら出品できるものだけ、
 * skipNamed なら名前や説明文を付けたものを数えない）
 */
export function countItem(container, typeId, plainOnly = false, skipNamed = false) {
  let n = 0;
  for (let i = 0; i < container.size; i++) {
    const it = container.getItem(i);
    if (it && it.typeId === typeId && !isTerminal(it) && (!plainOnly || isPlain(it)) && (!skipNamed || !isNamed(it))) n += it.amount;
  }
  return n;
}

/** typeId を n 個取り除き、取り除いた分（返却用の複製）を返す。preferSlot から先に減らす */
export function takeItems(container, typeId, n, { preferSlot, plainOnly = false, skipNamed = false } = {}) {
  const slots = [...Array(container.size).keys()];
  if (preferSlot !== undefined) slots.sort((x, y) => (x === preferSlot ? -1 : y === preferSlot ? 1 : 0));
  const taken = [];
  let left = n;
  for (const i of slots) {
    if (left <= 0) break;
    const it = container.getItem(i);
    if (!it || it.typeId !== typeId || isTerminal(it) || (plainOnly && !isPlain(it)) || (skipNamed && isNamed(it))) continue;
    const k = Math.min(left, it.amount);
    const copy = it.clone();
    copy.amount = k;
    taken.push(copy);
    if (k >= it.amount) container.setItem(i, undefined);
    else {
      it.amount -= k;
      container.setItem(i, it);
    }
    left -= k;
  }
  return taken;
}

/** アイテムを渡す。インベントリに入りきらない分は足元に落とす */
export function giveBack(player, items) {
  if (!player.isValid) return;
  const container = inventoryOf(player);
  for (const it of items) {
    const rest = container?.addItem(it);
    if (rest) player.dimension.spawnItem(rest, player.location);
  }
}

/** typeId を n 個、スタックの上限ごとに分けて渡す */
export function giveNew(player, typeId, n) {
  const max = new ItemStack(typeId, 1).maxAmount;
  const stacks = [];
  for (let left = n; left > 0; left -= max) stacks.push(new ItemStack(typeId, Math.min(max, left)));
  giveBack(player, stacks);
}
