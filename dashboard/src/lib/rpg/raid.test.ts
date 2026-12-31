import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import { unlockedFactionSpells } from './factions';
import { fakePool } from './fakePool';
import { BASE_ITEM_DEFS } from './items';
import { calcRaidMaxHp, RAID_BOSSES, raidBossForWeek, simulateRaidAttack } from './raid';
import { handleRaidAction } from './raidServer';
import { DEFAULT_RPG_SETTINGS } from './shared';
import { EMPTY_ALLOC } from './stats';

describe('討伐戦レイド (raid.ts)', () => {
  it('週キーごとにボスが決まり、ギルド規模に応じてHPが範囲内に収まる', () => {
    const b1 = raidBossForWeek('2026-W52');
    expect(b1.id).toBeTruthy();
    expect(calcRaidMaxHp(1)).toBe(30000);
    expect(calcRaidMaxHp(100)).toBe(500000);
    for (const boss of RAID_BOSSES) {
      expect(boss.image).toMatch(/^\/rpg\/raids\/[a-z0-9_]+\.png$/i);
    }
  });

  it('支援パーティに光・土が含まれると第3弾パーティ特権が両方発動し、ボス専用アイテムも使える', () => {
    const fighter = buildEndgameFighter({
      user_id: '1',
      name: '勇者',
      attr: 'fire',
      level: 35,
      bonus: { ...EMPTY_ALLOC, atk: 25, def: 20, hp: 80, mag: 25 },
      learned: [],
      faction: 'fire',
    });
    const boss = raidBossForWeek('2026-W52');
    const sim = simulateRaidAttack({
      fighter,
      boss,
      allies: [
        { name: '光仲間', faction: 'light' },
        { name: '土仲間', faction: 'earth' },
      ],
      strategy: 'balanced',
      consumable: { name: '烈火の決戦印', effect: { dmg: 80, atk_buff: 3, boss_only: true } },
      seed: 12345,
    });
    expect(sim.light_party_active).toBe(true);
    expect(sim.earth_party_active).toBe(true);
    expect(sim.total_damage).toBeGreaterThan(200);
    expect(sim.turns).toBeGreaterThan(0);
    expect(sim.logs.some((l) => l.includes('光の特権発動'))).toBe(true);
    expect(sim.logs.some((l) => l.includes('土の特権発動'))).toBe(true);
  });

  it('派閥レベル魔法を覚えていればレイド戦でも優先的に発動する', () => {
    const fSpells = unlockedFactionSpells('fire', 130);
    const topSpell = fSpells.find((s) => s.id === 'fac_fire_lv130')!;
    const fighter = buildEndgameFighter({
      user_id: '2',
      name: '炎魔導',
      attr: 'fire',
      level: 130,
      bonus: { ...EMPTY_ALLOC, atk: 25, def: 20, hp: 80, mag: 80 },
      learned: [],
      faction: 'fire',
      faction_spells: fSpells,
    });
    const boss = raidBossForWeek('2026-W52');
    const sim = simulateRaidAttack({ fighter, boss, allies: [], strategy: 'offense', seed: 55 });
    expect(sim.logs.some((l) => l.includes(topSpell.name))).toBe(true);
  });

  it('handleRaidAction が BIGINT キャスト付き SQL を発行し、ギルド無効設定では 403 を返す', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_settings/.test(sql)) return { rows: [{ data: { ...DEFAULT_RPG_SETTINGS, endgame_guild_enabled: true } }] };
      if (/FROM rpg_saves/.test(sql)) return { rows: [{ data: { attr: 'fire', lv: 30, chapter: 3, name: 'テスト勇者' } }] };
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_raids/.test(sql)) return { rows: [{ boss_id: 'b1', max_hp: 50000, cur_hp: 50000, defeated_at: null }] };
      if (/SELECT daily_date, daily_count/.test(sql)) return { rows: [{ daily_date: '', daily_count: 0 }] };
      if (/SELECT total_damage, daily_date/.test(sql)) return { rows: [{ total_damage: 1000, daily_date: '', daily_count: 1, reward_claimed: false }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 100 }], rowCount: 1 };
    });
    const res = await handleRaidAction(pool, '1', '2', 'none', [], false, { action: 'attack', strategy: 'balanced' });
    expect(res.ok).toBe(true);
    expect(calls.some((c) => /cur_hp = \$3::bigint/.test(c.sql) && /defeat_count = \$4::integer/.test(c.sql) && /\$4::integer >= \$5::integer/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /total_damage \+ \$6::bigint/.test(c.sql))).toBe(true);

    const { pool: pOff } = fakePool((sql) => {
      if (/FROM rpg_settings/.test(sql)) return { rows: [{ data: { ...DEFAULT_RPG_SETTINGS, endgame_guild_enabled: false } }] };
      if (/FROM rpg_saves/.test(sql)) return { rows: [{ data: { attr: 'fire', lv: 30, chapter: 3, name: 'テスト勇者' } }] };
    });
    const offRes = await handleRaidAction(pOff, '1', '2', 'none', [], false, { action: 'attack' });
    expect(offRes).toMatchObject({ ok: false, status: 403 });
  });
});
