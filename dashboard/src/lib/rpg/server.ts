import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import {
  RpgMilestone,
  MAX_RPG_LEVEL,
  RpgSave,
  RpgSettings,
  RpgCharacter,
  RPG_NPC_CHARACTERS,
  hasReachedMilestone,
  sanitizeRpgCharacter,
  normalizeRpgSettings,
  sanitizeRpgSave,
} from './shared';
import { BASE_ITEM_DEFS, isGearType, rankAtLeast, sanitizeItemDef, serverSpellId, type RpgItemDef, type RpgRank, type RpgSpellSpec } from './items';
import { isEnchantId, resolveGearLevelState, totalGearBonus } from './enchant';
import { EMPTY_ALLOC, allocBonus, allocTotal, availablePoints, planAllocChange, sanitizeAlloc, type RpgAlloc } from './stats';
import {
  DARK_STYLES,
  factionBonus,
  factionEndureOnce,
  factionFirstStrikeBonus,
  factionHealRate,
  factionOptions,
  factionSkill,
  unlockedFactionSpells,
  isRpgFaction,
  resolveFaction,
  sanitizeDarkStyle,
  type DarkStyle,
  type FactionBonus,
  type FactionLevelSpell,
  type FactionSkillSpec,
  type RpgFactionState,
} from './factions';

/**
 * ELYSIA RPG のDB処理。サーバーごとのDB（getPool(guildId)）に置く。
 *
 * - rpg_settings: ダッシュボード「RPG設定」の内容（JSONB 1行）
 * - rpg_saves   : プレイヤーごとのセーブデータ（1人1つ）
 * - rpg_rewards : 節目の報酬（鯖内通貨）を受け取った記録。同じ節目は1人1回だけ
 * - rpg_characters: キャラの見た目の上書き。owner = 'npc:<LOOKSのキー>' か 'user:<ユーザーID>'
 * - rpg_profiles: サーバー側で持つプレイヤー情報（VC ポイントの振り分け・装備など。ブラウザでは書きかえられない）
 * - rpg_item_defs: 品物の定義（最初は BASE_ITEM_DEFS。運営が編集・追加できる）
 * - rpg_inventory: サーバー側の持ち物（武器・防具・魔装具・魔導書・称号は1個1行、素材・消耗品は品物ごとに1行）
 * - rpg_shop / rpg_shop_seeds: 運営ショップの出品（鯖内通貨で買う）と初回シード記録
 * - rpg_events / rpg_event_grants: イベント報酬（運営が達成者に配り、本人が受け取る。notified = Bot が DM 済み）
 */

const ensured = new WeakSet<Pool>();
const ensuring = new WeakMap<Pool, Promise<void>>();

const RPG_TABLES = [
  'rpg_settings',
  'rpg_saves',
  'rpg_rewards',
  'rpg_characters',
  'rpg_profiles',
  'rpg_item_defs',
  'rpg_inventory',
  'rpg_events',
  'rpg_event_grants',
  'rpg_shop',
  'rpg_shop_seeds',
  'rpg_recipes',
  'rpg_drop_days',
  'rpg_gathers',
  'rpg_pvp_matches',
  'rpg_market_listings',
  'rpg_market_log',
  'rpg_staff_log',
  'rpg_market_bans',
  'rpg_labyrinth_state',
  'rpg_raids',
  'rpg_raid_contributions',
  'rpg_colosseum_progress',
  'rpg_expeditions',
  'rpg_legendary_unlocks',
];
const RPG_PROFILE_COLUMNS = ['equip_weapon', 'equip_armor', 'equip_accessory', 'equip_title', 'spells', 'job', 'faction', 'dark_style', 'pvp_opt_out'];
const RPG_INVENTORY_COLUMNS = ['enhance_lv', 'enchant_id', 'gear_lv', 'gear_exp', 'gear_asc'];
const RPG_SHOP_COLUMNS = ['shop_id', 'faction_only', 'preset_key'];
const RPG_PVP_MATCH_COLUMNS = ['mode', 'move_a', 'move_b', 'last_events'];
const RPG_LABYRINTH_COLUMNS = ['resume_floor'];
const RPG_COLOSSEUM_COLUMNS = ['active_battle'];

