// ショップ: メニュー・出品・自分の出品（取り下げ）・購入・サーバーに即売り
import { world } from '@minecraft/server';
import { ActionFormData, ModalFormData } from '@minecraft/server-ui';
import { api, fmt, later, onlineNames, PREFIX, remote, say } from './core.js';
import { balanceLine, confirm, getBalance, parseCount, picked, showForm } from './forms.js';
import { countItem, giveBack, giveNew, inventoryOf, isNamed, isPlain, isTerminal, takeItems } from './inventory.js';
import { iconOf, localizationKeyOf, nameMsg, nameParts, raw, sayRaw } from './itemDisplay.js';
import { openTerminal } from './terminal.js';

// ---------------- メニュー ----------------

export async function openShop(player) {
  const bal = await getBalance(player);
  const actions = [];
  if (remote.features.market !== false) {
    actions.push(['§l§6売却§r\n§7何を・何個・いくらで出品するか', 'textures/ui/icon_book_writable', () => openListMenu(player)]);
    actions.push(['§l§b買取§r\n§7プレイヤーの出品を選んで買う', 'textures/ui/icon_recipe_item', () => openBuyMenu(player)]);
    actions.push(['§l自分の出品§r\n§7いま売っているもの・取り下げ', 'textures/ui/icon_book_writable', () => openMyListings(player)]);
  }
  if (remote.features.sell && remote.sell_prices.length > 0) {
    actions.push(['§lサーバーに即売り§r\n§7決まった値段ですぐ売れる', 'textures/items/emerald', () => openServerBuyback(player)]);
  }
  if (actions.length === 0) return say(player, '§cこのサーバーではショップがOFFになっています');

  const form = new ActionFormData().title('§lショップ').body(balanceLine(bal));
  for (const [text, icon] of actions) form.button(text, icon);
  form.button('§7情報端末へ');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  later(sel < actions.length ? actions[sel][2] : () => openTerminal(player));
}

// ---------------- 出品 ----------------

/** 出品: インベントリの出品できるアイテムを選ぶ */
export async function openListMenu(player) {
  if (remote.features.market === false) return say(player, '§cこのサーバーではマーケットがOFFです');
  const container = inventoryOf(player);
  if (!container) return;
  const groups = new Map();
  for (let i = 0; i < container.size; i++) {
    const it = container.getItem(i);
    if (!isPlain(it)) continue;
    const g = groups.get(it.typeId) ?? { typeId: it.typeId, key: localizationKeyOf(it), count: 0 };
    g.count += it.amount;
    groups.set(it.typeId, g);
  }
  const items = [...groups.values()];
  const form = new ActionFormData().title('§l売却（出品）').body(
    items.length
      ? '売りたいアイテムを選んでください\n§7（名前・エンチャント付き、耐久が減ったもの、ポーションなどは出品できません）'
      : '§c出品できるアイテムを持っていません'
  );
  for (const g of items) form.button(nameMsg(g.typeId, g.key, null, `\n§7所持 ×${g.count}`), iconOf(g.typeId));
  form.button('§7戻る');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  if (sel >= items.length) return later(() => openShop(player));
  await askListing(player, items[sel]);
}

