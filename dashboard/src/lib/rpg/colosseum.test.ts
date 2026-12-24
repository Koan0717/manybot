import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import { COLOSSEUM_RANKS, simulateColosseumMatch } from './colosseum';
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
});
