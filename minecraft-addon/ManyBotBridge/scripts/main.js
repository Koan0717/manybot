// ManyBot Bridge — ManyBot ダッシュボードとマイクラ（統合版 BDS）をつなぐアドオン
//
// - 60秒ごとにハートビートを送り、ダッシュボードに「接続中」・オンラインのプレイヤー・アドオンのバージョンを表示させる
// - ワールドへの参加・退出をダッシュボードに送り、設定したDiscordチャンネルにログを流す
// - マイクラ内の通貨は Discord サーバーの通貨（ManyBot の所持金）そのもの。
//   /manybot:link で Discord と連携し、/manybot:balance・/manybot:pay・/manybot:sell で使う
// - 情報端末（/manybot:terminal でもらえる）を使う（PCは右クリック・スマホは長押し・それ以外は使用ボタン）と
//   プロフィール・ショップ・ロビーへテレポートのメニューが開く
// - ショップ（/manybot:shop）
//   - 売却（出品・/manybot:shopsell）と 買取（プレイヤーの出品を買う・/manybot:shopbuy）。代金は鯖内通貨
//   - サーバーに即売り: ダッシュボードで決めた値段でサーバーがすぐ買う（/manybot:sell）
// - コマンドブロックや他のアドオンからは /scriptevent manybot:adjust {"player":"名前","amount":100,"reason":"クエスト報酬"}
//
// - Discordの「運営管理者ロール」を持つ人として連携しているプレイヤーには OP を付ける（外れたら外す）
//
// 設定は BDS の config/default/variables.json（manybot_url）と secrets.json（manybot_api_key）に置く。
//
// ファイル構成（このファイルはイベントとコマンドの登録・ハートビート・起動だけ）
//   core.js        設定・ダッシュボードへの HTTP・ダッシュボードから受け取った設定・チャット
//   account.js     連携コード・残高・送金のコマンド
//   inventory.js   情報端末の見分け方・出品できるアイテムか・アイテムを数える／取り除く／渡す
//   itemDisplay.js ボタンのアイコンとアイテム名
//   forms.js       画面の共通処理（出し直し・確認画面・個数の読み取り）
//   shop.js        ショップ（出品・取り下げ・購入・サーバーに即売り）
//   terminal.js    情報端末のメニュー・プロフィール
//   lobby.js       ロビーへのテレポートと戦闘中の禁止
//   operators.js   OP（運営管理者ロール）の付け外し
import { system, world, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus } from '@minecraft/server';
import {
  ADDON_VERSION,
  SCRIPT_API_VERSION,
  HEARTBEAT_TICKS,
  baseUrl,
  serverName,
  usesSecret,
  loadConfig,
  remote,
  setRemote,
  api,
  onlineNames,
  fmt,
  say,
  later,
} from './core.js';
import { cmdBalance, cmdLink, cmdPay } from './account.js';
import { lastCombat, recordCombat, teleportLobby } from './lobby.js';
import { syncAllOperators, syncOperator } from './operators.js';
import { cmdSell, openBuyMenu, openListMenu, openShop } from './shop.js';
import { giveTerminal, onTerminalUse, openProfile, openTerminal } from './terminal.js';

// ------------------------------------------------------------
// ハートビート（60秒ごと）
// ------------------------------------------------------------
async function heartbeat() {
  const res = await api('POST', '/api/minecraft/heartbeat', {
    addon_version: ADDON_VERSION,
    server_name: serverName,
    players: onlineNames(),
    info: { server_net: true, server_admin: usesSecret, script_api: SCRIPT_API_VERSION },
  });
  if (res.ok) {
    setRemote({
      currency_name: res.currency_name ?? remote.currency_name,
      features: res.features ?? remote.features,
      sell_prices: Array.isArray(res.sell_prices) ? res.sell_prices : remote.sell_prices,
      lobby: res.lobby ?? null,
      operators: Array.isArray(res.operators) ? res.operators : null,
    });
    syncAllOperators();
  } else {
    console.warn(`[ManyBot] heartbeat failed: ${res.error}`);
  }
}

