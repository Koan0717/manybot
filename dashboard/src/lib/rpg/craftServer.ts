/**
 * クラフトの DB 処理: レシピ（一覧・保存）、作る、魔導書で覚える。
 * 素材・品物・通貨が動く処理はすべて withTransaction の中で行う。
 */
import type { Pool } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { BASE_RECIPES, GATHER_POINTS, rollDrops, sanitizeRecipe, type RpgRecipe } from './crafting';
import { addItems, itemDefMap } from './inventory';
import { ITEM_ID_RE, RPG_RANK_LABELS, rankAtLeast, sanitizeItemDef, serverSpellId, type RpgItemDef, type RpgRank } from './items';
import { ensureRpgSchema, readSpellIds, type Queryable, type RpgLearnedSpell } from './server';
import type { RpgSettings } from './shared';
import { jobRecipeInputs, type RpgJob } from './jobs';

type Fail = { ok: false; error: string; status: number };

/** 基本のレシピを入れたギルド（プールごと） */
const seeded = new WeakMap<object, Set<string>>();
const seeding = new WeakMap<object, Map<string, Promise<void>>>();
async function seedRecipes(q: Queryable, guildId: string) {
  const done = seeded.get(q) ?? new Set<string>();
  if (done.has(guildId)) return;
  const inflightMap = seeding.get(q) ?? new Map<string, Promise<void>>();
  seeding.set(q, inflightMap);
  const existingPromise = inflightMap.get(guildId);
  if (existingPromise) return existingPromise;

  const p = (async () => {
    const ids = BASE_RECIPES.map((r) => r.id);
    const have = new Set<string>();
    try {
      const res = await q.query('SELECT id FROM rpg_recipes WHERE guild_id = $1 AND id = ANY($2::text[])', [guildId, ids]);
      for (const row of res.rows) have.add(String(row.id));
    } catch {}
    for (const r of BASE_RECIPES) {
      if (have.has(r.id)) continue;
      await q.query('INSERT INTO rpg_recipes (guild_id, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT DO NOTHING', [guildId, r.id, JSON.stringify(r)]);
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

/** レシピの一覧（並び順・ID 順）。品物の定義が消えた・おかしなレシピは出さない */
export async function listRecipes(pool: Pool, guildId: string, opts: { includeHidden?: boolean; defs?: Map<string, RpgItemDef> } = {}): Promise<RpgRecipe[]> {
  await ensureRpgSchema(pool);
  const defs = opts.defs ?? (await itemDefMap(pool, guildId));
  await seedRecipes(pool, guildId);
  const r = await pool.query('SELECT data FROM rpg_recipes WHERE guild_id = $1', [guildId]);
  const list = r.rows.map((row: any) => sanitizeRecipe(row.data, defs)).filter((x): x is RpgRecipe => !!x);
  list.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
  return opts.includeHidden ? list : list.filter((x) => x.is_active);
}

export async function saveRecipe(pool: Pool, guildId: string, raw: unknown): Promise<RpgRecipe | null> {
  await ensureRpgSchema(pool);
  const recipe = sanitizeRecipe(raw, await itemDefMap(pool, guildId));
  if (!recipe) return null;
  await seedRecipes(pool, guildId);
  await pool.query(
    `INSERT INTO rpg_recipes (guild_id, id, data) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (guild_id, id) DO UPDATE SET data = $3::jsonb`,
    [guildId, recipe.id, JSON.stringify(recipe)]
  );
  return recipe;
}

/** 非表示にする（作れなくなる。作った品物は残る） */
export async function hideRecipe(pool: Pool, guildId: string, id: string): Promise<void> {
  if (!ITEM_ID_RE.test(id)) return;
  await ensureRpgSchema(pool);
  await pool.query(`UPDATE rpg_recipes SET data = jsonb_set(data, '{is_active}', 'false'::jsonb) WHERE guild_id = $1 AND id = $2`, [guildId, id]);
}

export type CraftResult = { ok: true; item: RpgItemDef; qty: number; balance: number | null } | Fail;

/**
 * レシピで作る。素材の行を FOR UPDATE で読んでから、通貨を払い、素材を減らし（0 の行は消す）、品物を足す。
 * 素材や通貨が足りなければ何も変えない。
 */
export async function craft(pool: Pool, guildId: string, userId: string, recipeId: string, rank: RpgRank, job: RpgJob = 'student'): Promise<CraftResult> {
  if (typeof recipeId !== 'string' || !ITEM_ID_RE.test(recipeId)) return { ok: false, error: 'レシピが見つかりません', status: 404 };
  const defs = await itemDefMap(pool, guildId);
  const recipe = (await listRecipes(pool, guildId, { defs })).find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, error: 'レシピが見つかりません', status: 404 };
  if (!rankAtLeast(rank, recipe.min_rank)) return { ok: false, error: `${RPG_RANK_LABELS[recipe.min_rank]}以上で作れます`, status: 403 };
  const item = defs.get(recipe.output.item_id)!;
  const inputs = jobRecipeInputs(recipe, item.type, job);
  return withTransaction(pool, async (client): Promise<CraftResult> => {
    const ids = inputs.map((i) => i.item_id);
    const r = await client.query(
      `SELECT id::text AS id, item_id, qty FROM rpg_inventory
        WHERE guild_id = $1 AND user_id = $2 AND item_id = ANY($3::text[]) ORDER BY id FOR UPDATE`,
      [guildId, userId, ids]
    );
    const rows = r.rows.map((x: any) => ({ id: String(x.id), item_id: String(x.item_id), qty: Number(x.qty) }));
    for (const need of inputs) {
      const have = rows.filter((x) => x.item_id === need.item_id).reduce((a, x) => a + x.qty, 0);
      if (have < need.qty) return { ok: false, error: '素材が足りません', status: 400 };
    }
    let balance: number | null = null;
    if (recipe.cost > 0) {
      const up = await client.query('UPDATE users SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3 AND balance >= $1 RETURNING balance', [
        recipe.cost,
        guildId,
        userId,
      ]);
      if (!up.rowCount) return { ok: false, error: '通貨が足りません', status: 400 };
      balance = Number(up.rows[0].balance);
    }
    for (const need of inputs) {
      let left = need.qty;
      for (const row of rows) {
        if (left <= 0) break;
        if (row.item_id !== need.item_id) continue;
        const take = Math.min(left, row.qty);
        if (take === row.qty) await client.query('DELETE FROM rpg_inventory WHERE id = $1', [row.id]);
        else await client.query('UPDATE rpg_inventory SET qty = qty - $1 WHERE id = $2', [take, row.id]);
        left -= take;
      }
    }
    await addItems(client, guildId, userId, [recipe.output], defs, `craft:${recipe.id}`);
    return { ok: true, item, qty: recipe.output.qty, balance };
  });
}

export type LearnResult = { ok: true; spell: RpgLearnedSpell } | Fail;

/** 魔導書を使って魔法を覚える。魔導書は消える。覚え済みなら何も減らさない */
export async function learnTome(pool: Pool, guildId: string, userId: string, invId: string): Promise<LearnResult> {
  if (typeof invId !== 'string' || !/^\d{1,18}$/.test(invId)) return { ok: false, error: '持っていない品物です', status: 404 };
  await ensureRpgSchema(pool);
  return withTransaction(pool, async (client): Promise<LearnResult> => {
    const r = await client.query(
      `SELECT i.id::text AS id, i.item_id, d.data FROM rpg_inventory i
         LEFT JOIN rpg_item_defs d ON d.guild_id = i.guild_id AND d.id = i.item_id
        WHERE i.id = $1 AND i.guild_id = $2 AND i.user_id = $3 FOR UPDATE OF i`,
      [invId, guildId, userId]
    );
    const row = r.rows[0];
    if (!row) return { ok: false, error: '持っていない品物です', status: 404 };
    const d = sanitizeItemDef(row.data);
    if (!d || d.type !== 'tome' || !d.spell) return { ok: false, error: '魔導書ではありません', status: 400 };
    await client.query('INSERT INTO rpg_profiles (guild_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [guildId, userId]);
    const known = await readSpellIds(client, guildId, userId, true);
    if (known.includes(d.id)) return { ok: false, error: 'もう覚えています', status: 409 };
    await client.query('DELETE FROM rpg_inventory WHERE id = $1', [invId]);
    await client.query(
      `UPDATE rpg_profiles SET spells = COALESCE(spells, '[]'::jsonb) || to_jsonb($3::text), updated_at = NOW() WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId, d.id]
    );
    return { ok: true, spell: { id: serverSpellId(d.id), ...d.spell } };
  });
}

/** 1日の区切り（日本時間） */
const DAY_TZ = 'Asia/Tokyo';

export interface DropResult {
  items: { item_id: string; qty: number; name: string }[];
  /** 今日あと何回受け取れるか（何も落ちなかったときは分からないので null） */
  left: number | null;
}

/**
 * 戦闘で勝ったときの素材。何を落とすかはサーバーが決める（ブラウザの申告は敵の名前だけ）。
 * 落ちたときだけ1日の回数を1使い、上限に達していたら何も足さない。
 */
export async function claimDrops(
  pool: Pool,
  guildId: string,
  userId: string,
  enemyKeys: unknown,
  settings: RpgSettings,
  rng: () => number = Math.random
): Promise<DropResult> {
  const limit = settings.drop_daily_limit;
  if (limit <= 0) return { items: [], left: 0 };
  const rolled = rollDrops(enemyKeys, rng);
  if (!rolled.length) return { items: [], left: null };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  const items = rolled.filter((d) => defs.has(d.item_id));
  if (!items.length) return { items: [], left: null };
  return withTransaction(pool, async (client): Promise<DropResult> => {
    const r = await client.query(
      `INSERT INTO rpg_drop_days (guild_id, user_id, day, count) VALUES ($1, $2, (NOW() AT TIME ZONE $3)::date, 1)
       ON CONFLICT (guild_id, user_id, day) DO UPDATE SET count = rpg_drop_days.count + 1 WHERE rpg_drop_days.count < $4
       RETURNING count`,
      [guildId, userId, DAY_TZ, limit]
    );
    if (!r.rowCount) return { items: [], left: 0 };
    await addItems(client, guildId, userId, items, defs, 'drop');
    return { items: items.map((d) => ({ ...d, name: defs.get(d.item_id)!.name })), left: Math.max(0, limit - Number(r.rows[0].count)) };
  });
}

export type GatherResult = { ok: true; item_id: string; qty: number; name: string } | (Fail & { wait_min?: number });

/** マップの採集ポイントで採る。同じ場所は gather_cooldown_min 分ごとに1回 */
export async function gatherAt(pool: Pool, guildId: string, userId: string, pointId: unknown, settings: RpgSettings): Promise<GatherResult> {
  const point = typeof pointId === 'string' ? GATHER_POINTS.find((p) => p.id === pointId) : undefined;
  if (!point) return { ok: false, error: '採集できる場所ではありません', status: 404 };
  await ensureRpgSchema(pool);
  const defs = await itemDefMap(pool, guildId);
  const def = defs.get(point.item_id);
  if (!def) return { ok: false, error: '採集できる場所ではありません', status: 404 };
  const cooldown = settings.gather_cooldown_min;
  return withTransaction(pool, async (client): Promise<GatherResult> => {
    const r = await client.query(
      `INSERT INTO rpg_gathers (guild_id, user_id, point_id, last_at) VALUES ($1, $2, $3, NOW())
       ON CONFLICT (guild_id, user_id, point_id) DO UPDATE SET last_at = NOW()
       WHERE rpg_gathers.last_at <= NOW() - make_interval(mins => $4::int)
       RETURNING 1 AS ok`,
      [guildId, userId, point.id, cooldown]
    );
    if (!r.rowCount) {
      const w = await client.query(
        'SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (last_at + make_interval(mins => $4::int) - NOW())) / 60))::int AS wait_min FROM rpg_gathers WHERE guild_id = $1 AND user_id = $2 AND point_id = $3',
        [guildId, userId, point.id, cooldown]
      );
      const wait = Number(w.rows[0]?.wait_min) || 1;
      return { ok: false, error: `まだ採れません（あと ${wait} 分）`, status: 429, wait_min: wait };
    }
    await addItems(client, guildId, userId, [{ item_id: point.item_id, qty: point.qty }], defs, `gather:${point.id}`);
    return { ok: true, item_id: point.item_id, qty: point.qty, name: def.name };
  });
}
