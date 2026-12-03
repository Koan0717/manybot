// 画面（フォーム）の共通処理: 出し直し・選んだボタン・確認画面・個数の読み取り・所持金の行
import { system } from '@minecraft/server';
import { FormCancelationReason, MessageFormData } from '@minecraft/server-ui';
import { api, fmt } from './core.js';

/** チャット欄を閉じる前（コマンド直後）は画面を出せないので、閉じるまで少し待って出し直す */
export async function showForm(player, form) {
  for (let i = 0; i < 20; i++) {
    if (!player.isValid) return null;
    const res = await form.show(player);
    if (res.cancelationReason !== FormCancelationReason.UserBusy) return res;
    await new Promise((r) => system.runTimeout(r, 10));
  }
  return null;
}

export const picked = (res) => (res && !res.canceled && res.selection !== undefined ? res.selection : null);

/** 確認画面（「確定する」なら true） */
export async function confirm(player, title, body, yes = '§a確定する', no = 'やめる') {
  const res = await showForm(player, new MessageFormData().title(title).body(body).button1(yes).button2(no));
  return picked(res) === 0;
}

export function parseCount(raw, max) {
  const n = Number(String(raw ?? '').trim());
  return Number.isSafeInteger(n) && n >= 1 && n <= max ? n : null;
}

export async function getBalance(player) {
  return api('GET', `/api/minecraft/balance?player=${encodeURIComponent(player.name)}`);
}

export function balanceLine(bal) {
  if (!bal.ok) return `§c${bal.error}`;
  if (!bal.linked) return '§cまだDiscordと連携していません（/manybot:link）';
  return `所持金: §e${fmt(bal.balance)} ${bal.currency_name}`;
}