/** 出品: 何個・1個いくらかを入力 → 確認 → 出品 → 自分の出品一覧 */
export async function askListing(player, g, prev = {}) {
  const bal = await getBalance(player);
  const currency = bal.currency_name ?? remote.currency_name;
  const ref = remote.sell_prices.find((p) => p.item === g.typeId);
  const form = new ModalFormData()
    .title(nameMsg(g.typeId, g.key, null, ' を出品'))
    .textField(`何個売りますか？（所持 ${g.count}個）`, `1〜${g.count}`, { defaultValue: String(prev.count ?? g.count) })
    .textField(`1個の値段（${currency}）${ref ? `\n§7参考: サーバー即売り 1個 ${fmt(ref.price)}` : ''}`, '例: 100', {
      defaultValue: prev.price ? String(prev.price) : '',
    });
  const res = await showForm(player, form);
  if (!res || res.canceled) return later(() => openListMenu(player));
  const [rawCount, rawPrice] = res.formValues ?? [];
  const count = parseCount(rawCount, g.count);
  const price = parseCount(rawPrice, 1_000_000_000);
  if (!count || !price) {
    say(player, `§c${!count ? `個数は1〜${g.count}で入力してください` : '値段は1以上の整数で入力してください'}`);
    return later(() => askListing(player, g, { count: rawCount, price: rawPrice }));
  }

  const ok = await confirm(
    player,
    '§l出品の確認',
    raw(
      'アイテム: §f',
      nameParts(g.typeId, g.key),
      [
        '',
        `§r個数: §f${fmt(count)}個`,
        `§r1個の値段: §e${fmt(price)} ${currency}`,
        `§r全部売れたら: §e${fmt(count * price)} ${currency}`,
        '',
        '§7出品するとアイテムはお店に預けられます。売れ残りは「自分の出品」から取り下げると戻ってきます。',
        '§7代金は売れたときにサーバーの通貨で入ります（オフライン中でも入ります）。',
      ].join('\n')
    ),
    '§a出品する'
  );
  if (!ok) return later(() => askListing(player, g, { count, price }));

  later(async () => {
    const container = inventoryOf(player);
    if (!container || countItem(container, g.typeId, true) < count) return say(player, '§cアイテムが足りなくなりました');
    const taken = takeItems(container, g.typeId, count, { plainOnly: true });
    const res = await api('POST', '/api/minecraft/market/list', {
      player: player.name,
      item: g.typeId,
      name_key: g.key,
      quantity: count,
      unit_price: price,
    });
    if (!res.ok) {
      later(() => giveBack(player, taken));
      return say(player, `§c${res.error}（アイテムは返却しました）`);
    }
    sayRaw(player, raw('§a出品しました！§r ', nameParts(g.typeId, g.key), ` ×${fmt(count)}（1個 ${fmt(price)} ${res.currency_name}）`));
    later(() => openMyListings(player));
  });
}

/** 自分がいま出品しているもの。選ぶと取り下げられる */
export async function openMyListings(player) {
  const res = await api('GET', `/api/minecraft/market?seller=${encodeURIComponent(player.name)}`);
  if (!res.ok) return say(player, `§c${res.error}`);
  const listings = res.listings ?? [];
  const currency = res.currency_name ?? remote.currency_name;
  const total = listings.reduce((s, l) => s + l.quantity * l.unit_price, 0);
  const form = new ActionFormData()
    .title('§l自分の出品')
    .body(
      listings.length
        ? `いま ${listings.length}件 出品中（全部売れたら §e${fmt(total)} ${currency}§r）\n§7選ぶと取り下げられます`
        : 'いま出品しているものはありません'
    );
  for (const l of listings) {
    form.button(nameMsg(l.item, l.name_key, null, ` ×${fmt(l.quantity)}\n§71個 ${fmt(l.unit_price)} ・ 計 ${fmt(l.quantity * l.unit_price)} ${currency}`), iconOf(l.item));
  }
  form.button('§a新しく出品する', 'textures/ui/icon_book_writable');
  form.button('§7メニューへ');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  if (sel === listings.length) return later(() => openListMenu(player));
  if (sel > listings.length) return later(() => openShop(player));

  const l = listings[sel];
  const yes = await confirm(
    player,
    '§l出品の取り下げ',
    raw(nameParts(l.item, l.name_key), ` ×${fmt(l.quantity)}（1個 ${fmt(l.unit_price)} ${currency}）を取り下げますか？\n§7売れ残っている分がインベントリに戻ります。`),
    '§c取り下げる'
  );
  if (!yes) return later(() => openMyListings(player));
  const c = await api('POST', '/api/minecraft/market/cancel', { player: player.name, listing_id: l.id });
  if (!c.ok) {
    say(player, `§c${c.error}`);
  } else {
    later(() => giveNew(player, c.item, c.quantity));
    sayRaw(player, raw('取り下げました。', nameParts(l.item, l.name_key), ` ×${fmt(c.quantity)} を返却しました`));
  }
  later(() => openMyListings(player));
}

// ---------------- 購入 ----------------

