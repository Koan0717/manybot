import { describe, expect, it } from 'vitest';
import {
  DARK_STYLE_LABELS,
  DARK_STYLES,
  FACTION_DEFS,
  FACTION_LEVEL_SPELLS,
  factionLevelSpells,
  isFactionLevelSpellsReady,
  unlockedFactionSpells,
  factionBonus,
  factionEndureOnce,
  factionFirstStrikeBonus,
  factionHealRate,
  factionOptions,
  factionSkill,
  isRpgFaction,
  resolveFaction,
  RPG_FACTIONS,
  sanitizeDarkStyle,
  sanitizeFactionRoles,
  suggestFaction,
} from './factions';
import { normalizeRpgSettings } from './shared';

const R1 = '111111111111111111';
const R2 = '222222222222222222';
const R3 = '333333333333333333';

describe('派閥のロール判定（factionOptions / resolveFaction）', () => {
  const map = { [R1]: 'fire' as const, [R2]: 'ice' as const, [R3]: 'colorless' as const };

  it('仮メン（new）で派閥ロール無しなら未所属（none）', () => {
    expect(factionOptions([], map, 'new')).toEqual(['none']);
  });

  it('卒業済み（sub / main）で派閥ロール無しなら無色の庭（colorless）', () => {
    expect(factionOptions([], map, 'sub')).toEqual(['colorless']);
    expect(factionOptions([], map, 'main')).toEqual(['colorless']);
  });

  it('卒業済みで炎ロールを持っていれば fire', () => {
    expect(factionOptions([R1], map, 'main')).toEqual(['fire']);
  });

  it('複数派閥ロールは重複なく返し、本人の選択を優先する', () => {
    const opts = factionOptions([R1, R2, R1], map, 'main');
    expect(opts).toEqual(['fire', 'ice']);
    expect(resolveFaction(opts, 'ice')).toBe('ice');
    expect(resolveFaction(opts, 'wind')).toBe('fire');
  });

  it('評価落ち（downgraded: true）は派閥ロールや main ランクがあっても最優先で none', () => {
    expect(factionOptions([R1, R2], map, 'main', true)).toEqual(['none']);
    expect(factionOptions([], map, 'main', true)).toEqual(['none']);
  });

  it('rank: none で派閥ロール無しなら none', () => {
    expect(factionOptions([], map, 'none')).toEqual(['none']);
  });

  it('明示的な colorless ロールも有効', () => {
    expect(factionOptions([R3], map, 'new')).toEqual(['colorless']);
  });
});

describe('全9派閥の定義・パッシブ・固有スキル', () => {
  it('RPG_FACTIONS は全9派閥を含む', () => {
    expect(RPG_FACTIONS).toEqual(['light', 'fire', 'ice', 'thunder', 'wind', 'earth', 'dark', 'colorless', 'fairy']);
    expect(isRpgFaction('fairy')).toBe(true);
    expect(isRpgFaction('none')).toBe(false);
  });

  it('colorless は基本能力・スキルが null（準備中）、象徴と特典4件は定義済み', () => {
    expect(FACTION_DEFS.colorless.roleLabel).toBeNull();
    expect(FACTION_DEFS.colorless.skill).toBeNull();
    expect(FACTION_DEFS.colorless.symbol).toBe('静かに秘めたる力');
    expect(FACTION_DEFS.colorless.perks).toHaveLength(4);
    expect(factionSkill('colorless')).toBeNull();
  });

  it('fairy は名称・象徴・基本能力・特典4件・スキルが確定済み', () => {
    expect(FACTION_DEFS.fairy.name).toBe('Ⅸ. 妖聖の派閥');
    expect(FACTION_DEFS.fairy.symbol).toBe('幻想・自然・精霊・調和');
    expect(FACTION_DEFS.fairy.roleLabel).toBe('ヒール＋サポ');
    expect(FACTION_DEFS.fairy.perks).toHaveLength(4);
    expect(FACTION_DEFS.fairy.skill?.id).toBe('fac_fairy');
  });

  it('各派閥の shopDiscountCategory が仕様通り', () => {
    expect(FACTION_DEFS.light.shopDiscountCategory).toBe('heal');
    expect(FACTION_DEFS.fire.shopDiscountCategory).toBe('attack');
    expect(FACTION_DEFS.ice.shopDiscountCategory).toBe('defense');
    expect(FACTION_DEFS.thunder.shopDiscountCategory).toBeNull();
    expect(FACTION_DEFS.wind.shopDiscountCategory).toBe('explore');
    expect(FACTION_DEFS.earth.shopDiscountCategory).toBe('defense');
    expect(FACTION_DEFS.dark.shopDiscountCategory).toBeNull();
    expect(FACTION_DEFS.colorless.shopDiscountCategory).toBeNull();
    expect(FACTION_DEFS.fairy.shopDiscountCategory).toBeNull();
  });

  it('パッシブ補正（ボーナス・回復倍率・致命傷耐え・先制補正）が仕様通り', () => {
    expect(factionBonus('fire')).toEqual({ hp: 0, atk: 3, mag: 2, def: 0, spd: 0 });
    expect(factionBonus('ice')).toEqual({ hp: 0, atk: 0, mag: 3, def: 2, spd: 0 });
    expect(factionBonus('thunder')).toEqual({ hp: 0, atk: 0, mag: 0, def: 0, spd: 4 });
    expect(factionBonus('wind')).toEqual({ hp: 0, atk: 2, mag: 0, def: 0, spd: 3 });
    expect(factionBonus('earth')).toEqual({ hp: 15, atk: 0, mag: 0, def: 4, spd: 0 });
    expect(factionBonus('fairy')).toEqual({ hp: 0, atk: 0, mag: 0, def: 2, spd: 0 });
    expect(factionBonus('light')).toEqual({ hp: 0, atk: 0, mag: 0, def: 0, spd: 0 });
    expect(factionBonus('colorless')).toEqual({ hp: 0, atk: 0, mag: 0, def: 0, spd: 0 });
    expect(factionBonus('none')).toEqual({ hp: 0, atk: 0, mag: 0, def: 0, spd: 0 });

    expect(factionHealRate('light')).toBe(1.15);
    expect(factionHealRate('fairy')).toBe(1.15);
    expect(factionHealRate('fire')).toBe(1);
    expect(factionHealRate('none')).toBe(1);

    expect(factionEndureOnce('earth')).toBe(true);
    expect(factionEndureOnce('fire')).toBe(false);
    expect(factionFirstStrikeBonus('thunder')).toBe(0.2);
    expect(factionFirstStrikeBonus('wind')).toBe(0);
  });

  it('闇の派閥は3つの戦闘スタイルを持ち、不正値は offense に戻る', () => {
    expect(DARK_STYLES).toEqual(['offense', 'magic', 'guard']);
    expect(DARK_STYLE_LABELS.offense.label).toBeTruthy();
    expect(factionBonus('dark', 'offense')).toEqual({ hp: 0, atk: 4, mag: 0, def: 0, spd: 0 });
    expect(factionBonus('dark', 'magic')).toEqual({ hp: 0, atk: 0, mag: 4, def: 0, spd: 0 });
    expect(factionBonus('dark', 'guard')).toEqual({ hp: 15, atk: 0, mag: 0, def: 4, spd: 0 });
    expect(sanitizeDarkStyle('invalid')).toBe('offense');
    expect(sanitizeDarkStyle('magic')).toBe('magic');
  });
});