// ------------------------------------------------------------
// 入退出
// ------------------------------------------------------------
world.afterEvents.playerSpawn.subscribe(async (ev) => {
  if (!ev.initialSpawn) return;
  const player = ev.player;
  const name = player.name;
  const res = await api('POST', '/api/minecraft/events', { type: 'join', player: name, online: onlineNames() });
  if (!res.ok) return;
  if (typeof res.is_staff === 'boolean') syncOperator(player, res.is_staff);
  if (res.linked && res.balance != null) {
    say(player, `おかえりなさい！ 所持金: §e${fmt(res.balance)} ${res.currency_name ?? remote.currency_name}`);
  } else if (!res.linked) {
    say(player, '§7Discordと連携すると、サーバーの通貨をマイクラ内で使えます → §b/manybot:link');
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  lastCombat.delete(ev.playerId);
  api('POST', '/api/minecraft/events', { type: 'leave', player: ev.playerName, online: onlineNames(ev.playerName) });
});

// 戦闘（ロビーへのテレポート禁止）と、情報端末を使ったとき
world.afterEvents.entityHurt.subscribe(recordCombat);
world.beforeEvents.itemUse.subscribe(onTerminalUse);

// ------------------------------------------------------------
// コマンド
// ------------------------------------------------------------
function asPlayer(origin) {
  const e = origin.sourceEntity;
  return e && e.typeId === 'minecraft:player' ? e : null;
}

const ok = () => ({ status: CustomCommandStatus.Success });
const playerOnly = () => ({ status: CustomCommandStatus.Failure, message: 'プレイヤーだけが使えるコマンドです' });

system.beforeEvents.startup.subscribe((init) => {
  const reg = init.customCommandRegistry;
  reg.registerCommand(
    { name: 'manybot:link', description: 'Discord（ManyBot）とアカウントを連携するコードを表示します', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      cmdLink(p);
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:balance', description: '所持金（Discordサーバーと共通の通貨）を表示します', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      cmdBalance(p);
      return ok();
    }
  );
  reg.registerCommand(
    {
      name: 'manybot:pay',
      description: '連携済みのプレイヤーに通貨を送金します',
      permissionLevel: CommandPermissionLevel.Any,
      mandatoryParameters: [
        { name: 'player', type: CustomCommandParamType.String },
        { name: 'amount', type: CustomCommandParamType.Integer },
      ],
    },
    (origin, to, amount) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      cmdPay(p, to, amount);
      return ok();
    }
  );
  reg.registerCommand(
    {
      name: 'manybot:sell',
      description: '手に持ったアイテムをサーバーに即売りします（個数省略で全部）',
      permissionLevel: CommandPermissionLevel.Any,
      optionalParameters: [{ name: 'count', type: CustomCommandParamType.Integer }],
    },
    (origin, count) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      cmdSell(p, count);
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:shop', description: 'ショップのメニューを開きます（売却・買取・自分の出品・サーバーに即売り）', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      later(() => openShop(p));
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:shopsell', description: '売却: アイテムを出品します（何を・何個・1個いくらで売るか）', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      later(() => openListMenu(p));
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:shopbuy', description: '買取: 出品しているプレイヤーを選んで、アイテムを買います', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      later(() => openBuyMenu(p));
      return ok();
    }
  );
  // 情報端末をもらう（/manybot:shopitem は以前の名前。そのまま使えるように残す）
  for (const name of ['manybot:terminal', 'manybot:shopitem']) {
    reg.registerCommand(
      { name, description: '情報端末（プロフィール・ショップ・ロビーへ）をもらいます', permissionLevel: CommandPermissionLevel.Any },
      (origin) => {
        const p = asPlayer(origin);
        if (!p) return playerOnly();
        giveTerminal(p);
        return ok();
      }
    );
  }
  reg.registerCommand(
    { name: 'manybot:menu', description: '情報端末のメニューを開きます', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      later(() => openTerminal(p));
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:profile', description: 'プロフィール（Discordとの連携・所持金・ロール）を表示します', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      later(() => openProfile(p));
      return ok();
    }
  );
  reg.registerCommand(
    { name: 'manybot:lobby', description: 'ロビーにテレポートします', permissionLevel: CommandPermissionLevel.Any },
    (origin) => {
      const p = asPlayer(origin);
      if (!p) return playerOnly();
      teleportLobby(p);
      return ok();
    }
  );
});

// コマンドブロック・他のアドオンからの残高増減
//   /scriptevent manybot:adjust {"player":"Steve","amount":100,"reason":"クエスト報酬"}
system.afterEvents.scriptEventReceive.subscribe(async (ev) => {
  if (ev.id !== 'manybot:adjust') return;
  let data;
  try {
    data = JSON.parse(ev.message);
  } catch {
    return console.warn('[ManyBot] manybot:adjust のメッセージはJSONで指定してください');
  }
  const res = await api('POST', '/api/minecraft/adjust', data);
  const target = world.getAllPlayers().find((p) => p.name === data?.player);
  if (!res.ok) {
    console.warn(`[ManyBot] adjust failed: ${res.error}`);
    if (target) say(target, `§c${res.error}`);
    return;
  }
  if (target) {
    const sign = res.amount > 0 ? '+' : '';
    say(target, `§e${sign}${fmt(res.amount)} ${res.currency_name}§r${data.reason ? `（${data.reason}）` : ''} 残高 ${fmt(res.balance)}`);
  }
});

// ------------------------------------------------------------
// 起動
// ------------------------------------------------------------
system.run(async () => {
  loadConfig();
  await heartbeat();
  system.runInterval(heartbeat, HEARTBEAT_TICKS);
  console.info(`[ManyBot] Bridge v${ADDON_VERSION} started (${baseUrl || 'URL未設定'})`);
});