/** 購入: 出品しているプレイヤーの一覧 */
export async function openBuyMenu(player) {
  if (remote.features.market === false) return say(player, '§cこのサーバーではマーケットがOFFです');
  const res = await api('GET', '/api/minecraft/market');
  if (!res.ok) return say(player, `§c${res.error}`);
  const online = new Set(onlineNames().map((n) => n.toLowerCase()));
  const sellers = new Map();
  for (const l of res.listings ?? []) {
    if (l.seller_mc_name.toLowerCase() === player.name.toLowerCase()) continue; // 自分の出品は「自分の出品」で
    const s = sellers.get(l.seller_mc_name) ?? { name: l.seller_mc_name, count: 0 };
    s.count += 1;
    sellers.set(l.seller_mc_name, s);
  }
  const list = [...sellers.values()];
  const form = new ActionFormData()
    .title('§l買取（購入）')
    .body(list.length ? 'お店（出品しているプレイヤー）を選んでください' : 'いま出品しているプレイヤーはいません');
  for (const s of list) {
    form.button(`§l${s.name}§r\n§7${s.count}件の出品${online.has(s.name.toLowerCase()) ? ' ・ §aオンライン' : ''}`, 'textures/ui/icon_steve');
  }
  form.button('§7メニューへ');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  if (sel >= list.length) return later(() => openShop(player));
  await openSellerShop(player, list[sel].name);
}

/** 購入: そのプレイヤーの出品（アイコン・名前・値段・在庫） */
export async function openSellerShop(player, sellerName) {
  const [res, bal] = await Promise.all([api('GET', `/api/minecraft/market?seller=${encodeURIComponent(sellerName)}`), getBalance(player)]);
  if (!res.ok) return say(player, `§c${res.error}`);
  const listings = res.listings ?? [];
  const currency = res.currency_name ?? remote.currency_name;
  const form = new ActionFormData()
    .title(`§l${sellerName} のお店`)
    .body(`${balanceLine(bal)}\n${listings.length ? '§7買うアイテムを選んでください' : '§7もう出品はありません'}`);
  for (const l of listings) {
    form.button(nameMsg(l.item, l.name_key, null, `\n§71個 §e${fmt(l.unit_price)} ${currency}§7 ・ 在庫 ${fmt(l.quantity)}個`), iconOf(l.item));
  }
  form.button('§7お店の一覧へ');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  if (sel >= listings.length) return later(() => openBuyMenu(player));
  await askBuy(player, sellerName, listings[sel], currency, bal);
}

/** 購入: 何個買うか → 確認 → 購入してアイテムを受け取る */
export async function askBuy(player, sellerName, l, currency, bal) {
  const affordable = bal.ok && bal.linked ? Math.floor(bal.balance / l.unit_price) : l.quantity;
  const form = new ModalFormData()
    .title(nameMsg(l.item, l.name_key, null, ' を買う'))
    .textField(
      `在庫 ${fmt(l.quantity)}個 ・ 1個 ${fmt(l.unit_price)} ${currency}\n§7所持金で買えるのは ${fmt(Math.min(affordable, l.quantity))}個まで\n§r何個買いますか？`,
      `1〜${l.quantity}`,
      { defaultValue: '1' }
    );
  const res = await showForm(player, form);
  if (!res || res.canceled) return later(() => openSellerShop(player, sellerName));
  const count = parseCount(res.formValues?.[0], l.quantity);
  if (!count) {
    say(player, `§c個数は1〜${l.quantity}で入力してください`);
    return later(() => askBuy(player, sellerName, l, currency, bal));
  }
  const total = count * l.unit_price;
  const yes = await confirm(
    player,
    '§l購入の確認',
    raw(
      `お店: §f${sellerName}\n§rアイテム: §f`,
      nameParts(l.item, l.name_key),
      [
        '',
        `§r個数: §f${fmt(count)}個（1個 ${fmt(l.unit_price)}）`,
        `§r合計: §e${fmt(total)} ${currency}`,
        bal.ok && bal.linked ? `§r購入後の所持金: §e${fmt(bal.balance - total)} ${currency}` : '',
      ].join('\n')
    ),
    '§a購入する'
  );
  if (!yes) return later(() => openSellerShop(player, sellerName));

  const r = await api('POST', '/api/minecraft/market/buy', {
    player: player.name,
    listing_id: l.id,
    quantity: count,
    unit_price: l.unit_price,
  });
  if (!r.ok) {
    say(player, `§c${r.error}`);
    return later(() => openSellerShop(player, sellerName));
  }
  later(() => giveNew(player, r.item, r.quantity));
  sayRaw(player, raw('§a購入しました！§r ', nameParts(l.item, l.name_key), ` ×${fmt(r.quantity)}（§e-${fmt(r.total)} ${r.currency_name}§r ・ 残高 ${fmt(r.balance)}）`));
  const seller = world.getAllPlayers().find((p) => p.name.toLowerCase() === sellerName.toLowerCase());
  if (seller) {
    sayRaw(
      seller,
      raw(`§b${player.name}§r が `, nameParts(l.item, l.name_key), ` ×${fmt(r.quantity)} を買いました（§e+${fmt(r.total)} ${r.currency_name}§r${r.left > 0 ? ` ・ 残り${fmt(r.left)}個` : ' ・ 売り切れ'}）`)
    );
  }
  later(() => openSellerShop(player, sellerName));
}

