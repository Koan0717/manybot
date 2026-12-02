// ロビーへのテレポートと、戦闘中のテレポート禁止
import { world } from '@minecraft/server';
import { later, remote, say } from './core.js';

/** 直近この時間内に戦闘（攻撃した／ダメージを受けた）があればロビーへテレポートできない */
export const COMBAT_COOLDOWN_MS = 15_000;
export const lastCombat = new Map(); // player.id → 最後に戦闘した時刻

export const isPlayer = (e) => !!e && e.typeId === 'minecraft:player';

// プレイヤーがダメージを受けたら（モブ・プレイヤーからの攻撃に加え、落下・溶岩・炎・溺れるなど原因を問わず）、
// またはプレイヤーが他のプレイヤー・モブを攻撃したら、そのプレイヤーを「戦闘中」にする。
// 弓などの飛び道具は撃った本人が damagingEntity になる
export function recordCombat(ev) {
  const victim = ev.hurtEntity;
  const attacker = ev.damageSource?.damagingEntity;
  const now = Date.now();
  try {
    if (isPlayer(victim)) lastCombat.set(victim.id, now);
    if (isPlayer(attacker) && attacker !== victim) lastCombat.set(attacker.id, now);
  } catch {}
}

export function inCombat(player) {
  const t = lastCombat.get(player.id);
  return t !== undefined && Date.now() - t < COMBAT_COOLDOWN_MS;
}

export function teleportLobby(player) {
  const lobby = remote.lobby;
  if (!lobby) return say(player, '§cロビーが設定されていません（ダッシュボードの「ロビー設定」）');
  if (inCombat(player)) return say(player, '§c戦闘中はテレポートできません。15秒後にまたお試しください。');
  later(() => {
    if (!player.isValid) return;
    try {
      player.teleport({ x: lobby.x, y: lobby.y, z: lobby.z }, { dimension: world.getDimension(lobby.dimension || 'minecraft:overworld') });
      say(player, 'ロビーにテレポートしました');
    } catch (e) {
      say(player, `§cテレポートできませんでした（${e}）`);
    }
  });
}
