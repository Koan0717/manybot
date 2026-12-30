import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import { unlockedFactionSpells } from './factions';
import { COLOSSEUM_RANKS, createColosseumBattle, resolveColosseumTurn, simulateColosseumMatch } from './colosseum';
import { EMPTY_ALLOC } from './stats';

describe('魔導闘技場コロシアム (colosseum.ts)', () => {
  it('6段階ランクが定義され、高レベルプレイヤーがブロンズ級チャンピオンに勝利できる', () => {
    expect(COLOSSEUM_RANKS).toHaveLength(6);
    const fighter = buildEndgameFighter({
      user_id: '1',
      name: '強者',
      attr: 'light',
      level: 40,
      bonus: { ...EMPTY_ALLOC, atk: 30, def: 25, hp: 100, mag: 30 },
      spd_bonus: 10,
      learned: [],
      faction: 'thunder',
      first_strike_bonus: 0.2,
    });
    const res = simulateColosseumMatch(fighter, COLOSSEUM_RANKS[0], 777);
    expect(res.win).toBe(true);
    expect(res.turns).toBeGreaterThan(0);
    expect(res.logs.length).toBeGreaterThan(1);
  });

  it('派閥レベル魔法を覚えていれば推定威力スコアで優先的に発動する', () => {
    const fSpells = unlockedFactionSpells('fire', 130);
    const topSpell = fSpells.find((s) => s.id === 'fac_fire_lv130')!;
    const fighter = buildEndgameFighter({
      user_id: '2',
      name: '炎魔導',
      attr: 'fire',
      level: 130,
      bonus: { ...EMPTY_ALLOC, atk: 30, def: 25, hp: 100, mag: 80 },
      learned: [],
      faction: 'fire',
      faction_spells: fSpells,
    });
    const res = simulateColosseumMatch(fighter, COLOSSEUM_RANKS[5], 42);
    expect(res.logs.some((l) => l.includes(topSpell.name))).toBe(true);
  });

  it('手動PvP形式バトルでこうげき・ぼうぎょ・まほう・勝利・こうさんが正しく動作する', () => {
    const fSpells = unlockedFactionSpells('fire', 130);
    const fighter = buildEndgameFighter({
      user_id: '3',
      name: '操作プレイヤー',
      attr: 'fire',
      level: 50,
      bonus: { ...EMPTY_ALLOC, atk: 35, def: 25, hp: 120, mag: 40 },
      learned: [],
      faction: 'fire',
      faction_spells: fSpells,
    });
    const b0 = createColosseumBattle(fighter, 0, 999);
    expect(b0.turn).toBe(1);

    const t1 = resolveColosseumTurn(b0, fighter, { kind: 'guard' });
    expect(t1.finished).toBe(false);
    expect(t1.battle.turn).toBe(2);
    expect(t1.events.some((e) => e.kind === 'guard')).toBe(true);

    const t2 = resolveColosseumTurn(t1.battle, fighter, { kind: 'spell', spell_id: fSpells[0].id });
    expect(t2.error).toBeUndefined();
    expect(t2.battle.f_hp).toBeLessThan(b0.f_hp);

    const almostDone = structuredClone(t2.battle);
    almostDone.f_hp = 1;
    const winRes = resolveColosseumTurn(almostDone, fighter, { kind: 'attack' });
    expect(winRes.finished).toBe(true);
    expect(winRes.win).toBe(true);

    const surr = resolveColosseumTurn(b0, fighter, { kind: 'surrender' });
    expect(surr.finished).toBe(true);
    expect(surr.win).toBe(false);
  });
});
