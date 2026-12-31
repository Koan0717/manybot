/**
 * 討伐戦レイド（Guild Raid）のサーバーDB処理。
 */
import { randomInt } from 'crypto';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '@/lib/casino/db';
import { itemDefMap, loadInventory } from './inventory';
import type { RpgRank } from './items';
import { isRpgFaction, type RpgFactionState } from './factions';
import { jstDateKey, jstWeekKey } from './endgame';
import { consumeStackableItem, grantEndgameRewards, requireEndgameMember, type EndgameFail } from './endgameServer';
import {
  calcRaidMaxHp,
  RAID_DAILY_LIMIT,
  RAID_DEFEAT_CRESTS,
  RAID_DEFEAT_CURRENCY,
  RAID_PARTICIPATE_CURRENCY,
  raidBossForWeek,
  simulateRaidAttack,
  type RaidAlly,
  type RaidBossDef,
  type RaidSimResult,
  type RaidStrategy,
} from './raid';

export interface RaidView {
  week_key: string;
  boss: RaidBossDef;
  max_hp: number;
  cur_hp: number;
  defeated: boolean;
  defeat_count: number;
  target_defeats: number;
  progress_pct: number;
  left_today: number;
  daily_limit: number;
  my_damage: number;
  can_claim_defeat: boolean;
  reward_claimed: boolean;
  allies: RaidAlly[];
  consumables: { item_id: string; name: string; qty: number; boss_only: boolean }[];
  ranking: { user_id: string; name: string; faction: string; total_damage: number }[];
  faction_ranking: { faction: string; total_damage: number; members: number }[];
}

async function ensureWeeklyRaid(client: PoolClient | Pool, guildId: string, weekKey: string) {
  const existing = await client.query('SELECT boss_id, max_hp, cur_hp, defeat_count, defeated_at FROM rpg_raids WHERE guild_id = $1 AND week_key = $2', [
    guildId,
    weekKey,
  ]);
  if (existing.rows[0]) return existing.rows[0];
  const boss = raidBossForWeek(weekKey);
  const cntR = await client.query('SELECT COUNT(*)::int AS n FROM rpg_saves WHERE guild_id = $1 AND chapter >= 3', [guildId]);
  const maxHp = calcRaidMaxHp(Number(cntR.rows[0]?.n ?? 1));
  const ins = await client.query(
    `INSERT INTO rpg_raids (guild_id, week_key, boss_id, max_hp, cur_hp)
     VALUES ($1, $2, $3, $4::bigint, $4::bigint)
     ON CONFLICT (guild_id, week_key) DO NOTHING
     RETURNING boss_id, max_hp, cur_hp, defeat_count, defeated_at`,
    [guildId, weekKey, boss.id, maxHp]
  );
  if (ins.rows[0]) return ins.rows[0];
  const again = await client.query('SELECT boss_id, max_hp, cur_hp, defeat_count, defeated_at FROM rpg_raids WHERE guild_id = $1 AND week_key = $2', [
    guildId,
    weekKey,
  ]);
  return again.rows[0];
}

function pickAllies(rows: any[], me: string): RaidAlly[] {
  const others = rows
    .filter((r) => String(r.user_id) !== me)
    .slice(0, 2)
    .map((r) => ({
      name: String(r.display_name || '仲間'),
      faction: (isRpgFaction(r.faction) ? r.faction : 'none') as RpgFactionState,
    }));
  if (others.length > 0) return others;
  // まだ他参加者がいない場合は学院の仲間 NPC が支援
  return [
    { name: 'リオ（学院支援）', faction: 'fire' },
    { name: 'ミナ（学院支援）', faction: 'light' },
  ];
}

