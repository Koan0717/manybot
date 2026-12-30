/**
 * RPG 第3弾（エンドコンテンツ5種）の共通サーバーDB処理。
 */
import type { Pool, PoolClient } from 'pg';
import { addItems, itemDefMap } from './inventory';
import type { RpgItemDef, RpgRank } from './items';
import { ensureRpgSchema, loadRpgProfile, loadRpgSave, loadRpgSettings, type RpgProfileView } from './server';
import { RPG_ATTRS, type RpgAttr, type RpgSettings } from './shared';
import { buildEndgameFighter, ENDGAME_MIN_CHAPTER, jstDateKey, jstWeekKey, type EndgameFighter } from './endgame';
import { LABYRINTH_DAILY_LIMIT } from './labyrinth';
import { RAID_DAILY_LIMIT, raidBossForWeek } from './raid';
import { COLOSSEUM_DAILY_LIMIT, COLOSSEUM_RANKS } from './colosseum';
import { LEGENDARY_RECIPES } from './legendary';

export type EndgameFail = { ok: false; error: string; status: number };

export interface EndgameMemberContext {
  ok: true;
  chapter: number;
  level: number;
  displayName: string;
  profile: RpgProfileView;
  fighter: EndgameFighter;
  settings: RpgSettings;
}

/** ストーリー第3章クリア（chapter >= 3）を検証し、戦闘ステータスを構築する */
export async function requireEndgameMember(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<EndgameMemberContext | EndgameFail> {
  await ensureRpgSchema(pool);
  const settings = await loadRpgSettings(pool, guildId);
  const [save, profile] = await Promise.all([
    loadRpgSave(pool, guildId, userId),
    loadRpgProfile(pool, guildId, userId, settings, rank, roles, downgraded),
  ]);
  const chapter = save?.chapter ?? 0;
  if (!save || chapter < ENDGAME_MIN_CHAPTER) {
    return {
      ok: false,
      error: 'ストーリー第3章（「虚無の魔導士ノクス」撃破）をクリアするとエンドコンテンツが解放されます',
      status: 403,
    };
  }
  const attr: RpgAttr = (RPG_ATTRS as readonly string[]).includes(save.attr) ? save.attr : 'fire';
  const displayName = (save.name || '').trim().slice(0, 20) || '冒険者';
  const fighter = buildEndgameFighter({
    user_id: userId,
    name: displayName,
    attr,
    level: save.lv,
    bonus: {
      hp: profile.bonus.hp + profile.gear_bonus.hp + profile.faction_bonus.hp,
      atk: profile.bonus.atk + profile.gear_bonus.atk + profile.faction_bonus.atk,
      def: profile.bonus.def + profile.gear_bonus.def + profile.faction_bonus.def,
      mag: profile.bonus.mag + profile.gear_bonus.mag + profile.faction_bonus.mag,
    },
    spd_bonus: profile.gear_spd + profile.faction_bonus.spd,
    learned: profile.spells,
    heal_rate: profile.heal_rate,
    faction: profile.faction,
    faction_skill: profile.faction_skill,
    faction_spells: profile.faction_spells,
    endure_once: profile.endure_once,
    first_strike_bonus: profile.first_strike_bonus,
  });
  return { ok: true, chapter, level: save.lv, displayName, profile, fighter, settings };
}

/** トランザクション内で通貨とアイテムを付与する */
export async function grantEndgameRewards(
  client: PoolClient,
  guildId: string,
  userId: string,
  currency: number,
  items: { item_id: string; qty: number }[],
  defs: Map<string, RpgItemDef>,
  source: string
): Promise<number | null> {
  if (items.length > 0) {
    await addItems(client, guildId, userId, items, defs, source);
  }
  if (currency > 0) {
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const r = await client.query(
      'UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance',
      [currency, guildId, userId]
    );
    return r.rows[0] ? Number(r.rows[0].balance) : null;
  }
  return null;
}

/** トランザクション内でスタック可能アイテム（素材・消耗品）を消費する */
export async function consumeStackableItem(
  client: PoolClient,
  guildId: string,
  userId: string,
  itemId: string,
  qty: number
): Promise<boolean> {
  if (qty <= 0) return true;
  const r = await client.query(
    `SELECT id::text AS id, qty FROM rpg_inventory
      WHERE guild_id = $1 AND user_id = $2 AND item_id = $3
      ORDER BY id LIMIT 1 FOR UPDATE`,
    [guildId, userId, itemId]
  );
  const row = r.rows[0];
  if (!row || Number(row.qty) < qty) return false;
  if (Number(row.qty) === qty) {
    await client.query('DELETE FROM rpg_inventory WHERE id = $1', [row.id]);
  } else {
    await client.query('UPDATE rpg_inventory SET qty = qty - $1 WHERE id = $2', [qty, row.id]);
  }
  return true;
}

/** トランザクション内で通貨を引き落とす（残高不足なら null） */
export async function chargeCurrency(
  client: PoolClient,
  guildId: string,
  userId: string,
  amount: number
): Promise<number | null> {
  if (amount <= 0) {
    const r = await client.query('SELECT balance FROM users WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
    return r.rows[0] ? Number(r.rows[0].balance) : 0;
  }
  await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
  const r = await client.query(
    'UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance',
    [amount, guildId, userId]
  );
  return r.rows[0] ? Number(r.rows[0].balance) : null;
}

export interface EndgameSummary {
  unlocked: boolean;
  chapter: number;
  required_chapter: number;
  labyrinth: { best_floor: number; left_today: number; has_active_run: boolean };
  raid: { week_key: string; boss_name: string; cur_hp: number | null; max_hp: number | null; defeated: boolean; left_today: number };
  colosseum: { rank_idx: number; rank_name: string; points: number; left_today: number };
  expedition: { active: boolean; area_id: string | null; ends_at: string | null; ready: boolean };
  legendary: { unlocked_count: number; total_count: number };
}

/** 5コンテンツの解放状態とサマリーを一括取得 */
export async function getEndgameSummary(pool: Pool, guildId: string, userId: string): Promise<EndgameSummary> {
  await ensureRpgSchema(pool);
  const save = await loadRpgSave(pool, guildId, userId);
  const chapter = save?.chapter ?? 0;
  const unlocked = chapter >= ENDGAME_MIN_CHAPTER;
  const today = jstDateKey();
  const weekKey = jstWeekKey();
  const boss = raidBossForWeek(weekKey);

  if (!unlocked) {
    return {
      unlocked: false,
      chapter,
      required_chapter: ENDGAME_MIN_CHAPTER,
      labyrinth: { best_floor: 0, left_today: LABYRINTH_DAILY_LIMIT, has_active_run: false },
      raid: { week_key: weekKey, boss_name: boss.name, cur_hp: null, max_hp: null, defeated: false, left_today: RAID_DAILY_LIMIT },
      colosseum: { rank_idx: 0, rank_name: COLOSSEUM_RANKS[0].name, points: 0, left_today: COLOSSEUM_DAILY_LIMIT },
      expedition: { active: false, area_id: null, ends_at: null, ready: false },
      legendary: { unlocked_count: 0, total_count: LEGENDARY_RECIPES.length },
    };
  }

  const [labR, raidR, raidCR, colR, expR, legR] = await Promise.all([
    pool.query('SELECT best_floor, daily_date, daily_count, active_run FROM rpg_labyrinth_state WHERE guild_id = $1 AND user_id = $2', [guildId, userId]),
    pool.query('SELECT max_hp, cur_hp, defeated_at FROM rpg_raids WHERE guild_id = $1 AND week_key = $2', [guildId, weekKey]),
    pool.query('SELECT daily_date, daily_count FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 AND user_id = $3', [guildId, weekKey, userId]),
    pool.query('SELECT rank_idx, points, daily_date, daily_count FROM rpg_colosseum_progress WHERE guild_id = $1 AND user_id = $2', [guildId, userId]),
    pool.query('SELECT area_id, ends_at, active FROM rpg_expeditions WHERE guild_id = $1 AND user_id = $2', [guildId, userId]),
    pool.query('SELECT unlocked_ids FROM rpg_legendary_unlocks WHERE guild_id = $1 AND user_id = $2', [guildId, userId]),
  ]);

  const lab = labR.rows[0];
  const labUsed = lab && lab.daily_date === today ? Number(lab.daily_count) : 0;
  const raid = raidR.rows[0];
  const raidC = raidCR.rows[0];
  const raidUsed = raidC && raidC.daily_date === today ? Number(raidC.daily_count) : 0;
  const col = colR.rows[0];
  const colUsed = col && col.daily_date === today ? Number(col.daily_count) : 0;
  const rankIdx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Number(col?.rank_idx ?? 0)));
  const exp = expR.rows[0];
  const expActive = !!(exp && exp.active);
  const expEnds = exp?.ends_at ? new Date(exp.ends_at).toISOString() : null;
  const expReady = expActive && expEnds !== null && new Date(expEnds).getTime() <= Date.now();
  const unlockedIds: string[] = Array.isArray(legR.rows[0]?.unlocked_ids) ? legR.rows[0].unlocked_ids : [];

  return {
    unlocked: true,
    chapter,
    required_chapter: ENDGAME_MIN_CHAPTER,
    labyrinth: {
      best_floor: Number(lab?.best_floor ?? 0),
      left_today: Math.max(0, LABYRINTH_DAILY_LIMIT - labUsed),
      has_active_run: !!lab?.active_run,
    },
    raid: {
      week_key: weekKey,
      boss_name: boss.name,
      cur_hp: raid ? Number(raid.cur_hp) : null,
      max_hp: raid ? Number(raid.max_hp) : null,
      defeated: !!raid?.defeated_at,
      left_today: Math.max(0, RAID_DAILY_LIMIT - raidUsed),
    },
    colosseum: {
      rank_idx: rankIdx,
      rank_name: COLOSSEUM_RANKS[rankIdx].name,
      points: Number(col?.points ?? 0),
      left_today: Math.max(0, COLOSSEUM_DAILY_LIMIT - colUsed),
    },
    expedition: {
      active: expActive,
      area_id: expActive ? String(exp.area_id) : null,
      ends_at: expActive ? expEnds : null,
      ready: expReady,
    },
    legendary: {
      unlocked_count: unlockedIds.length,
      total_count: LEGENDARY_RECIPES.length,
    },
  };
}

export { itemDefMap };
