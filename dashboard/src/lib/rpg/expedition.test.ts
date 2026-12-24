import { describe, expect, it } from 'vitest';
import { EXPEDITION_AREAS, resolveExpeditionRewards } from './expedition';

describe('秘境探索 (expedition.ts)', () => {
  it('風の派閥は報酬が増え、闇の派閥は特殊報酬枠（深淵の結晶等）が追加される', () => {
    const area = EXPEDITION_AREAS[0];
    const base = resolveExpeditionRewards({ area, duration: 4, strategy: 'safe', faction: 'none', seed: 555 });
    const wind = resolveExpeditionRewards({ area, duration: 4, strategy: 'safe', faction: 'wind', seed: 555 });
    const dark = resolveExpeditionRewards({ area, duration: 4, strategy: 'safe', faction: 'dark', seed: 555 });

    expect(base.items.find((i) => i.item_id === 'expedition_crest')?.qty).toBe(2);
    expect(wind.wind_bonus).toBe(true);
    expect(wind.currency).toBeGreaterThan(base.currency);

    expect(dark.dark_bonus).toBe(true);
    const darkTotalItems = dark.items.reduce((s, i) => s + i.qty, 0);
    const baseTotalItems = base.items.reduce((s, i) => s + i.qty, 0);
    expect(darkTotalItems).toBeGreaterThan(baseTotalItems);
  });
});
