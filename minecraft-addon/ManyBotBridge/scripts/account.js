// Discord との連携コード・残高・送金のコマンド
import { world } from '@minecraft/server';
import { api, fmt, remote, say } from './core.js';

export async function cmdLink(player) {
  const res = await api('POST', '/api/minecraft/link', { player: player.name });
  if (!res.ok) return say(player, `§c${res.error}`);
  const min = Math.round((res.expires_in ?? 600) / 60);
  say(
    player,
    `連携コード: §e§l${res.code}§r\n§7Webのメンバー画面（プロフィール → マイクラ連携）にこのコードを入力してください（${min}分間有効）` +
      (res.already_linked_to ? '\n§7※すでに連携済みです。入力すると連携先が置き換わります' : '')
  );
}

export async function cmdBalance(player) {
  const res = await api('GET', `/api/minecraft/balance?player=${encodeURIComponent(player.name)}`);
  if (!res.ok) return say(player, `§c${res.error}`);
  if (!res.linked) return say(player, '§cまだDiscordと連携していません → /manybot:link');
  say(player, `所持金: §e${fmt(res.balance)} ${res.currency_name}`);
}

export async function cmdPay(player, to, amount) {
  if (!remote.features.pay) return say(player, '§cこのサーバーではゲーム内送金がOFFです');
  const res = await api('POST', '/api/minecraft/pay', { from: player.name, to, amount });
  if (!res.ok) return say(player, `§c${res.error}`);
  say(player, `§b${res.to}§r に §e${fmt(res.amount)} ${res.currency_name}§r を送金しました（残高 ${fmt(res.balance)}）`);
  const target = world.getAllPlayers().find((p) => p.name.toLowerCase() === String(res.to).toLowerCase());
  if (target) say(target, `§b${player.name}§r から §e${fmt(res.amount)} ${res.currency_name}§r を受け取りました`);
}