export async function getRaidView(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean
): Promise<{ ok: true; view: RaidView } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_guild_enabled) {
    return { ok: false, error: '町のギルド（討伐戦レイド・コロシアム）は現在無効になっています', status: 403 };
  }
  const weekKey = jstWeekKey();
  const today = jstDateKey();
  const raid = await ensureWeeklyRaid(pool, guildId, weekKey);
  const boss = raidBossForWeek(weekKey);

  const [myR, rankR, factionRankR, inv] = await Promise.all([
    pool.query(
      'SELECT total_damage, daily_date, daily_count, reward_claimed FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 AND user_id = $3',
      [guildId, weekKey, userId]
    ),
    pool.query(
      'SELECT user_id::text AS user_id, display_name, faction, total_damage FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 ORDER BY total_damage DESC, updated_at ASC LIMIT 10',
      [guildId, weekKey]
    ),
    pool.query(
      'SELECT faction, SUM(total_damage)::bigint AS total_damage, COUNT(*)::int AS members FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 GROUP BY faction ORDER BY total_damage DESC',
      [guildId, weekKey]
    ),
    loadInventory(pool, guildId, userId),
  ]);

  const my = myR.rows[0];
  const used = my && my.daily_date === today ? Number(my.daily_count) : 0;
  const myDamage = Number(my?.total_damage ?? 0);
  const defeated = !!raid.defeated_at;
  const rewardClaimed = !!my?.reward_claimed;

  return {
    ok: true,
    view: {
      week_key: weekKey,
      boss,
      max_hp: Number(raid.max_hp),
      cur_hp: Number(raid.cur_hp),
      defeated,
      defeat_count: Number(raid.defeat_count ?? 0),
      target_defeats: Math.max(1, ctx.settings.raid_target_defeats ?? 100),
      progress_pct: defeated
        ? 100
        : Math.min(100, Number(((Number(raid.defeat_count ?? 0) / Math.max(1, ctx.settings.raid_target_defeats ?? 100)) * 100).toFixed(1))),
      left_today: Math.max(0, RAID_DAILY_LIMIT - used),
      daily_limit: RAID_DAILY_LIMIT,
      my_damage: myDamage,
      can_claim_defeat: defeated && myDamage > 0 && !rewardClaimed,
      reward_claimed: rewardClaimed,
      allies: pickAllies(rankR.rows, userId),
      consumables: inv
        .filter((i) => i.item.type === 'consumable' && i.item.effect)
        .map((i) => ({ item_id: i.item.id, name: i.item.name, qty: i.qty, boss_only: !!i.item.effect?.boss_only })),
      ranking: rankR.rows.map((r: any) => ({
        user_id: String(r.user_id),
        name: String(r.display_name || '冒険者'),
        faction: String(r.faction || 'none'),
        total_damage: Number(r.total_damage),
      })),
      faction_ranking: factionRankR.rows.map((r: any) => ({
        faction: String(r.faction || 'none'),
        total_damage: Number(r.total_damage),
        members: Number(r.members),
      })),
    },
  };
}

