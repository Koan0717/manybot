import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import {
  RpgMilestone,
  RpgSave,
  RpgSettings,
  RpgCharacter,
  RPG_NPC_CHARACTERS,
  hasReachedMilestone,
  sanitizeRpgCharacter,
  normalizeRpgSettings,
  sanitizeRpgSave,
} from './shared';

/**
 * ELYSIA RPG のDB処理。サーバーごとのDB（getPool(guildId)）に置く。
 *
 * - rpg_settings: ダッシュボード「RPG設定」の内容（JSONB 1行）
 * - rpg_saves   : プレイヤーごとのセーブデータ（1人1つ）
 * - rpg_rewards : 節目の報酬（鯖内通貨）を受け取った記録。同じ節目は1人1回だけ
 * - rpg_characters: キャラの見た目の上書き。owner = 'npc:<LOOKSのキー>' か 'user:<ユーザーID>'
 */

const ensured = new WeakSet<Pool>();

export async function ensureRpgSchema(pool: Pool): Promise<void> {
  if (ensured.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_settings (
      guild_id BIGINT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_saves (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      chapter INTEGER NOT NULL DEFAULT 0,
      play_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_rewards (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      milestone TEXT NOT NULL,
      amount BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id, milestone)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_characters (
      guild_id BIGINT NOT NULL,
      owner TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, owner)
    )
  `);
  ensured.add(pool);
}

export async function loadRpgSettings(pool: Pool, guildId: string): Promise<RpgSettings> {
  await ensureRpgSchema(pool);
  const r = await pool.query('SELECT data FROM rpg_settings WHERE guild_id = $1', [guildId]);
  return normalizeRpgSettings(r.rows[0]?.data);
}

export async function saveRpgSettings(pool: Pool, guildId: string, raw: unknown): Promise<RpgSettings> {
  await ensureRpgSchema(pool);
  const s = normalizeRpgSettings(raw);
  await pool.query(
    `INSERT INTO rpg_settings (guild_id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (guild_id) DO UPDATE SET data = $2::jsonb, updated_at = NOW()`,
    [guildId, JSON.stringify(s)]
  );
  return s;
}

export async function loadRpgSave(pool: Pool, guildId: string, userId: string): Promise<RpgSave | null> {
  await ensureRpgSchema(pool);
  const r = await pool.query('SELECT data FROM rpg_saves WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return r.rows[0] ? sanitizeRpgSave(r.rows[0].data) : null;
}

export async function writeRpgSave(pool: Pool, guildId: string, userId: string, displayName: string, save: RpgSave) {
  await ensureRpgSchema(pool);
  await pool.query(
    `INSERT INTO rpg_saves (guild_id, user_id, display_name, data, level, chapter, play_seconds, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, NOW())
     ON CONFLICT (guild_id, user_id) DO UPDATE SET
       display_name = $3, data = $4::jsonb, level = $5, chapter = $6, play_seconds = $7, updated_at = NOW()`,
    [guildId, userId, displayName.slice(0, 100), JSON.stringify(save), save.lv, save.chapter, save.play_seconds]
  );
}

export async function deleteRpgSave(pool: Pool, guildId: string, userId: string) {
  await ensureRpgSchema(pool);
  await pool.query('DELETE FROM rpg_saves WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
}

export async function claimedMilestones(pool: Pool, guildId: string, userId: string): Promise<string[]> {
  await ensureRpgSchema(pool);
  const r = await pool.query('SELECT milestone FROM rpg_rewards WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return r.rows.map((x: any) => String(x.milestone));
}

export type ClaimResult =
  | { ok: true; amount: number; balance: number | null; already: false }
  | { ok: true; amount: 0; balance: null; already: true }
  | { ok: false; error: string; status: number };

/**
 * 節目の報酬を受け取る。サーバーに保存されているセーブデータでその節目に到達していることを確かめ、
 * rpg_rewards に記録できたとき（＝初めて）だけ users.balance に足す。
 */
export async function claimRpgMilestone(pool: Pool, guildId: string, userId: string, milestone: RpgMilestone, settings: RpgSettings): Promise<ClaimResult> {
  const save = await loadRpgSave(pool, guildId, userId);
  if (!save || !hasReachedMilestone(save, milestone)) {
    return { ok: false, error: 'まだこの節目に到達していません', status: 400 };
  }
  const amount = settings.rewards[milestone] ?? 0;
  return withTransaction(pool, async (client) => {
    const ins = await client.query(
      `INSERT INTO rpg_rewards (guild_id, user_id, milestone, amount) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING milestone`,
      [guildId, userId, milestone, amount]
    );
    if (ins.rowCount === 0) return { ok: true, amount: 0, balance: null, already: true } as const;
    if (amount <= 0) return { ok: true, amount: 0, balance: null, already: false } as const;
    await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const up = await client.query('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance', [amount, guildId, userId]);
    return { ok: true, amount, balance: up.rows[0] ? Number(up.rows[0].balance) : null, already: false } as const;
  });
}

export interface RpgPlayerRow {
  user_id: string;
  display_name: string;
  name: string;
  attr: string;
  level: number;
  chapter: number;
  play_seconds: number;
  bonds: number;
  rewards: { milestone: string; amount: number; at: string }[];
  updated_at: string | null;
}

export async function listRpgPlayers(pool: Pool, guildId: string): Promise<RpgPlayerRow[]> {
  await ensureRpgSchema(pool);
  const [saves, rewards] = await Promise.all([
    pool.query(
      `SELECT user_id::text AS user_id, display_name, data, level, chapter, play_seconds, updated_at
       FROM rpg_saves WHERE guild_id = $1 ORDER BY chapter DESC, level DESC, updated_at DESC LIMIT 500`,
      [guildId]
    ),
    pool.query(`SELECT user_id::text AS user_id, milestone, amount, created_at FROM rpg_rewards WHERE guild_id = $1 ORDER BY created_at`, [guildId]),
  ]);
  const byUser = new Map<string, RpgPlayerRow['rewards']>();
  for (const r of rewards.rows) {
    const list = byUser.get(r.user_id) ?? [];
    list.push({ milestone: r.milestone, amount: Number(r.amount), at: new Date(r.created_at).toISOString() });
    byUser.set(r.user_id, list);
  }
  return saves.rows.map((r: any) => {
    const d = sanitizeRpgSave(r.data);
    return {
      user_id: r.user_id,
      display_name: r.display_name || '',
      name: d?.name ?? '',
      attr: d?.attr ?? '',
      level: Number(r.level) || 1,
      chapter: Number(r.chapter) || 0,
      play_seconds: Number(r.play_seconds) || 0,
      bonds: d ? Object.values(d.bonds).reduce((a, b) => a + b, 0) : 0,
      rewards: byUser.get(r.user_id) ?? [],
      updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    };
  });
}

// ───────────────────────── キャラの見た目 ─────────────────────────

const NPC_KEYS = new Set(RPG_NPC_CHARACTERS.map((c) => c.key));
export const isRpgNpcKey = (key: string) => NPC_KEYS.has(key);

async function putCharacter(pool: Pool, guildId: string, owner: string, c: RpgCharacter | null) {
  await ensureRpgSchema(pool);
  if (!c) {
    await pool.query('DELETE FROM rpg_characters WHERE guild_id = $1 AND owner = $2', [guildId, owner]);
    return;
  }
  await pool.query(
    `INSERT INTO rpg_characters (guild_id, owner, data, updated_at) VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (guild_id, owner) DO UPDATE SET data = $3::jsonb, updated_at = NOW()`,
    [guildId, owner, JSON.stringify(c)]
  );
}

/** ダッシュボードで変えた NPC（キー → 上書き） */
export async function loadNpcCharacters(pool: Pool, guildId: string): Promise<Record<string, RpgCharacter>> {
  await ensureRpgSchema(pool);
  const r = await pool.query(`SELECT owner, data FROM rpg_characters WHERE guild_id = $1 AND owner LIKE 'npc:%'`, [guildId]);
  const out: Record<string, RpgCharacter> = {};
  for (const row of r.rows) {
    const key = String(row.owner).slice(4);
    const c = sanitizeRpgCharacter(row.data, { allowName: true });
    if (isRpgNpcKey(key) && c) out[key] = c;
  }
  return out;
}

export async function saveNpcCharacter(pool: Pool, guildId: string, key: string, raw: unknown): Promise<RpgCharacter | null> {
  const c = sanitizeRpgCharacter(raw, { allowName: true });
  await putCharacter(pool, guildId, `npc:${key}`, c);
  return c;
}

export async function loadPlayerCharacter(pool: Pool, guildId: string, userId: string): Promise<RpgCharacter | null> {
  await ensureRpgSchema(pool);
  const r = await pool.query('SELECT data FROM rpg_characters WHERE guild_id = $1 AND owner = $2', [guildId, `user:${userId}`]);
  return r.rows[0] ? sanitizeRpgCharacter(r.rows[0].data) : null;
}

export async function savePlayerCharacter(pool: Pool, guildId: string, userId: string, raw: unknown): Promise<RpgCharacter | null> {
  const c = sanitizeRpgCharacter(raw);
  await putCharacter(pool, guildId, `user:${userId}`, c);
  return c;
}

/** マイキャラを設定しているユーザー（プレイヤー一覧で表示・削除できるように） */
export async function listPlayerCharacters(pool: Pool, guildId: string): Promise<Record<string, RpgCharacter>> {
  await ensureRpgSchema(pool);
  const r = await pool.query(`SELECT owner, data FROM rpg_characters WHERE guild_id = $1 AND owner LIKE 'user:%'`, [guildId]);
  const out: Record<string, RpgCharacter> = {};
  for (const row of r.rows) {
    const c = sanitizeRpgCharacter(row.data);
    if (c) out[String(row.owner).slice(5)] = c;
  }
  return out;
}
