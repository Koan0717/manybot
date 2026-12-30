import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import { unlockedFactionSpells } from './factions';
import { calcRaidMaxHp, raidBossForWeek, simulateRaidAttack } from './raid';
import { EMPTY_ALLOC } from './stats';

describe('討伐戦レイド (raid.ts)', () => {
  it('週キーごとにボスが決まり、ギルド規模に応じてHPが範囲内に収まる', () => {
    const b1 = raidBossForWeek('2026-W52');
    expect(b1.id).toBeTruthy();
    expect(calcRaidMaxHp(1)).toBe(30000);
    expect(calcRaidMaxHp(100)).toBe(500000);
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
});
