/**
 * イベント報酬。運営がイベントごとに報酬（品物・通貨）を決め、達成者に配る。
 * 配った人には Bot が DM でお知らせし（panel_requests の rpg_event_notify）、本人がゲームかメンバーページで受け取る。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { addItems, itemDefMap } from './inventory';
import { sanitizeRewardSpec, type RpgItemDef, type RpgRewardSpec } from './items';
import { ensureRpgSchema } from './server';

export interface RpgEvent {
  id: string;
  name: string;
  description: string;
  rewards: RpgRewardSpec;
  archived: boolean;
  created_at: string;
  /** 配った人数・受け取った人数 */
  granted: number;
  claimed: number;
}

export interface RpgPendingReward {
  event_id: string;
  name: string;
  description: string;
  rewards: RpgRewardSpec;
  /** 表示用（例「鉄の剣 ×1」）。消えた品物は出さない */
  item_labels: string[];
}

const labelsOf = (rewards: RpgRewardSpec, defs: Map<string, RpgItemDef>) =>
  rewards.items.filter((i) => defs.has(i.item_id)).map((i) => `${defs.get(i.item_id)!.name} ×${i.qty}`);

const pendingOf = (row: any, defs: Map<string, RpgItemDef>): RpgPendingReward => {
  const rewards = rewardsOf(row.rewards);
  return { event_id: String(row.id), name: String(row.name), description: String(row.description ?? ''), rewards, item_labels: labelsOf(rewards, defs) };
};

const SNOWFLAKE = /^\d{17,20}$/;
const ID = /^\d{1,19}$/;
const MAX_GRANT = 500;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const rewardsOf = (v: any): RpgRewardSpec => ({
  items: Array.isArray(v?.items) ? v.items.map((i: any) => ({ item_id: String(i.item_id), qty: Number(i.qty) || 0 })) : [],
  currency: Number(v?.currency) || 0,
});

export async function listEvents(pool: Pool, guildId: string): Promise<RpgEvent[]> {
  await ensureRpgSchema(pool);
  const r = await pool.query(
    `SELECT e.*, COUNT(g.user_id)::int AS granted, COUNT(g.claimed_at)::int AS claimed
       FROM rpg_events e LEFT JOIN rpg_event_grants g ON g.event_id = e.id
      WHERE e.guild_id = $1 GROUP BY e.id ORDER BY e.archived, e.id DESC`,
    [guildId]
  );
  return r.rows.map((row: any) => ({
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    rewards: rewardsOf(row.rewards),
    archived: !!row.archived,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    granted: Number(row.granted ?? 0),
    claimed: Number(row.claimed ?? 0),
  }));
}

/** 作る（id が null）・直す。名前が無い・報酬がおかしいときは null */
export async function saveEvent(pool: Pool, guildId: string, id: string | null, raw: unknown): Promise<RpgEvent | null> {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const name = text(r.name, 40);
  if (!name) return null;
  if (id !== null && !ID.test(id)) return null;
  const known = new Set((await itemDefMap(pool, guildId)).keys());
  const rewards = sanitizeRewardSpec(r.rewards, known);
  if (!rewards) return null;
  const description = text(r.description, 300);
  const res =
    id === null
      ? await pool.query('INSERT INTO rpg_events (guild_id, name, description, rewards) VALUES ($1, $2, $3, $4::jsonb) RETURNING id', [
          guildId,
          name,
          description,
          JSON.stringify(rewards),
        ])
      : await pool.query('UPDATE rpg_events SET name = $3, description = $4, rewards = $5::jsonb WHERE guild_id = $1 AND id = $2 RETURNING id', [
          guildId,
          id,
          name,
          description,
          JSON.stringify(rewards),
        ]);
  const newId = res.rows[0]?.id;
  if (newId === undefined) return null;
  return (await listEvents(pool, guildId)).find((e) => e.id === String(newId)) ?? null;
}

export async function archiveEvent(pool: Pool, guildId: string, id: string): Promise<void> {
  if (!ID.test(id)) return;
  await ensureRpgSchema(pool);
  await pool.query('UPDATE rpg_events SET archived = TRUE WHERE guild_id = $1 AND id = $2', [guildId, id]);
}

/** 達成者に配る。すでに配った人は増えない。1人でも増えたら Bot に DM のお知らせを頼む */
export async function grantEvent(pool: Pool, guildId: string, eventId: string, userIds: string[]): Promise<{ added: number }> {
  if (!ID.test(eventId)) return { added: 0 };
  await ensureRpgSchema(pool);
  const ids = Array.from(new Set(userIds.filter((u) => typeof u === 'string' && SNOWFLAKE.test(u)))).slice(0, MAX_GRANT);
  const ev = await pool.query('SELECT id FROM rpg_events WHERE guild_id = $1 AND id = $2 AND NOT archived', [guildId, eventId]);
  if (!ev.rows[0] || !ids.length) return { added: 0 };
  const ins = await pool.query(
    `INSERT INTO rpg_event_grants (event_id, guild_id, user_id)
     SELECT $1, $2, u FROM unnest($3::bigint[]) AS u
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [eventId, guildId, ids]
  );
  const added = ins.rowCount ?? 0;
  if (added > 0) {
    try {
      await pool.query('INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, 0, $2)', [guildId, 'rpg_event_notify']);
    } catch (e) {
      // Bot へのお知らせが頼めなくても、報酬は配れている
      console.error('rpg_event_notify request failed:', e);
    }
  }
  return { added };
}

/** 受け取っていないイベント報酬 */
export async function pendingRewards(pool: Pool, guildId: string, userId: string): Promise<RpgPendingReward[]> {
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  const r = await pool.query(
    `SELECT e.id, e.name, e.description, e.rewards FROM rpg_event_grants g
       JOIN rpg_events e ON e.id = g.event_id
      WHERE g.guild_id = $1 AND g.user_id = $2 AND g.claimed_at IS NULL ORDER BY g.granted_at`,
    [guildId, userId]
  );
  return r.rows.map((row: any) => pendingOf(row, defs));
}

/**
 * 受け取る。受け取り済みにできた分だけ配る（2つのタブから同時に押しても1回だけ）。
 * 品物の定義が消えていたら、その品物だけ飛ばす。
 */
export async function claimRewards(pool: Pool, guildId: string, userId: string): Promise<{ claimed: RpgPendingReward[]; balance: number | null }> {
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  return withTransaction(pool, async (client) => {
    const up = await client.query(
      'UPDATE rpg_event_grants SET claimed_at = NOW() WHERE guild_id = $1 AND user_id = $2 AND claimed_at IS NULL RETURNING event_id',
      [guildId, userId]
    );
    const eventIds = up.rows.map((r: any) => String(r.event_id));
    if (!eventIds.length) return { claimed: [], balance: null };
    const ev = await client.query('SELECT id, name, description, rewards FROM rpg_events WHERE guild_id = $1 AND id = ANY($2::bigint[]) ORDER BY id', [
      guildId,
      eventIds,
    ]);
    const claimed: RpgPendingReward[] = ev.rows.map((row: any) => pendingOf(row, defs));
    let currency = 0;
    for (const c of claimed) {
      await addItems(client, guildId, userId, c.rewards.items, defs, `event:${c.event_id}`);
      currency += Math.max(0, c.rewards.currency);
    }
    let balance: number | null = null;
    if (currency > 0) {
      await client.query('INSERT INTO users (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
      const b = await client.query('UPDATE users SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $3 RETURNING balance', [
        currency,
        guildId,
        userId,
      ]);
      balance = b.rows[0] ? Number(b.rows[0].balance) : null;
    }
    return { claimed, balance };
  });
}