const isRetryableDdlError = (e: any) => e?.code === '23505' || e?.code === '40P01';
const waitMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function isRpgSchemaReady(pool: Pool): Promise<boolean> {
  try {
    const r = await pool.query(
      `SELECT
        (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY($1::text[])) = $2
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_profiles' AND column_name = ANY($3::text[])) = $4
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_inventory' AND column_name = ANY($5::text[])) = $6
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_shop' AND column_name = ANY($7::text[])) = $8
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_pvp_matches' AND column_name = ANY($9::text[])) = $10
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_labyrinth_state' AND column_name = ANY($11::text[])) = $12
        AND
        (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_colosseum_progress' AND column_name = ANY($13::text[])) = $14
        AND
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'rpg_raids' AND column_name = 'defeat_count')
      AS ready`,
      [
        RPG_TABLES,
        RPG_TABLES.length,
        RPG_PROFILE_COLUMNS,
        RPG_PROFILE_COLUMNS.length,
        RPG_INVENTORY_COLUMNS,
        RPG_INVENTORY_COLUMNS.length,
        RPG_SHOP_COLUMNS,
        RPG_SHOP_COLUMNS.length,
        RPG_PVP_MATCH_COLUMNS,
        RPG_PVP_MATCH_COLUMNS.length,
        RPG_LABYRINTH_COLUMNS,
        RPG_LABYRINTH_COLUMNS.length,
        RPG_COLOSSEUM_COLUMNS,
        RPG_COLOSSEUM_COLUMNS.length,
      ]
    );
    return r.rows[0]?.ready === true;
  } catch {
    return false;
  }
}

