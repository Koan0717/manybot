/**
 * アドオン（scripts/main.js）を作り物のマイクラの上で動かし、場面ごとに「何が起きたか」の記録を返す。
 * アドオンは読み込んだ時点でイベントを登録し、状態（ダッシュボードの設定・戦闘中の記録・OPの報告）をモジュール内に持つので、
 * 1回だけ読み込み、場面を順に進める（前の場面の状態を引き継ぐ）。
 */
import { harness, FakePlayer, ItemStack } from './fake-minecraft.mjs';

const MAIN = new URL('../ManyBotBridge/scripts/main.js', import.meta.url).href;

export async function settle() {
  for (let i = 0; i < 500; i++) {
    await new Promise((r) => setImmediate(r));
    if (harness.queue.length === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (harness.queue.length === 0) return;
    }
    for (const fn of harness.queue.splice(0)) {
      Promise.resolve()
        .then(fn)
        .catch((e) => harness.trace.push(['例外', String(e)]));
    }
  }
  throw new Error('処理が終わらない');
}

const item = (typeId, n = 1, opts = {}) => {
  const it = new ItemStack(typeId, n);
  if (opts.name) it.nameTag = opts.name;
  if (opts.lore) it.setLore(opts.lore);
  if (opts.enchant) it._enchants = [{ type: 'sharpness', level: 1 }];
  if (opts.damage) it._damage = opts.damage;
  return it;
};
const fill = (player, slots) => {
  for (const [i, it] of Object.entries(slots)) player.container.slots[Number(i)] = it;
};
const run = (name, player, ...args) => {
  const r = harness.commands[name](player ? { sourceEntity: player } : { sourceEntity: undefined }, ...args);
  harness.trace.push(['コマンドの戻り値', name, r]);
};
const heartbeat = async (json, status = 200) => {
  harness.routes['Post /api/minecraft/heartbeat'] = { status, json };
  await harness.intervals[0]();
  await settle();
};
const balance = (json) => (harness.routes['Get /api/minecraft/balance'] = { json });

const H1 = {
  currency_name: 'ゴールド',
  features: { pay: true, sell: true, market: true },
  sell_prices: [
    { item: 'minecraft:diamond', price: 50, label: 'ダイヤ' },
    { item: 'minecraft:dirt', price: 1 },
    { item: 'minecraft:oak_log', price: 5 },
  ],
  lobby: { x: 10.5, y: 64, z: -3, dimension: 'minecraft:nether' },
  operators: ['steve'],
};
const LINKED = { linked: true, balance: 1000, currency_name: 'ゴールド' };

let steve, alex;