// ---------------- サーバーに即売り（ダッシュボードで決めた値段でサーバーが買う） ----------------

export const priceOf = (typeId) => remote.sell_prices.find((p) => p.item === typeId);

/**
 * サーバーに売る。先にアイテムを取り除いてからダッシュボードに売却を記録し、失敗したら返す（二重取りを防ぐ）。
 * system.run の中（インベントリを変更できる文脈）で呼ぶこと。
 */
export async function sellItems(player, typeId, count, preferSlot) {
  if (!remote.features.sell) return say(player, '§cこのサーバーではサーバー即売りがOFFです');
  const entry = priceOf(typeId);
  if (!entry) return say(player, `§c${typeId.replace(/^minecraft:/, '')} はサーバー即売りの対象ではありません（/manybot:shopsell で出品はできます）`);
  const container = inventoryOf(player);
  if (!container) return;
  // 名前や説明文を付けたもの（イベントの景品など）は売らない
  const n = Math.min(count, countItem(container, typeId, false, true));
  if (!(n >= 1)) return say(player, `§c${entry.label || typeId} を持っていません`);

  const taken = takeItems(container, typeId, n, { preferSlot, skipNamed: true });
  const res = await api('POST', '/api/minecraft/sell', { player: player.name, item: typeId, count: n });
  if (!res.ok) {
    later(() => {
      giveBack(player, taken);
      if (player.isValid) player.sendMessage(`${PREFIX}§c${res.error}（アイテムは返却しました）`);
    });
    return;
  }
  say(player, `${entry.label || typeId.replace(/^minecraft:/, '')} ×${n} をサーバーに売って §e+${fmt(res.earned)} ${res.currency_name}§r（残高 ${fmt(res.balance)}）`);
}

export function cmdSell(player, count) {
  // インベントリの操作は読み取り専用の文脈ではできないので system.run の中で行う
  later(() => {
    const container = inventoryOf(player);
    const item = container?.getItem(player.selectedSlotIndex);
    if (!item || isTerminal(item)) return say(player, '§c売りたいアイテムを手に持ってください（/manybot:shop でショップも開けます）');
    if (isNamed(item)) return say(player, '§c名前や説明文を付けたアイテムはサーバーに売れません');
    sellItems(player, item.typeId, count ?? countItem(container, item.typeId, false, true), player.selectedSlotIndex);
  });
}

export async function openServerBuyback(player) {
  const container = inventoryOf(player);
  if (!container) return;
  const bal = await getBalance(player);
  const currency = bal.currency_name ?? remote.currency_name;
  const entries = remote.sell_prices.map((e) => ({ entry: e, owned: countItem(container, e.item, false, true) }));
  entries.sort((a, b) => Number(b.owned > 0) - Number(a.owned > 0));

  const form = new ActionFormData().title('§lサーバーに即売り').body(`${balanceLine(bal)}\n§7決まった値段ですぐに売れます`);
  for (const { entry, owned } of entries) {
    form.button(nameMsg(entry.item, null, entry.label, `  ×${owned}\n§7${fmt(entry.price)} ${currency} / 個`), iconOf(entry.item));
  }
  form.button('§7メニューへ');
  const sel = picked(await showForm(player, form));
  if (sel === null) return;
  if (sel >= entries.length) return later(() => openShop(player));
  const { entry, owned } = entries[sel];
  if (owned < 1) {
    say(player, `§c${entry.label || entry.item.replace(/^minecraft:/, '')} を持っていません`);
    return later(() => openServerBuyback(player));
  }
  const options = [...new Set([1, 16, 64].filter((n) => n < owned).concat(owned))];
  const amountForm = new ActionFormData()
    .title('§l個数を選ぶ')
    .body(`所持: ${owned}個 ・ 1個 ${fmt(entry.price)} ${currency}`);
  for (const n of options) amountForm.button(`${n === owned ? '全部 ' : ''}${n}個\n§7→ ${fmt(n * entry.price)} ${currency}`);
  amountForm.button('§7戻る');
  const a = picked(await showForm(player, amountForm));
  if (a === null) return;
  if (a >= options.length) return later(() => openServerBuyback(player));
  later(() => sellItems(player, entry.item, options[a]));
}