export async function handleRaidAction(
  pool: Pool,
  guildId: string,
  userId: string,
  rank: RpgRank,
  roles: string[],
  downgraded: boolean,
  body: Record<string, any>
): Promise<{ ok: true; view: RaidView; sim?: RaidSimResult; message?: string } | EndgameFail> {
  const ctx = await requireEndgameMember(pool, guildId, userId, rank, roles, downgraded);
  if (!ctx.ok) return ctx;
  if (!ctx.settings.endgame_guild_enabled) {
    return { ok: false, error: '町のギルド（討伐戦レイド・コロシアム）は現在無効になっています', status: 403 };
  }
  const action = String(body.action || '');
  const weekKey = jstWeekKey();
  const today = jstDateKey();
  const defs = await itemDefMap(pool, guildId);

  const txResult = await withTransaction(pool, async (client): Promise<{ ok: true; sim?: RaidSimResult; message?: string } | EndgameFail> => {
    await ensureWeeklyRaid(client, guildId, weekKey);
    const raidR = await client.query(
      'SELECT boss_id, max_hp, cur_hp, defeat_count, defeated_at FROM rpg_raids WHERE guild_id = $1 AND week_key = $2 FOR UPDATE',
      [guildId, weekKey]
    );
    const raid = raidR.rows[0];
    const boss = raidBossForWeek(weekKey);

    if (action === 'attack') {
      if (raid.defeated_at) return { ok: false, error: '今週のレイドボスはすでに討伐済みです', status: 400 };
      const strat: RaidStrategy = body.strategy === 'offense' || body.strategy === 'guard' ? body.strategy : 'balanced';

      await client.query(
        `INSERT INTO rpg_raid_contributions (guild_id, week_key, user_id, display_name, faction)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (guild_id, week_key, user_id) DO NOTHING`,
        [guildId, weekKey, userId, ctx.displayName, ctx.fighter.faction]
      );
      const myR = await client.query(
        'SELECT daily_date, daily_count FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 AND user_id = $3 FOR UPDATE',
        [guildId, weekKey, userId]
      );
      const used = myR.rows[0]?.daily_date === today ? Number(myR.rows[0].daily_count) : 0;
      if (used >= RAID_DAILY_LIMIT) return { ok: false, error: `本日の出撃上限（${RAID_DAILY_LIMIT}回）に達しました`, status: 400 };

      let consumable: { name: string; effect: NonNullable<ReturnType<typeof defs.get>>['effect'] } | null = null;
      if (typeof body.item_id === 'string' && body.item_id) {
        const def = defs.get(body.item_id);
        if (!def || def.type !== 'consumable' || !def.effect) return { ok: false, error: '使用できない消耗品です', status: 400 };
        const ok = await consumeStackableItem(client, guildId, userId, body.item_id, 1);
        if (!ok) return { ok: false, error: 'その消耗品を持っていません', status: 400 };
        consumable = { name: def.name, effect: def.effect };
      }

      const alliesR = await client.query(
        'SELECT user_id::text AS user_id, display_name, faction FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 ORDER BY updated_at DESC LIMIT 5',
        [guildId, weekKey]
      );
      const allies = pickAllies(alliesR.rows, userId);

      const sim = simulateRaidAttack({
        fighter: ctx.fighter,
        boss,
        allies,
        strategy: strat,
        consumable: consumable?.effect ? { name: consumable.name, effect: consumable.effect } : null,
        seed: randomInt(1, 0x7fffffff),
      });

      const targetDefeats = Math.max(1, ctx.settings.raid_target_defeats ?? 100);
      const nextDefeats = Number(raid.defeat_count ?? 0) + 1;
      const reached = nextDefeats >= targetDefeats;
      const nextHp = reached
        ? 0
        : Math.max(0, Math.round((Number(raid.max_hp) * (targetDefeats - nextDefeats)) / targetDefeats));
      await client.query(
        `UPDATE rpg_raids
            SET cur_hp = $3::bigint,
                defeat_count = $4::integer,
                defeated_at = CASE WHEN $4::integer >= $5::integer AND defeated_at IS NULL THEN NOW() ELSE defeated_at END
          WHERE guild_id = $1 AND week_key = $2`,
        [guildId, weekKey, nextHp, nextDefeats, targetDefeats]
      );
      await client.query(
        `UPDATE rpg_raid_contributions
            SET display_name = $4, faction = $5, total_damage = total_damage + $6::bigint, daily_date = $7, daily_count = $8, updated_at = NOW()
          WHERE guild_id = $1 AND week_key = $2 AND user_id = $3`,
        [guildId, weekKey, userId, ctx.displayName, ctx.fighter.faction, sim.total_damage, today, used + 1]
      );

      await grantEndgameRewards(
        client,
        guildId,
        userId,
        RAID_PARTICIPATE_CURRENCY,
        [{ item_id: 'enhance_shard', qty: 1 }],
        defs,
        `raid:attack:${weekKey}`
      );

      return {
        ok: true,
        sim,
        message: reached ? `${boss.name}の目標討伐回数（${targetDefeats}回）を達成しました！ 討伐報酬を受け取れます！` : `${sim.total_damage.toLocaleString('ja-JP')} ダメージ！（全体 ${nextDefeats}/${targetDefeats}回・参加報酬 ${RAID_PARTICIPATE_CURRENCY} 通貨獲得）`,
      };
    }

    if (action === 'claim') {
      if (!raid.defeated_at) return { ok: false, error: 'まだ討伐されていません', status: 400 };
      const myR = await client.query(
        'SELECT total_damage, reward_claimed FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 AND user_id = $3 FOR UPDATE',
        [guildId, weekKey, userId]
      );
      const my = myR.rows[0];
      if (!my || Number(my.total_damage) <= 0) return { ok: false, error: '今週のレイドに参加していません', status: 400 };
      if (my.reward_claimed) return { ok: false, error: 'すでに今週の討伐報酬を受け取っています', status: 400 };

      const topR = await client.query(
        'SELECT user_id::text AS user_id FROM rpg_raid_contributions WHERE guild_id = $1 AND week_key = $2 ORDER BY total_damage DESC, updated_at ASC LIMIT 3',
        [guildId, weekKey]
      );
      const rankPos = topR.rows.findIndex((x: any) => String(x.user_id) === userId);
      const bonusCrests = rankPos === 0 ? 2 : rankPos === 1 || rankPos === 2 ? 1 : 0;
      const totalCrests = RAID_DEFEAT_CRESTS + bonusCrests;

      await client.query(
        'UPDATE rpg_raid_contributions SET reward_claimed = TRUE WHERE guild_id = $1 AND week_key = $2 AND user_id = $3',
        [guildId, weekKey, userId]
      );
      await grantEndgameRewards(
        client,
        guildId,
        userId,
        RAID_DEFEAT_CURRENCY,
        [{ item_id: 'raid_crest', qty: totalCrests }],
        defs,
        `raid:defeat:${weekKey}`
      );
      return {
        ok: true,
        message: `討伐報酬（討伐の証×${totalCrests}・${RAID_DEFEAT_CURRENCY.toLocaleString('ja-JP')} 通貨）を受け取りました！`,
      };
    }

    return { ok: false, error: '無効な操作です', status: 400 };
  });

  if (!txResult.ok) return txResult;
  const v = await getRaidView(pool, guildId, userId, rank, roles, downgraded);
  if (!v.ok) return v;
  return { ok: true, view: v.view, sim: txResult.sim, message: txResult.message };
}