const SCENARIOS = {
  async 起動() {
    harness.config = {
      variables: { manybot_url: 'https://dash.example/', manybot_server_name: 'テスト鯖' },
      secrets: { manybot_api_key: 'SECRET-KEY' },
    };
    steve = new FakePlayer('Steve');
    alex = new FakePlayer('Alex', { op: 'level', isOp: true });
    alex.props['manybot:op_granted'] = true;
    harness.players = [steve, alex];
    harness.routes['Post /api/minecraft/heartbeat'] = { json: H1 };
    await import(MAIN);
    harness.trace.push(['登録されたイベント', Object.keys(harness.subs).sort()]);
    harness.subs.startup({
      customCommandRegistry: {
        registerCommand(def, cb) {
          harness.commands[def.name] = cb;
          harness.trace.push(['コマンド登録', def]);
        },
      },
    });
    await settle();
  },

  async ハートビート() {
    await heartbeat({ error: '止まっています' }, 503);
    harness.routes['Post /api/minecraft/heartbeat'] = 'throw';
    await harness.intervals[0]();
    await settle();
    // 返事に入っていない項目は前の値のまま（ロビーと運営の一覧は消える）
    await heartbeat({ currency_name: null, sell_prices: 'x' });
    harness.trace.push(['ロビーなし'], ['/manybot:lobby']);
    run('manybot:lobby', steve);
    await settle();
    await heartbeat(H1);
  },

  async 参加と退出() {
    const bob = new FakePlayer('Bob');
    harness.players.push(bob);
    harness.routes['Post /api/minecraft/events'] = (b) =>
      b.type === 'leave' ? { json: {} } : b.player === 'Steve' ? { json: { linked: true, balance: 1234567, is_staff: true } } : { json: { linked: false, is_staff: false } };
    harness.subs.playerSpawn({ initialSpawn: true, player: steve });
    await settle();
    harness.subs.playerSpawn({ initialSpawn: true, player: bob });
    await settle();
    harness.subs.playerSpawn({ initialSpawn: false, player: bob });
    await settle();
    harness.routes['Post /api/minecraft/events'] = { status: 500, json: {} };
    harness.subs.playerSpawn({ initialSpawn: true, player: bob });
    await settle();
    bob.isValid = false;
    harness.subs.playerLeave({ playerId: bob.id, playerName: 'Bob' });
    await settle();
    harness.players.pop();
  },

  async 連携_残高_送金() {
    harness.routes['Post /api/minecraft/link'] = { json: { code: '123456', expires_in: 300, already_linked_to: 'someone' } };
    run('manybot:link', steve);
    await settle();
    harness.routes['Post /api/minecraft/link'] = { json: { code: '654321' } };
    run('manybot:link', steve);
    await settle();
    harness.routes['Post /api/minecraft/link'] = { status: 429, json: { error: '少し待ってください' } };
    run('manybot:link', steve);
    await settle();
    balance({ linked: false });
    run('manybot:balance', steve);
    await settle();
    balance({ linked: true, balance: 9876, currency_name: 'ゴールド' });
    run('manybot:balance', steve);
    await settle();
    harness.routes['Get /api/minecraft/balance'] = { status: 500, raw: 'not json' };
    run('manybot:balance', steve);
    await settle();
    harness.routes['Post /api/minecraft/pay'] = { json: { to: 'alex', amount: 300, currency_name: 'ゴールド', balance: 700 } };
    run('manybot:pay', steve, 'alex', 300);
    await settle();
    harness.routes['Post /api/minecraft/pay'] = { json: { to: 'Nobody', amount: 1, currency_name: 'ゴールド', balance: 699 } };
    run('manybot:pay', steve, 'Nobody', 1);
    await settle();
    harness.routes['Post /api/minecraft/pay'] = { status: 400, json: { error: '残高が足りません' } };
    run('manybot:pay', steve, 'alex', 99999);
    await settle();
    for (const name of Object.keys(harness.commands)) run(name, null);
  },

  async 手に持ったアイテムを即売り() {
    fill(steve, { 0: item('minecraft:diamond', 10), 3: item('minecraft:diamond', 5), 4: item('minecraft:diamond', 2, { name: '特別' }) });
    harness.routes['Post /api/minecraft/sell'] = (b) => ({ json: { earned: b.count * 50, currency_name: 'ゴールド', balance: 5000 } });
    run('manybot:sell', steve, 12);
    await settle();
    // 個数を省くと、手に持っている種類を全部売る（名前や説明文を付けたものは売らない）
    steve.selectedSlotIndex = 3;
    run('manybot:sell', steve);
    await settle();
    // 名前を付けたものを手に持っていたら売らない
    steve.selectedSlotIndex = 4;
    run('manybot:sell', steve);
    await settle();
    steve.selectedSlotIndex = 0;
    harness.routes['Post /api/minecraft/sell'] = { status: 400, json: { error: '上限です' } };
    fill(steve, { 0: item('minecraft:oak_log', 3) });
    run('manybot:sell', steve);
    await settle();
    fill(steve, { 0: item('minecraft:stone', 3) });
    run('manybot:sell', steve, 1);
    await settle();
    steve.container.slots[0] = undefined;
    run('manybot:sell', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    steve.container.slots.fill(undefined);
    // メニューの即売りでも、名前を付けたものは持っている数に入れない
    fill(steve, { 0: item('minecraft:diamond', 2, { name: '景品' }), 1: item('minecraft:diamond', 1) });
    balance(LINKED);
    harness.answers = [3, 0, 0];
    run('manybot:shop', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    steve.container.slots.fill(undefined);
  },

  async 情報端末() {
    steve.container.slots.fill(item('minecraft:stone', 64));
    run('manybot:terminal', steve);
    await settle();
    steve.container.slots.fill(undefined);
    run('manybot:terminal', steve);
    await settle();
    run('manybot:shopitem', steve);
    await settle();
    const terminal = steve.container.getItem(0);
    harness.trace.push(['持ち物', steve.container.contents()]);
    // 名前を変えた情報端末・以前のショップ端末も使える。ほかのコンパスは使えない
    const old = item('minecraft:compass', 1, { name: '改名', lore: ['§r§8manybot:shop'] });
    for (const it of [item('minecraft:compass'), old]) {
      const ev = { itemStack: it, source: steve, cancel: false };
      harness.subs.itemUse(ev);
      harness.trace.push(['使った', it.describe(), 'cancel', ev.cancel]);
      await settle();
    }
    balance(LINKED);
    harness.routes['Get /api/minecraft/profile'] = {
      json: { linked: true, mc_name: 'Steve', discord_name: 'すてぃーぶ', in_guild: false, balance: 1000, currency_name: 'ゴールド',
              tc: { level: 3, xp: 40, next_xp: 100 }, vc: { level: 1, xp: 0, next_xp: 50 }, listings: 2, is_staff: true, roles: ['運営', 'メンバー'], linked_at: '2026-01-02T03:04:05Z' },
    };
    harness.answers = [0, 0, 3];
    const ev = { itemStack: terminal, source: steve, cancel: false };
    harness.subs.itemUse(ev);
    harness.trace.push(['cancel', ev.cancel]);
    await settle();
    // 未連携ならプロフィールから連携コードを出せる
    harness.routes['Get /api/minecraft/profile'] = { json: { linked: false } };
    harness.routes['Post /api/minecraft/link'] = { json: { code: '111111', expires_in: 600 } };
    harness.answers = [0];
    run('manybot:profile', steve);
    await settle();
    harness.routes['Get /api/minecraft/profile'] = { json: { linked: true, mc_name: 'Steve', discord_id: '42', in_guild: true, balance: 0, currency_name: 'ゴールド',
      tc: { level: 0, xp: 0, next_xp: 1 }, vc: { level: 0, xp: 0, next_xp: 1 }, listings: 0, is_staff: false, roles: [] } };
    harness.answers = ['close'];
    run('manybot:profile', steve);
    await settle();
    harness.routes['Get /api/minecraft/profile'] = { status: 500, json: { error: '取得できません' } };
    balance({ linked: false });
    harness.answers = [0, 0];
    run('manybot:menu', steve);
    await settle();
    steve.container.slots.fill(undefined);
  },

  async 出品() {
    fill(steve, {
      0: item('minecraft:diamond', 20), 1: item('minecraft:diamond', 5, { name: '名前つき' }), 2: item('minecraft:diamond_sword'),
      3: item('minecraft:potion'), 4: item('minecraft:dirt', 64), 5: item('minecraft:dirt', 3, { enchant: true }),
      6: item('minecraft:oak_log', 4, { damage: 1 }), 7: item('minecraft:compass', 1, { lore: ['§r§8manybot:terminal'] }), 8: item('minecraft:diamond', 7),
    });
    balance(LINKED);
    harness.routes['Post /api/minecraft/market/list'] = (b) => ({ json: { listing_id: 'L9', currency_name: 'ゴールド', ...b } });
    harness.routes['Get /api/minecraft/market?seller=Steve'] = { json: { listings: [], currency_name: 'ゴールド' } };
    harness.answers = [0, ['999', '10'], ['15', '0'], ['15', '100'], 1, ['15', '100'], 0, 'close'];
    run('manybot:shopsell', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    // 出品に失敗したらアイテムを返す
    harness.routes['Post /api/minecraft/market/list'] = { status: 400, json: { error: '出品の上限です' } };
    harness.answers = [1, ['64', '1'], 0];
    run('manybot:shopsell', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    // 確認中にアイテムが減っていたら出品しない
    const drop = () => {
      steve.container.slots[0] = undefined;
      return 0;
    };
    harness.answers = [0, ['12', '5'], drop, 'close'];
    run('manybot:shopsell', steve);
    await settle();
    // 戻るでショップへ、閉じたら終わり
    harness.answers = [2, 'close'];
    run('manybot:shopsell', steve);
    await settle();
    steve.container.slots.fill(undefined);
    harness.answers = ['close'];
    run('manybot:shopsell', steve);
    await settle();
  },

  async 自分の出品と取り下げ() {
    balance(LINKED);
    harness.routes['Get /api/minecraft/market?seller=Steve'] = {
      json: { currency_name: 'ゴールド', listings: [
        { id: 'L1', item: 'minecraft:diamond', name_key: 'item.diamond.name', quantity: 130, unit_price: 100 },
        { id: 'L2', item: 'mod:thing', name_key: null, quantity: 1, unit_price: 5 },
      ] },
    };
    harness.routes['Post /api/minecraft/market/cancel'] = (b) => (b.listing_id === 'L1' ? { json: { item: 'minecraft:diamond', quantity: 130 } } : { status: 404, json: { error: 'もう売れました' } });
    harness.answers = [2, 0, 1, 0, 0, 1, 0, 'close'];
    run('manybot:shop', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    harness.answers = [2, 2, 'close'];
    run('manybot:shop', steve);
    await settle();
    harness.answers = [2, 3, 'close'];
    run('manybot:shop', steve);
    await settle();
    harness.routes['Get /api/minecraft/market?seller=Steve'] = { status: 500, json: { error: 'DBエラー' } };
    harness.answers = [2];
    run('manybot:shop', steve);
    await settle();
    steve.container.slots.fill(undefined);
  },

  async 購入() {
    harness.routes['Get /api/minecraft/market'] = {
      json: { listings: [
        { id: 'A1', seller_mc_name: 'Alex', item: 'minecraft:oak_log', quantity: 10, unit_price: 30 },
        { id: 'A2', seller_mc_name: 'Alex', item: 'minecraft:dirt', quantity: 1, unit_price: 1 },
        { id: 'S1', seller_mc_name: 'steve', item: 'minecraft:diamond', quantity: 1, unit_price: 1 },
        { id: 'Z1', seller_mc_name: 'Zed', item: 'minecraft:diamond', quantity: 2, unit_price: 9 },
      ] },
    };
    harness.routes['Get /api/minecraft/market?seller=Alex'] = {
      json: { currency_name: 'ゴールド', listings: [
        { id: 'A1', item: 'minecraft:oak_log', name_key: 'tile.log.oak.name', quantity: 100, unit_price: 30 },
        { id: 'A2', item: 'minecraft:dirt', name_key: null, quantity: 1, unit_price: 1 },
      ] },
    };
    balance({ linked: true, balance: 100, currency_name: 'ゴールド' });
    harness.routes['Post /api/minecraft/market/buy'] = (b) => ({ json: { item: 'minecraft:oak_log', quantity: b.quantity, total: b.quantity * 30, currency_name: 'ゴールド', balance: 10, left: 70 } });
    harness.answers = [0, 0, ['abc'], ['70'], 1, 0, ['70'], 0, 'close'];
    run('manybot:shopbuy', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    steve.container.slots.fill(undefined);
    harness.routes['Post /api/minecraft/market/buy'] = { json: { item: 'minecraft:dirt', quantity: 1, total: 1, currency_name: 'ゴールド', balance: 9, left: 0 } };
    balance({ linked: false });
    harness.answers = [0, 1, ['1'], 0, 2, 2, 'close'];
    run('manybot:shopbuy', steve);
    await settle();
    harness.routes['Get /api/minecraft/market?seller=Zed'] = {
      json: { currency_name: 'ゴールド', listings: [{ id: 'Z1', item: 'minecraft:diamond', name_key: 'item.diamond.name', quantity: 2, unit_price: 9 }] },
    };
    harness.routes['Post /api/minecraft/market/buy'] = { status: 409, json: { error: '売り切れました' } };
    harness.answers = [1, 0, ['1'], 0, 'close'];
    run('manybot:shopbuy', steve);
    await settle();
    harness.routes['Get /api/minecraft/market'] = { status: 500, json: { error: '取得できません' } };
    run('manybot:shopbuy', steve);
    await settle();
    steve.container.slots.fill(undefined);
  },

  async サーバーに即売り_メニュー() {
    fill(steve, { 0: item('minecraft:oak_log', 70), 1: item('minecraft:dirt', 3) });
    balance(LINKED);
    harness.routes['Post /api/minecraft/sell'] = (b) => ({ json: { earned: b.count, currency_name: 'ゴールド', balance: 1 } });
    // 持っているもの（原木・土）が先に並ぶ。原木を 64 個売る
    harness.answers = [3, 1, 2];
    run('manybot:shop', steve);
    await settle();
    // 持っていないダイヤを選ぶ → 土を選んで個数の画面から戻る → メニューへ
    harness.answers = [3, 2, 0, 2, 3, 'close'];
    run('manybot:shop', steve);
    await settle();
    harness.trace.push(['持ち物', steve.container.contents()]);
    steve.container.slots.fill(undefined);
  },

  async 機能がOFF() {
    await heartbeat({ ...H1, features: { pay: false, sell: false, market: false }, sell_prices: [] });
    for (const c of ['manybot:shop', 'manybot:shopsell', 'manybot:shopbuy']) {
      run(c, steve);
      await settle();
    }
    run('manybot:pay', steve, 'alex', 1);
    fill(steve, { 0: item('minecraft:diamond', 1) });
    run('manybot:sell', steve);
    await settle();
    // 即売りだけ ON（マーケットは OFF）のショップ
    await heartbeat({ ...H1, features: { pay: true, sell: true, market: false } });
    balance(LINKED);
    harness.answers = [1, 'close'];
    run('manybot:shop', steve);
    await settle();
    steve.container.slots.fill(undefined);
    await heartbeat(H1);
  },

  async ロビー() {
    harness.now = 1_700_000_000_000;
    run('manybot:lobby', steve);
    await settle();
    harness.subs.entityHurt({ hurtEntity: { typeId: 'minecraft:zombie', id: 'z' }, damageSource: { damagingEntity: steve } });
    run('manybot:lobby', steve);
    await settle();
    harness.now += 15_000;
    run('manybot:lobby', steve);
    await settle();
    harness.subs.entityHurt({ hurtEntity: alex, damageSource: {} });
    harness.now += 14_999;
    run('manybot:lobby', alex);
    harness.subs.entityHurt({ hurtEntity: steve, damageSource: { damagingEntity: steve } });
    run('manybot:lobby', steve);
    await settle();
    harness.now += 20_000;
    steve.teleport = () => { throw new Error('チャンクが読み込まれていません'); };
    run('manybot:lobby', steve);
    await settle();
    delete steve.teleport;
    // 退出したら戦闘の記録は消える
    harness.subs.entityHurt({ hurtEntity: alex, damageSource: {} });
    harness.subs.playerLeave({ playerId: alex.id, playerName: 'Alex' });
    run('manybot:lobby', alex);
    await settle();
    // 情報端末のメニューから
    balance(LINKED);
    harness.answers = [2];
    run('manybot:menu', steve);
    await settle();
  },

  async 残高の増減_scriptevent() {
    harness.routes['Post /api/minecraft/adjust'] = (b) => ({ json: { amount: b.amount, currency_name: 'ゴールド', balance: 1100 } });
    harness.subs.scriptEventReceive({ id: 'manybot:adjust', message: '{"player":"Steve","amount":100,"reason":"クエスト報酬"}' });
    await settle();
    harness.subs.scriptEventReceive({ id: 'manybot:adjust', message: '{"player":"Steve","amount":-5}' });
    await settle();
    harness.subs.scriptEventReceive({ id: 'manybot:adjust', message: '{"player":"Offline","amount":5}' });
    await settle();
    harness.subs.scriptEventReceive({ id: 'manybot:adjust', message: 'not json' });
    harness.subs.scriptEventReceive({ id: 'other:event', message: '{}' });
    await settle();
    harness.routes['Post /api/minecraft/adjust'] = { status: 404, json: { error: '連携していません' } };
    harness.subs.scriptEventReceive({ id: 'manybot:adjust', message: '{"player":"Steve","amount":1}' });
    await settle();
  },

  async 画面を出せないときは待って出し直す() {
    balance(LINKED);
    harness.answers = ['busy', 'busy', 3];
    run('manybot:menu', steve);
    await settle();
    // 画面を出す前に抜けたら出さない
    harness.answers = ['busy'];
    run('manybot:menu', steve);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    steve.isValid = false;
    await settle();
    steve.isValid = true;
    // 20回待っても出せなければあきらめる
    harness.answers = Array(25).fill('busy');
    run('manybot:menu', steve);
    await settle();
    harness.trace.push(['残りの返事', harness.answers.length]);
    harness.answers = [];
  },

  async OP() {
    const carol = new FakePlayer('Carol', { op: 'broken' });
    const dave = new FakePlayer('Dave', { op: 'level' });
    const erin = new FakePlayer('Erin', { op: 'level', isOp: true });
    const frank = new FakePlayer('Frank', { op: 'broken', isOp: true });
    frank.props['manybot:op_granted'] = true;
    const gone = new FakePlayer('Gone');
    harness.players.push(carol, dave, erin, frank);
    harness.routes['Post /api/minecraft/op'] = { json: {} };
    await heartbeat({ ...H1, operators: ['Carol', 'DAVE', 'erin', 'steve'] });
    // 同じ状態はもう一度送らない
    await heartbeat({ ...H1, operators: ['Carol', 'DAVE', 'erin', 'steve'] });
    // 外れたら外す（自分で付けたものだけ）
    await heartbeat({ ...H1, operators: [] });
    gone.isValid = false;
    harness.routes['Post /api/minecraft/events'] = { json: { linked: true, balance: null, is_staff: true } };
    harness.subs.playerSpawn({ initialSpawn: true, player: gone });
    await settle();
    harness.players.splice(2);
    await heartbeat(H1);
  },
};

export async function runAll() {
  const out = {};
  const realNow = Date.now;
  const { warn, info } = console;
  Date.now = () => harness.now;
  console.warn = (...a) => harness.trace.push(['console.warn', ...a]);
  console.info = (...a) => harness.trace.push(['console.info', ...a]);
  try {
    for (const [name, fn] of Object.entries(SCENARIOS)) {
      harness.trace = [];
      harness.answers = [];
      await fn();
      await settle();
      out[name] = JSON.parse(JSON.stringify(harness.trace));
    }
  } finally {
    Date.now = realNow;
    Object.assign(console, { warn, info });
  }
  return out;
}
