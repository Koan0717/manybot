// OP（運営管理者ロール）: Discord で運営なら OP を付け、外れたら（アドオンが付けた）OP を外す
import { world, CommandPermissionLevel } from '@minecraft/server';
import { api, later, remote, say } from './core.js';

export const OP_PROP = 'manybot:op_granted'; // アドオンが付けたOPか（自分で付けたものだけ外す）
export const opReported = new Map(); // プレイヤー名 → 最後にダッシュボードへ送った状態（変わったときだけ送る）

export function isOperator(player) {
  try {
    if (typeof player.isOp === 'function') return player.isOp();
  } catch {}
  try {
    if (player.commandPermissionLevel !== undefined) return player.commandPermissionLevel >= CommandPermissionLevel.GameDirectors;
  } catch {}
  return false;
}

/** OPを付ける・外す。このバージョンのBDSで付けられなければ false */
export function setOperator(player, on) {
  try {
    if (typeof player.setOp === 'function') player.setOp(on);
    else if (player.commandPermissionLevel !== undefined) {
      player.commandPermissionLevel = on ? CommandPermissionLevel.GameDirectors : CommandPermissionLevel.Any;
    }
  } catch (e) {
    console.warn(`[ManyBot] OPを変更できませんでした (${player.name}): ${e}`);
  }
  return isOperator(player) === on;
}

export function reportOp(player, status) {
  if (opReported.get(player.name) === status) return;
  opReported.set(player.name, status);
  api('POST', '/api/minecraft/op', { player: player.name, status });
}

/** 運営なら OP を付け、運営でなくなったら（アドオンが付けた）OP を外す */
export function syncOperator(player, shouldBeOp) {
  later(() => {
    if (!player.isValid) return;
    const grantedByUs = player.getDynamicProperty(OP_PROP) === true;
    if (shouldBeOp) {
      if (isOperator(player)) return reportOp(player, 'granted');
      if (setOperator(player, true)) {
        player.setDynamicProperty(OP_PROP, true);
        reportOp(player, 'granted');
        say(player, '§6運営ロールを確認したので、OP権限を付与しました');
      } else {
        reportOp(player, 'unsupported');
        console.warn(`[ManyBot] ${player.name} は運営ですが、このBDSではスクリプトからOPを付けられません。コンソールで op "${player.name}" を実行してください`);
      }
    } else if (grantedByUs) {
      if (setOperator(player, false)) {
        player.setDynamicProperty(OP_PROP, false);
        reportOp(player, 'revoked');
        say(player, '§7運営ロールが外れたため、OP権限を外しました');
      } else {
        reportOp(player, 'failed');
      }
    }
  });
}

export function syncAllOperators() {
  if (!remote.operators) return;
  const ops = new Set(remote.operators.map((n) => n.toLowerCase()));
  for (const p of world.getAllPlayers()) syncOperator(p, ops.has(p.name.toLowerCase()));
}