async function applyRpgSchemaDdl(pool: Pool): Promise<void> {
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
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_profiles (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      alloc JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS equip_weapon BIGINT');
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS equip_armor BIGINT');
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS equip_accessory BIGINT');
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS equip_title BIGINT');
  // 魔導書で覚えた魔法（魔導書の item_id の配列）
  await pool.query("ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS spells JSONB NOT NULL DEFAULT '[]'::jsonb");
  // 本人が選んだ職業（旧仕様・データ安全のためカラムは残し未使用）
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS job TEXT');
  // 本人が選んだ派閥（複数ロール時）と闇の派閥の戦闘スタイル
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS faction TEXT');
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS dark_style TEXT');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_item_defs (
      guild_id BIGINT NOT NULL,
      id TEXT NOT NULL,
      data JSONB NOT NULL,
      PRIMARY KEY (guild_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_inventory (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      item_id TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty > 0),
      source TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query('ALTER TABLE rpg_inventory ADD COLUMN IF NOT EXISTS enhance_lv INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE rpg_inventory ADD COLUMN IF NOT EXISTS enchant_id TEXT');
  await pool.query('CREATE INDEX IF NOT EXISTS rpg_inventory_owner ON rpg_inventory (guild_id, user_id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_events (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      rewards JSONB NOT NULL,
      archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_event_grants (
      event_id BIGINT NOT NULL,
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      claimed_at TIMESTAMPTZ NULL,
      notified BOOLEAN NOT NULL DEFAULT FALSE,
      PRIMARY KEY (event_id, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_shop (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      item_id TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      stock INTEGER NULL CHECK (stock IS NULL OR stock >= 0),
      min_rank TEXT NOT NULL DEFAULT 'none',
      sort INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE
    )
  `);
  await pool.query("ALTER TABLE rpg_shop ADD COLUMN IF NOT EXISTS shop_id TEXT NOT NULL DEFAULT 'arms_forge'");
  await pool.query('ALTER TABLE rpg_shop ADD COLUMN IF NOT EXISTS faction_only TEXT');
  await pool.query('ALTER TABLE rpg_shop ADD COLUMN IF NOT EXISTS preset_key TEXT');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_shop_preset ON rpg_shop (guild_id, preset_key) WHERE preset_key IS NOT NULL');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_shop_seeds (
      guild_id BIGINT PRIMARY KEY,
      seeded_version INTEGER NOT NULL DEFAULT 0,
      seeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_recipes (
      guild_id BIGINT NOT NULL,
      id TEXT NOT NULL,
      data JSONB NOT NULL,
      PRIMARY KEY (guild_id, id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_drop_days (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      day DATE NOT NULL,
      count INT NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id, day)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_gathers (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      point_id TEXT NOT NULL,
      last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id, point_id)
    )
  `);
  // 闘技場: 「挑戦を受けない」と対戦の記録
  await pool.query('ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS pvp_opt_out BOOLEAN NOT NULL DEFAULT false');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_pvp_matches (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      challenger_id BIGINT NOT NULL,
      opponent_id BIGINT NOT NULL,
      state JSONB NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      winner TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_rpg_pvp_matches_challenger ON rpg_pvp_matches (guild_id, challenger_id, created_at)');
  await pool.query("ALTER TABLE rpg_pvp_matches ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'ai'");
  await pool.query('ALTER TABLE rpg_pvp_matches ADD COLUMN IF NOT EXISTS move_a JSONB');
  await pool.query('ALTER TABLE rpg_pvp_matches ADD COLUMN IF NOT EXISTS move_b JSONB');
  await pool.query('ALTER TABLE rpg_pvp_matches ADD COLUMN IF NOT EXISTS last_events JSONB');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_market_listings (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      seller_id BIGINT NOT NULL,
      item_id TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price BIGINT NOT NULL,
      fee_pct INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      buyer_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      closed_at TIMESTAMPTZ
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_rpg_market_active ON rpg_market_listings (guild_id, status, expires_at)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_market_log (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      listing_id BIGINT,
      action TEXT NOT NULL,
      actor_id BIGINT,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_rpg_market_log_guild ON rpg_market_log (guild_id, id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_staff_log (
      id BIGSERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      actor_id BIGINT NOT NULL,
      role TEXT NOT NULL,
      action TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_rpg_staff_log_guild ON rpg_staff_log (guild_id, id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_market_bans (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      by_id BIGINT,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  // 第3弾エンドコンテンツ（無限迷宮・討伐戦レイド・コロシアム・秘境探索・伝説武具図鑑）
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_labyrinth_state (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      best_floor INTEGER NOT NULL DEFAULT 0,
      daily_date TEXT NOT NULL DEFAULT '',
      daily_count INTEGER NOT NULL DEFAULT 0,
      active_run JSONB NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_raids (
      guild_id BIGINT NOT NULL,
      week_key TEXT NOT NULL,
      boss_id TEXT NOT NULL,
      max_hp BIGINT NOT NULL,
      cur_hp BIGINT NOT NULL,
      defeated_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, week_key)
    )
  `);
  await pool.query('ALTER TABLE rpg_raids ADD COLUMN IF NOT EXISTS defeat_count INTEGER NOT NULL DEFAULT 0');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_raid_contributions (
      guild_id BIGINT NOT NULL,
      week_key TEXT NOT NULL,
      user_id BIGINT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      faction TEXT NULL,
      total_damage BIGINT NOT NULL DEFAULT 0,
      daily_date TEXT NOT NULL DEFAULT '',
      daily_count INTEGER NOT NULL DEFAULT 0,
      reward_claimed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, week_key, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_colosseum_progress (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      rank_idx INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      claimed_ranks JSONB NOT NULL DEFAULT '[]'::jsonb,
      daily_date TEXT NOT NULL DEFAULT '',
      daily_count INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_expeditions (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      area_id TEXT NOT NULL,
      duration_hours INTEGER NOT NULL,
      strategy TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ends_at TIMESTAMPTZ NOT NULL,
      completed_count INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rpg_legendary_unlocks (
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      unlocked_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      claimed_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  await pool.query('ALTER TABLE rpg_inventory ADD COLUMN IF NOT EXISTS gear_lv INTEGER NOT NULL DEFAULT 1');
  await pool.query('ALTER TABLE rpg_inventory ADD COLUMN IF NOT EXISTS gear_exp INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE rpg_inventory ADD COLUMN IF NOT EXISTS gear_asc INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE rpg_labyrinth_state ADD COLUMN IF NOT EXISTS resume_floor INTEGER NULL');
  await pool.query('ALTER TABLE rpg_colosseum_progress ADD COLUMN IF NOT EXISTS active_battle JSONB NULL');
}

export async function ensureRpgSchema(pool: Pool): Promise<void> {
  if (ensured.has(pool)) return;
  const inflight = ensuring.get(pool);
  if (inflight) return inflight;

  const p = (async () => {
    if (await isRpgSchemaReady(pool)) {
      ensured.add(pool);
      return;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await applyRpgSchemaDdl(pool);
        ensured.add(pool);
        return;
      } catch (e: any) {
        if (isRetryableDdlError(e) && attempt < 2) {
          await waitMs(150 * (attempt + 1));
          continue;
        }
        throw e;
      }
    }
  })().finally(() => {
    ensuring.delete(pool);
  });
  ensuring.set(pool, p);
  return p;
}

/** 最初から入る品物を入れる（運営が編集した内容は上書きしない）。サーバーごとに1回 */
/** 基本の品物を入れたギルド（プールごと。DB の接続先が変わったら入れ直す） */
const seeded = new WeakMap<object, Set<string>>();
const seeding = new WeakMap<object, Map<string, Promise<void>>>();
export async function seedItemDefs(q: Queryable, guildId: string) {
  const done = seeded.get(q) ?? new Set<string>();
  if (done.has(guildId)) return;
  const inflightMap = seeding.get(q) ?? new Map<string, Promise<void>>();
  seeding.set(q, inflightMap);
  const existingPromise = inflightMap.get(guildId);
  if (existingPromise) return existingPromise;

  const p = (async () => {
    const ids = BASE_ITEM_DEFS.map((d) => d.id);
    const have = new Set<string>();
    try {
      const res = await q.query('SELECT id FROM rpg_item_defs WHERE guild_id = $1 AND id = ANY($2::text[])', [guildId, ids]);
      for (const row of res.rows) have.add(String(row.id));
    } catch {}
    for (const d of BASE_ITEM_DEFS) {
      if (have.has(d.id)) continue;
      await q.query('INSERT INTO rpg_item_defs (guild_id, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT DO NOTHING', [guildId, d.id, JSON.stringify(d)]);
    }
    const cur = seeded.get(q) ?? new Set<string>();
    cur.add(guildId);
    seeded.set(q, cur);
  })().finally(() => {
    inflightMap.delete(guildId);
  });
  inflightMap.set(guildId, p);
  return p;
}

/** 定義が消えた持ち物の、仮の定義 */
export function missingItemDef(id: string): RpgItemDef {
  return { id, name: '（なくなった品物）', type: 'material', desc: '', color: '#666666', stats: { ...EMPTY_ALLOC }, min_rank: 'none', is_active: false };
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

// ───────────────────────── VC ポイント・装備・派閥 ─────────────────────────

export type RpgEquippedGear = RpgItemDef & {
  enhance_lv?: number;
  enchant_id?: string | null;
  gear_lv?: number;
  gear_exp?: number;
  gear_asc?: number;
};

export interface RpgProfileView {
  vc_level: number;
  rpg_level?: number;
  /** もらえるポイントの合計 */
  available: number;
  alloc: RpgAlloc;
  /** 振り分けによる能力の上乗せ */
  bonus: RpgAlloc;
  /** VC レベルが下がって振り分けを白紙に戻したとき true（その回だけ） */
  reset_notice: boolean;
  /** 装備しているサーバーの品物 */
  equipment: RpgEquipment;
  /** 装備による上乗せ（武器・防具・魔装具の基礎＋強化＋刻印） */
  gear_bonus: RpgAlloc;
  /** 装備による素早さの上乗せ（武器・防具・魔装具の spd ＋ 刻印 spd） */
  gear_spd: number;
  /** 装備しているがランクが足りず、今は効いていない枠（ランクが戻れば効く） */
  gear_blocked: ('weapon' | 'armor' | 'accessory' | 'title')[];
  /** 魔導書で覚えた魔法（id は srv_<魔導書の item_id>） */
  spells: RpgLearnedSpell[];
  /** 派閥（ロールと役職ランクから決まる） */
  faction: RpgFactionState;
  /** 選べる派閥（複数ロール時2つ以上） */
  faction_options: RpgFactionState[];
  /** 派閥による能力の上乗せ（HP・攻撃・魔力・防御・素早さ） */
  faction_bonus: FactionBonus;
  /** 派閥の固有スキル（未定・未所属なら null） */
  faction_skill: FactionSkillSpec | null;
  /** レベル到達で習得した派閥魔法一覧（光・炎のみ対応、他派閥は準備中） */
  faction_spells: FactionLevelSpell[];
  /** 闇の派閥の戦闘スタイル */
  dark_style: DarkStyle;
  /** 致命傷を1回耐える加護（土の派閥） */
  endure_once: boolean;
  /** 1ターン目の先制補正（雷の派閥 0.2） */
  first_strike_bonus: number;
  /** 回復倍率（光・妖聖 1.15 ＋ 装着中刻印の加算） */
  heal_rate: number;
}

export type RpgLearnedSpell = RpgSpellSpec & { id: string };

export interface RpgEquipment {
  weapon: RpgEquippedGear | null;
  armor: RpgEquippedGear | null;
  accessory: RpgEquippedGear | null;
  title: RpgItemDef | null;
}

export const EMPTY_EQUIPMENT: RpgEquipment = { weapon: null, armor: null, accessory: null, title: null };
export interface EquipIds {
  weapon: string | null;
  armor: string | null;
  accessory: string | null;
  title: string | null;
}

export type Queryable = Pick<Pool, 'query'>;

interface EquipState {
  equipment: RpgEquipment;
  blocked: RpgProfileView['gear_blocked'];
}

interface FactionState {
  faction: RpgFactionState;
  options: RpgFactionState[];
  darkStyle: DarkStyle;
}

/** ロール・役職ランク・本人の選択から派閥と闇スタイルを決める */
async function readFaction(
  q: Queryable,
  guildId: string,
  userId: string,
  settings: RpgSettings,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<FactionState> {
  const options = factionOptions(roles, settings.faction_roles, rank, downgraded);
  const r = await q.query('SELECT faction, dark_style FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  const row = r.rows[0];
  return {
    faction: resolveFaction(options, row?.faction),
    options,
    darkStyle: sanitizeDarkStyle(row?.dark_style),
  };
}

/** ショップ割引・交換所などから現在有効な派閥だけを読む */
export async function readUserFaction(
  pool: Pool,
  guildId: string,
  userId: string,
  settings: RpgSettings,
  rank: RpgRank,
  roles: string[],
  downgraded = false
): Promise<RpgFactionState> {
  await ensureRpgSchema(pool);
  return (await readFaction(pool, guildId, userId, settings, rank, roles, downgraded)).faction;
}

const profileView = (
  vcLevel: number,
  alloc: RpgAlloc,
  settings: RpgSettings,
  reset: boolean,
  eq: EquipState,
  spells: RpgLearnedSpell[],
  fs: FactionState,
  rpgLevel?: number
): RpgProfileView => {
  const gearTotal = totalGearBonus([eq.equipment.weapon, eq.equipment.armor, eq.equipment.accessory]);
  return {
    vc_level: vcLevel,
    ...(rpgLevel !== undefined ? { rpg_level: rpgLevel } : {}),
    available: availablePoints(vcLevel, settings.points_per_level),
    alloc,
    bonus: allocBonus(alloc, settings.stat_gain),
    reset_notice: reset,
    equipment: eq.equipment,
    gear_bonus: gearTotal.stats,
    gear_spd: gearTotal.spd,
    gear_blocked: eq.blocked,
    spells,
    faction: fs.faction,
    faction_options: fs.options,
    faction_bonus: factionBonus(fs.faction, fs.darkStyle),
    faction_skill: factionSkill(fs.faction),
    faction_spells: unlockedFactionSpells(fs.faction, vcLevel),
    dark_style: fs.darkStyle,
    endure_once: factionEndureOnce(fs.faction),
    first_strike_bonus: factionFirstStrikeBonus(fs.faction),
    heal_rate: Number((factionHealRate(fs.faction) + gearTotal.heal_rate).toFixed(4)),
  };
};

/** 覚えた魔導書の item_id の一覧 */
export async function readSpellIds(q: Queryable, guildId: string, userId: string, lock = false): Promise<string[]> {
  const r = await q.query(`SELECT spells FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2${lock ? ' FOR UPDATE' : ''}`, [guildId, userId]);
  const v = r.rows[0]?.spells;
  return Array.isArray(v) ? v.filter((x: unknown): x is string => typeof x === 'string') : [];
}

/** 覚えた魔法の中身。魔導書の定義が非表示でも使える。定義が消えたものは出さない */
async function readLearnedSpellsByIds(q: Queryable, guildId: string, ids: string[]): Promise<RpgLearnedSpell[]> {
  if (!ids.length) return [];
  const r = await q.query('SELECT data FROM rpg_item_defs WHERE guild_id = $1 AND id = ANY($2::text[])', [guildId, ids]);
  const byId = new Map<string, RpgItemDef>();
  for (const row of r.rows) {
    const d = sanitizeItemDef(row.data);
    if (d?.type === 'tome' && d.spell) byId.set(d.id, d);
  }
  return ids.flatMap((id) => {
    const d = byId.get(id);
    return d?.spell ? [{ id: serverSpellId(id), ...d.spell }] : [];
  });
}

async function readLearnedSpells(q: Queryable, guildId: string, userId: string): Promise<RpgLearnedSpell[]> {
  return readLearnedSpellsByIds(q, guildId, await readSpellIds(q, guildId, userId));
}

const idOrNull = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** 装備の順番待ち（装備する・出品する・取引の取り消しが同じ人の装備を同時に読み書きしないように）。トランザクションの中で呼ぶ */
export async function lockEquip(q: Queryable, guildId: string, userId: string): Promise<void> {
  await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`equip:${guildId}:${userId}`]);
}

export async function readEquipIds(q: Queryable, guildId: string, userId: string): Promise<EquipIds> {
  const r = await q.query('SELECT equip_weapon, equip_armor, equip_accessory, equip_title FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2', [
    guildId,
    userId,
  ]);
  const row = r.rows[0] ?? {};
  return {
    weapon: idOrNull(row.equip_weapon),
    armor: idOrNull(row.equip_armor),
    accessory: idOrNull(row.equip_accessory),
    title: idOrNull(row.equip_title),
  };
}

/**
 * 装備している品物の定義。持っていない（手放した）ものは外れている扱い。
 * 今のランクで装備できない品物（降格・運営がランクを上げた）は効かせず blocked に入れる。記録は消さない。
 */
async function readEquipment(q: Queryable, guildId: string, userId: string, ids: EquipIds, rank: RpgRank): Promise<EquipState> {
  const want = [ids.weapon, ids.armor, ids.accessory, ids.title].filter((v): v is string => !!v);
  if (!want.length) return { equipment: { ...EMPTY_EQUIPMENT }, blocked: [] };
  const r = await q.query(
    `SELECT i.id::text AS inv_id, i.enhance_lv, i.enchant_id, i.gear_lv, i.gear_exp, i.gear_asc, d.data FROM rpg_inventory i
       JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
      WHERE i.guild_id = $1 AND i.user_id = $2 AND i.id = ANY($3::bigint[])`,
    [guildId, userId, want]
  );
  const byId = new Map<string, RpgEquippedGear | null>(
    r.rows.map((row: any) => {
      const def = sanitizeItemDef(row.data);
      if (!def) return [String(row.inv_id), null];
      const enhance_lv = Math.max(0, Math.floor(Number(row.enhance_lv) || 0));
      const enchant_id = isEnchantId(row.enchant_id) ? row.enchant_id : null;
      if (isGearType(def.type)) {
        const gl = resolveGearLevelState({
          gear_lv: row.gear_lv,
          gear_exp: row.gear_exp,
          gear_asc: row.gear_asc,
          enhance_lv,
        });
        const gear: RpgEquippedGear = {
          ...def,
          enhance_lv,
          enchant_id,
          gear_lv: gl.gear_lv,
          gear_exp: gl.gear_exp,
          gear_asc: gl.gear_asc,
        };
        return [String(row.inv_id), gear];
      }
      const gear: RpgEquippedGear = enhance_lv > 0 || enchant_id ? { ...def, enhance_lv, enchant_id } : def;
      return [String(row.inv_id), gear];
    })
  );
  const blocked: EquipState['blocked'] = [];
  const pick = (id: string | null, type: 'weapon' | 'armor' | 'accessory' | 'title') => {
    const d = id ? byId.get(id) : null;
    if (!d || d.type !== type) return null;
    if (!rankAtLeast(rank, d.min_rank)) {
      blocked.push(type);
      return null;
    }
    return d;
  };
  const equipment: RpgEquipment = {
    weapon: pick(ids.weapon, 'weapon'),
    armor: pick(ids.armor, 'armor'),
    accessory: pick(ids.accessory, 'accessory'),
    title: pick(ids.title, 'title'),
  };
  return { equipment, blocked };
}

async function readVcLevel(q: Queryable, guildId: string, userId: string, lock = false): Promise<{ vcLevel: number; exists: boolean }> {
  const r = await q.query(`SELECT vc_level FROM users WHERE guild_id = $1 AND user_id = $2${lock ? ' FOR UPDATE' : ''}`, [guildId, userId]);
  const v = Number(r.rows[0]?.vc_level);
  return { vcLevel: Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1, exists: !!r.rows[0] };
}

async function readRpgLevel(q: Queryable, guildId: string, userId: string): Promise<number> {
  try {
    const r = await q.query('SELECT level FROM rpg_saves WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
    const v = Number(r.rows[0]?.level);
    return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
  } catch {
    return 1;
  }
}

const resolveEffectiveLevel = (vcLevel: number, rpgLevel: number, settings: RpgSettings): number =>
  settings.sync_vc_rpg_level ? Math.max(vcLevel, rpgLevel) : vcLevel;

async function readAlloc(q: Queryable, guildId: string, userId: string, lock = false): Promise<RpgAlloc> {
  const r = await q.query(`SELECT alloc FROM rpg_profiles WHERE guild_id = $1 AND user_id = $2${lock ? ' FOR UPDATE' : ''}`, [guildId, userId]);
  return sanitizeAlloc(r.rows[0]?.alloc) ?? { ...EMPTY_ALLOC };
}

async function writeAlloc(q: Queryable, guildId: string, userId: string, alloc: RpgAlloc) {
  await q.query(
    `INSERT INTO rpg_profiles (guild_id, user_id, alloc, updated_at) VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (guild_id, user_id) DO UPDATE SET alloc = $3::jsonb, updated_at = NOW()`,
    [guildId, userId, JSON.stringify(alloc)]
  );
}

/**
 * VC ポイントの状態を読む。使えるポイントは毎回 users.vc_level から計算する。
 * VC レベルがリセットされるなどで振り分けが多すぎるときは、無料で白紙に戻す。
 */
export async function loadRpgProfile(
  pool: Pool,
  guildId: string,
  userId: string,
  settings: RpgSettings,
  rank: RpgRank,
  roles: string[] = [],
  downgraded = false
): Promise<RpgProfileView> {
  await ensureRpgSchema(pool);
  const [{ vcLevel }, rpgLevel, alloc, ids, fs, spellIds] = await Promise.all([
    readVcLevel(pool, guildId, userId),
    settings.sync_vc_rpg_level ? readRpgLevel(pool, guildId, userId) : Promise.resolve(1),
    readAlloc(pool, guildId, userId),
    readEquipIds(pool, guildId, userId),
    readFaction(pool, guildId, userId, settings, rank, roles, downgraded),
    readSpellIds(pool, guildId, userId),
  ]);
  const effectiveLevel = resolveEffectiveLevel(vcLevel, rpgLevel, settings);
  const [eq, spells] = await Promise.all([
    readEquipment(pool, guildId, userId, ids, rank),
    readLearnedSpellsByIds(pool, guildId, spellIds),
  ]);
  const view = profileView(effectiveLevel, alloc, settings, false, eq, spells, fs, settings.sync_vc_rpg_level ? rpgLevel : undefined);
  if (allocTotal(alloc) > view.available) {
    await writeAlloc(pool, guildId, userId, { ...EMPTY_ALLOC });
    return profileView(effectiveLevel, { ...EMPTY_ALLOC }, settings, true, eq, spells, fs, settings.sync_vc_rpg_level ? rpgLevel : undefined);
  }
  return view;
}

export type SaveAllocResult = { ok: true; profile: RpgProfileView; cost: number; balance: number | null } | { ok: false; error: string; status: number };

/** 振り分けを保存する。どれかを減らすときは振り直しの値段を払う（残高が足りなければ何も変えない） */
export async function saveRpgAlloc(
  pool: Pool,
  guildId: string,
  userId: string,
  next: RpgAlloc,
  settings: RpgSettings,
  rank: RpgRank,
  opts: { maxCost?: number; roles?: string[]; downgraded?: boolean } = {}
): Promise<SaveAllocResult> {
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client) => {
    const { vcLevel } = await readVcLevel(client, guildId, userId, true);
    const rpgLevel = settings.sync_vc_rpg_level ? await readRpgLevel(client, guildId, userId) : 1;
    const effectiveLevel = resolveEffectiveLevel(vcLevel, rpgLevel, settings);
    const current = await readAlloc(client, guildId, userId, true);
    const available = availablePoints(effectiveLevel, settings.points_per_level);
    // 今の振り分けが多すぎる（VC レベルが下がった）ときは、白紙からの振り分けとして扱い、無料にする
    const base = allocTotal(current) > available ? { ...EMPTY_ALLOC } : current;
    const plan = planAllocChange(base, next, available, settings.realloc_cost);
    if (!plan.ok) return { ok: false, error: plan.error, status: 400 } as const;
    // 払ってよい上限を超える（ゲームの画面が古く、足すつもりが減らす変更になった）ときは、通貨を取らずに断る
    if (opts.maxCost !== undefined && plan.cost > opts.maxCost) {
      return { ok: false, error: '振り分けが変わっています。画面を開き直してから、もう一度試してください', status: 409 } as const;
    }
    let balance: number | null = null;
    if (plan.cost > 0) {
      const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
        plan.cost,
        guildId,
        userId,
      ]);
      if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 } as const;
      balance = Number(up.rows[0].balance);
    }
    await writeAlloc(client, guildId, userId, next);
    const eq = await readEquipment(client, guildId, userId, await readEquipIds(client, guildId, userId), rank);
    const spells = await readLearnedSpells(client, guildId, userId);
    const fs = await readFaction(client, guildId, userId, settings, rank, opts.roles ?? [], opts.downgraded ?? false);
    return { ok: true, profile: profileView(effectiveLevel, next, settings, false, eq, spells, fs, settings.sync_vc_rpg_level ? rpgLevel : undefined), cost: plan.cost, balance } as const;
  });
}

export type SaveFactionResult = { ok: true; profile: RpgProfileView } | { ok: false; error: string; status: number };

/** 派閥の選択または闇の派閥の戦闘スタイルを保存する */
export async function saveRpgFaction(
  pool: Pool,
  guildId: string,
  userId: string,
  input: { faction?: unknown; dark_style?: unknown },
  settings: RpgSettings,
  rank: RpgRank,
  roles: string[],
  downgraded = false
): Promise<SaveFactionResult> {
  const hasFaction = input?.faction !== undefined;
  const hasStyle = input?.dark_style !== undefined;
  if (!hasFaction && !hasStyle) return { ok: false, error: '変更する項目がありません', status: 400 };
  const options = factionOptions(roles, settings.faction_roles, rank, downgraded);
  if (hasFaction && (!isRpgFaction(input.faction) || !options.includes(input.faction))) {
    return { ok: false, error: 'その派閥は選べません', status: 400 };
  }
  await ensureRpgSchema(pool);
  const current = await readFaction(pool, guildId, userId, settings, rank, roles, downgraded);
  const nextFaction = hasFaction ? (input.faction as RpgFactionState) : current.faction;
  if (hasStyle) {
    if (typeof input.dark_style !== 'string' || !(DARK_STYLES as readonly string[]).includes(input.dark_style)) {
      return { ok: false, error: 'その戦闘スタイルは選べません', status: 400 };
    }
    if (nextFaction !== 'dark') {
      return { ok: false, error: '闇の派閥に所属しているときだけ選べます', status: 400 };
    }
  }
  if (hasFaction && hasStyle) {
    await pool.query(
      `INSERT INTO rpg_profiles (guild_id, user_id, faction, dark_style, updated_at) VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (guild_id, user_id) DO UPDATE SET faction = $3, dark_style = $4, updated_at = NOW()`,
      [guildId, userId, input.faction, input.dark_style]
    );
  } else if (hasFaction) {
    await pool.query(
      `INSERT INTO rpg_profiles (guild_id, user_id, faction, updated_at) VALUES ($1, $2, $3, NOW())
       ON CONFLICT (guild_id, user_id) DO UPDATE SET faction = $3, updated_at = NOW()`,
      [guildId, userId, input.faction]
    );
  } else {
    await pool.query(
      `INSERT INTO rpg_profiles (guild_id, user_id, dark_style, updated_at) VALUES ($1, $2, $3, NOW())
       ON CONFLICT (guild_id, user_id) DO UPDATE SET dark_style = $3, updated_at = NOW()`,
      [guildId, userId, input.dark_style]
    );
  }
  return { ok: true, profile: await loadRpgProfile(pool, guildId, userId, settings, rank, roles, downgraded) };
}

/**
 * 運営がプレイヤーの RPG レベルを直接設定する。
 * sync_vc_rpg_level が ON の場合は users.vc_level も高い方へ同期する。
 * 返り値にそのレベルまでに解放される派閥魔法（unlocked_faction_spells）を含める。
 */
export async function setRpgPlayerLevel(
  pool: Pool,
  guildId: string,
  userId: string,
  rawLevel: number,
  settings: RpgSettings,
  rank: RpgRank = 'none',
  roles: string[] = [],
  downgraded = false
): Promise<{ ok: true; level: number; unlocked_faction_spells: FactionLevelSpell[] } | { ok: false; error: string; status: number }> {
  const n = Math.floor(Number(rawLevel));
  if (!Number.isFinite(n) || n < 1 || n > MAX_RPG_LEVEL) {
    return { ok: false, error: `レベルは 1〜${MAX_RPG_LEVEL} の整数で指定してください`, status: 400 };
  }
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client) => {
    const cur = await client.query('SELECT data FROM rpg_saves WHERE guild_id = $1 AND user_id = $2 FOR UPDATE', [guildId, userId]);
    if (!cur.rows[0]) {
      return { ok: false, error: 'このプレイヤーのセーブデータが見つかりません', status: 404 };
    }
    const save = sanitizeRpgSave(cur.rows[0].data);
    if (!save) {
      return { ok: false, error: 'セーブデータが不正です', status: 400 };
    }
    const nextSave: RpgSave = { ...save, lv: n, exp: 0 };
    await client.query(
      'UPDATE rpg_saves SET data = $3::jsonb, level = $4, updated_at = NOW() WHERE guild_id = $1 AND user_id = $2',
      [guildId, userId, JSON.stringify(nextSave), n]
    );
    if (settings.sync_vc_rpg_level) {
      await client.query(
        `INSERT INTO users (guild_id, user_id, vc_level) VALUES ($1, $2, $3)
         ON CONFLICT (guild_id, user_id) DO UPDATE SET vc_level = GREATEST(COALESCE(users.vc_level, 1), $3)`,
        [guildId, userId, n]
      );
    }
    const fs = await readFaction(client, guildId, userId, settings, rank, roles, downgraded);
    const unlocked = unlockedFactionSpells(fs.faction, n);
    return { ok: true, level: n, unlocked_faction_spells: unlocked };
  });
}