describe('設定サニタイズとロール名提案', () => {
  it('sanitizeFactionRoles は有効なロールIDと派閥のみ残す', () => {
    expect(
      sanitizeFactionRoles({
        [R1]: 'light',
        [R2]: 'unknown',
        bad: 'fire',
        [R3]: 'fairy',
      })
    ).toEqual({ [R1]: 'light', [R3]: 'fairy' });
  });

  it('suggestFaction はロール名から派閥を推測する', () => {
    expect(suggestFaction('光の導き手')).toBe('light');
    expect(suggestFaction('炎の騎士団')).toBe('fire');
    expect(suggestFaction('氷の静寂')).toBe('ice');
    expect(suggestFaction('雷の閃光')).toBe('thunder');
    expect(suggestFaction('風の自由')).toBe('wind');
    expect(suggestFaction('土の不動')).toBe('earth');
    expect(suggestFaction('闇の派閥')).toBe('dark');
    expect(suggestFaction('無色の庭')).toBe('colorless');
    expect(suggestFaction('妖聖')).toBe('fairy');
    expect(suggestFaction('一般メンバー')).toBeNull();
  });

  it('normalizeRpgSettings が faction_roles を保持・サニタイズする', () => {
    expect(normalizeRpgSettings({}).faction_roles).toEqual({});
    expect(normalizeRpgSettings({ faction_roles: { [R1]: 'earth', [R2]: 'nope' } }).faction_roles).toEqual({
      [R1]: 'earth',
    });
  });
});

describe('派閥のレベル到達魔法（光・炎のみ設定済み、他派閥は準備中）', () => {
  it('光派閥と炎派閥のみ各9魔法が定義され、他派閥は準備中（空配列）', () => {
    expect(isFactionLevelSpellsReady('light')).toBe(true);
    expect(isFactionLevelSpellsReady('fire')).toBe(true);
    expect(FACTION_LEVEL_SPELLS.light.map((s) => s.level)).toEqual([3, 13, 23, 43, 63, 73, 93, 113, 130]);
    expect(FACTION_LEVEL_SPELLS.fire.map((s) => s.level)).toEqual([3, 13, 23, 43, 63, 73, 93, 113, 130]);
    expect(FACTION_LEVEL_SPELLS.light[0].name).toBe('ルクス・ベネディクション');
    expect(FACTION_LEVEL_SPELLS.light[8].name).toBe('エデン・オブ・エタニティ');
    expect(FACTION_LEVEL_SPELLS.fire[0].name).toBe('フレア');
    expect(FACTION_LEVEL_SPELLS.fire[8].name).toBe('カリオン・プロミネンス');

    for (const f of ['ice', 'thunder', 'wind', 'earth', 'dark', 'colorless', 'fairy'] as const) {
      expect(isFactionLevelSpellsReady(f)).toBe(false);
      expect(factionLevelSpells(f)).toEqual([]);
      expect(unlockedFactionSpells(f, 999)).toEqual([]);
    }
    expect(unlockedFactionSpells('none', 999)).toEqual([]);
  });

  it('unlockedFactionSpells は到達レベル以下の魔法だけ返す', () => {
    expect(unlockedFactionSpells('light', 2)).toEqual([]);
    expect(unlockedFactionSpells('light', 3).map((s) => s.id)).toEqual(['fac_light_lv3']);
    expect(unlockedFactionSpells('light', 23).map((s) => s.id)).toEqual([
      'fac_light_lv3',
      'fac_light_lv13',
      'fac_light_lv23',
    ]);
    expect(unlockedFactionSpells('fire', 130)).toHaveLength(9);
  });
});
