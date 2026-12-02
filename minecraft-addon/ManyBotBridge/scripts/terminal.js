// 情報端末: メニュー（プロフィール・ショップ・ロビーへ）、プロフィール、端末を渡す・使ったとき
import { ActionFormData } from '@minecraft/server-ui';
import { api, fmt, later, remote, say } from './core.js';
import { cmdLink } from './account.js';
import { balanceLine, getBalance, picked, showForm } from './forms.js';
import { createTerminal, giveBack, inventoryOf, isTerminal } from './inventory.js';
import { teleportLobby } from './lobby.js';
import { openShop } from './shop.js';

// ---------------- 情報端末 ----------------

/** 情報端末のメニュー: プロフィール / ショップ / ロビーへテレポート */
export async function openTerminal(player) {
  const bal = await getBalance(player);
  const actions = [
    ['§lプロフィール§r\n§7Discordとの連携・所持金・ロール', 'textures/ui/icon_steve', () => openProfile(player)],
    ['§lショップ§r\n§7売却・買取・自分の出品', 'textures/items/emerald', () => openShop(player)],
  ];
  if (remote.lobby) actions.push(['§lロビーへテレポート§r\n§7ロビーに戻ります', 'textures/items/ender_pearl', () => teleportLobby(player)]);
  const form = new ActionFormData().title('§l情報端末').body(`§f${player.name}§r\n${balanceLine(bal)}`);
  for (const [text, icon] of actions) form.button(text, icon);
  form.button('§c閉じる');
  const sel = picked(await showForm(player, form));
  if (sel !== null && sel < actions.length) later(actions[sel][2]);
}

export async function openProfile(player) {
  const p = await api('GET', `/api/minecraft/profile?player=${encodeURIComponent(player.name)}`);
  const form = new ActionFormData().title('§lプロフィール');
  if (!p.ok) {
    form.body(`§c${p.error}`);
  } else if (!p.linked) {
    form.body(
      [
        `マイクラ: §f${player.name}`,
        '§rDiscord: §cまだ連携していません',
        '',
        '§7下の「Discordと連携する」でコードを出し、Webのメンバー画面（プロフィール → マイクラ連携）に入力してください。',
        '§7連携すると、サーバーの通貨をマイクラ内で使えるようになります。',
      ].join('\n')
    );
    form.button('§aDiscordと連携する', 'textures/ui/icon_book_writable');
  } else {
    const lines = [
      `マイクラ: §f${p.mc_name}`,
      `§rDiscord: §f${p.discord_name ?? p.discord_id}${p.in_guild ? '' : ' §c（サーバーにいません）'}`,
      `§r所持金: §e${fmt(p.balance)} ${p.currency_name}`,
      `§rテキストレベル: §fLv.${p.tc.level} §7(${fmt(p.tc.xp)}/${fmt(p.tc.next_xp)} XP)`,
      `§rボイスレベル: §fLv.${p.vc.level} §7(${fmt(p.vc.xp)}/${fmt(p.vc.next_xp)} XP)`,
      `§r出品中: §f${p.listings}件`,
      `§r権限: ${p.is_staff ? '§6運営（OP）' : '§fメンバー'}`,
      `§rロール: §7${p.roles.length ? p.roles.join('、') : 'なし'}`,
      p.linked_at ? `§r連携日: §7${new Date(p.linked_at).toLocaleDateString('ja-JP')}` : '',
    ];
    form.body(lines.filter(Boolean).join('\n'));
  }
  form.button('§7情報端末へ');
  const res = await showForm(player, form);
  const sel = picked(res);
  if (sel === null) return;
  if (p.ok && !p.linked && sel === 0) return cmdLink(player);
  later(() => openTerminal(player));
}

export function giveTerminal(player) {
  later(() => {
    const container = inventoryOf(player);
    if (!container) return;
    for (let i = 0; i < container.size; i++) {
      if (isTerminal(container.getItem(i))) return say(player, '情報端末はもう持っています');
    }
    giveBack(player, [createTerminal()]);
    say(player, '§b情報端末§rを渡しました。右クリック（スマホは長押し・それ以外は使用ボタン）でメニューが開きます');
  });
}

// 情報端末を使ったら（右クリック / 長押し / 使用ボタン）メニューを開く。コンパス本来の動作は止める
export function onTerminalUse(ev) {
  if (!isTerminal(ev.itemStack)) return;
  ev.cancel = true;
  const player = ev.source;
  later(() => openTerminal(player));
}
