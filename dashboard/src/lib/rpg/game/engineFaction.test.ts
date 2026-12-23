import { describe, expect, it, vi } from 'vitest';
import { Game } from './engine';
import { FACTION_DEFS, type FactionBonus, type FactionSkillSpec, type RpgFactionState } from '../factions';
import { SPELLS } from './data';

const zeroAlloc = { hp: 0, atk: 0, mag: 0, def: 0 };
const zeroBonus: FactionBonus = { hp: 0, atk: 0, mag: 0, def: 0, spd: 0 };

function makeGame(opts: {
  faction?: RpgFactionState;
  faction_bonus?: Partial<FactionBonus>;
  faction_skill?: FactionSkillSpec | null;
  heal_rate?: number;
  endure_once?: boolean;
  first_strike_bonus?: number;
  hp?: number;
  mp?: number;
} = {}) {
  const skill = opts.faction_skill !== undefined ? opts.faction_skill : opts.faction && opts.faction !== 'none' ? FACTION_DEFS[opts.faction].skill : null;
  const g: any = {
    name: 'テスト',
    settings: { difficulty: 'normal' },
    enemyScale: { hp: 1, atk: 1 },
    save: {
      attr: 'fire',
      lv: 1,
      hp: opts.hp ?? 80,
      mp: opts.mp ?? 50,
      weapon: 'wand_novice',
      armor: 'uniform',
      extra_spells: [],
      bonds: { rio: 0, mina: 0, seira: 0 },
    },
    o: {
      profile: {
        bonus: { ...zeroAlloc },
        gear_bonus: { ...zeroAlloc },
        spells: [],
        faction: opts.faction ?? 'none',
        faction_bonus: { ...zeroBonus, ...(opts.faction_bonus ?? {}) },
        faction_skill: skill,
        heal_rate: opts.heal_rate ?? 1,
        endure_once: opts.endure_once ?? false,
        first_strike_bonus: opts.first_strike_bonus ?? 0,
      },
    },
    bmsg: vi.fn(async () => {}),
    wait: vi.fn(async () => {}),
    sfx: vi.fn(),
    enemyX: () => 320,
    hitEnemy: Game.prototype['hitEnemy'],
    defeatCheck: Game.prototype['defeatCheck'],
    baseStats: Game.prototype['baseStats'],
    stats: Game.prototype['stats'],
    spellDef: Game.prototype['spellDef'],
    spells: Game.prototype['spells'],
  };
  Object.defineProperty(g, 'bonus', {
    get() {
      return Object.getOwnPropertyDescriptor(Game.prototype, 'bonus')!.get!.call(g);
    },
  });
  return g;
}

function makeBattle(enemies: any[], opts: { boss?: boolean; pAtkBuff?: number; pDefBuff?: number; endureUsed?: boolean } = {}) {
  return {
    enemies: enemies.map((e) => ({
      key: 'slime',
      def: { name: 'スライム', hp: 100, atk: 20, def: 10, mag: 10, spd: 5, exp: 10, gold: 5, skills: e.skills ?? [] },
      name: e.name ?? 'スライム',
      hp: e.hp ?? 100,
      maxhp: e.maxhp ?? 100,
      atk: e.atk ?? 20,
      df: e.df ?? 10,
      mag: e.mag ?? 10,
      spd: e.spd ?? 5,
      flash: 0,
      dying: 0,
      alive: true,
      ...(e.debuffTurns !== undefined ? { debuffTurns: e.debuffTurns } : {}),
    })),
    bg: 'field',
    popups: [],
    shake: 0,
    burst: null,
    usedFriends: new Set<string>(),
    target: null,
    boss: !!opts.boss,
    ...(opts.pAtkBuff !== undefined ? { pAtkBuff: opts.pAtkBuff } : {}),
    ...(opts.pDefBuff !== undefined ? { pDefBuff: opts.pDefBuff } : {}),
    ...(opts.endureUsed !== undefined ? { endureUsed: opts.endureUsed } : {}),
  };
}

describe('2D RPG 派閥統合（engine.ts）', () => {
  it('stats() は faction_bonus を加算するが bonus（enemyScales 用）には含めない', () => {
    const base = makeGame({ faction: 'none' });
    const wind = makeGame({ faction: 'wind', faction_bonus: { hp: 10, atk: 2, mag: 3, def: 4, spd: 5 } });
    expect(wind.bonus).toEqual(zeroAlloc);
    const bs = base.stats();
    const ws = wind.stats();
    expect(ws.maxhp).toBe(bs.maxhp + 10);
    expect(ws.atk).toBe(bs.atk + 2);
    expect(ws.mag).toBe(bs.mag + 3);
    expect(ws.def).toBe(bs.def + 4);
    expect(ws.spd).toBe(bs.spd + 5);
  });

  it('spells() と spellDef() に profile.faction_skill が含まれる', () => {
    const g = makeGame({ faction: 'light' });
    expect(g.spells()).toContain('fac_light');
    expect(g.spellDef('fac_light')).toMatchObject({ id: 'fac_light', name: '導きの光', mp: 8 });
    expect(g.spellDef('fire')).toBe(SPELLS.fire);
  });

  it('fac_wind の割合ダメージは通常敵20%上限・ボス8%上限・HP1でも最低1ダメージ', async () => {
    const g = makeGame({ faction: 'wind' });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    const bNormal = makeBattle([{ hp: 1000, maxhp: 1000, df: 999 }]);
    await (Game.prototype as any).playerTurn.call(g, bNormal, { kind: 'spell', id: 'fac_wind', target: 0 });
    // base is capped at 1, pct is min(200, 120) = 120
    expect(bNormal.enemies[0].hp).toBe(1000 - 121);

    const bBoss = makeBattle([{ hp: 1000, maxhp: 1000, df: 999 }], { boss: true });
    await (Game.prototype as any).playerTurn.call(g, bBoss, { kind: 'spell', id: 'fac_wind', target: 0 });
    // boss pct cap is 80 (8% of 1000), base is 1 -> 81
    expect(bBoss.enemies[0].hp).toBe(1000 - 81);

    const bOne = makeBattle([{ hp: 1, maxhp: 100, df: 999 }]);
    await (Game.prototype as any).playerTurn.call(g, bOne, { kind: 'spell', id: 'fac_wind', target: 0 });
    expect(bOne.enemies[0].hp).toBe(0);
    vi.restoreAllMocks();
  });

  it('fac_light / fac_ice / fac_thunder / fac_fairy / fac_earth の固有効果が正しく反映される', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    // light: 回復 + 攻魔バフ3T
    const light = makeGame({ faction: 'light', heal_rate: 1.15, hp: 10 });
    const bLight = makeBattle([{ hp: 100, maxhp: 100 }]);
    await (Game.prototype as any).playerTurn.call(light, bLight, { kind: 'spell', id: 'fac_light' });
    expect(bLight.pAtkBuff).toBe(3);
    expect(light.save.hp).toBeGreaterThan(10);

    // 攻魔バフは攻撃魔法に乗るが回復魔法には乗らない
    const atk0 = makeGame({ faction: 'light' });
    const bAtk0 = makeBattle([{ hp: 200, maxhp: 200, df: 0 }]);
    await (Game.prototype as any).playerTurn.call(atk0, bAtk0, { kind: 'spell', id: 'fire', target: 0 });
    const atk1 = makeGame({ faction: 'light' });
    const bAtk1 = makeBattle([{ hp: 200, maxhp: 200, df: 0 }], { pAtkBuff: 2 });
    await (Game.prototype as any).playerTurn.call(atk1, bAtk1, { kind: 'spell', id: 'fire', target: 0 });
    expect(200 - bAtk1.enemies[0].hp).toBeGreaterThan(200 - bAtk0.enemies[0].hp);

    const h0 = makeGame({ faction: 'light', heal_rate: 1.15, hp: 1 });
    const h1 = makeGame({ faction: 'light', heal_rate: 1.15, hp: 1 });
    await (Game.prototype as any).playerTurn.call(h0, makeBattle([{}]), { kind: 'spell', id: 'heal' });
    await (Game.prototype as any).playerTurn.call(h1, makeBattle([{}], { pAtkBuff: 2 }), { kind: 'spell', id: 'heal' });
    expect(h1.save.hp).toBe(h0.save.hp);

    // ice: デバフ3T
    const ice = makeGame({ faction: 'ice' });
    const bIce = makeBattle([{ hp: 200, maxhp: 200 }]);
    await (Game.prototype as any).playerTurn.call(ice, bIce, { kind: 'spell', id: 'fac_ice', target: 0 });
    expect(bIce.enemies[0].debuffTurns).toBe(3);

    // thunder: 攻撃 + 最大HP12%自己回復
    const thunder = makeGame({ faction: 'thunder', hp: 10 });
    const bThunder = makeBattle([{ hp: 200, maxhp: 200 }]);
    const expectedHeal = Math.round(thunder.stats().maxhp * 0.12);
    await (Game.prototype as any).playerTurn.call(thunder, bThunder, { kind: 'spell', id: 'fac_thunder', target: 0 });
    expect(bThunder.enemies[0].hp).toBeLessThan(200);
    expect(thunder.save.hp).toBe(10 + expectedHeal);

    // fairy: 回復 + 防御バフ3T
    const fairy = makeGame({ faction: 'fairy', heal_rate: 1.15, hp: 10 });
    const bFairy = makeBattle([{ hp: 100, maxhp: 100 }]);
    await (Game.prototype as any).playerTurn.call(fairy, bFairy, { kind: 'spell', id: 'fac_fairy' });
    expect(bFairy.pDefBuff).toBe(3);
    expect(fairy.save.hp).toBeGreaterThan(10);

    // earth: 割合 + 防御バフ3T
    const earth = makeGame({ faction: 'earth' });
    const bEarth = makeBattle([{ hp: 200, maxhp: 200 }]);
    await (Game.prototype as any).playerTurn.call(earth, bEarth, { kind: 'spell', id: 'fac_earth', target: 0 });
    expect(bEarth.pDefBuff).toBe(3);
    expect(bEarth.enemies[0].hp).toBe(180);

    vi.restoreAllMocks();
  });

  it('enemiesTurn で防御バフ・敵デバフ（ボス魔法含む）・土の不動の加護が働く', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    // 防御バフ
    const g0 = makeGame({ hp: 100 });
    const g1 = makeGame({ hp: 100 });
    await (Game.prototype as any).enemiesTurn.call(g0, makeBattle([{ atk: 40, spd: 99 }]));
    await (Game.prototype as any).enemiesTurn.call(g1, makeBattle([{ atk: 40, spd: 99 }], { pDefBuff: 2 }));
    expect(100 - g1.save.hp).toBeLessThan(100 - g0.save.hp);

    // 敵デバフ（ボス魔法スキル sk.power 込み）
    const magicSkill = [{ name: '魔弾', kind: 'magic', power: 40, rate: 1 }];
    const m0 = makeGame({ hp: 200 });
    const m1 = makeGame({ hp: 200 });
    await (Game.prototype as any).enemiesTurn.call(m0, makeBattle([{ mag: 10, skills: magicSkill }]));
    await (Game.prototype as any).enemiesTurn.call(m1, makeBattle([{ mag: 10, skills: magicSkill, debuffTurns: 2 }]));
    expect(200 - m1.save.hp).toBeLessThan(200 - m0.save.hp);

    // 土の不動の加護（HP>=2から1回だけHP1、2回目・HP=1からは0）
    const e = makeGame({ faction: 'earth', endure_once: true, hp: 2 });
    const b = makeBattle([{ atk: 200, spd: 99 }]);
    await (Game.prototype as any).enemiesTurn.call(e, b);
    expect(e.save.hp).toBe(1);
    expect(b.endureUsed).toBe(true);
    await (Game.prototype as any).enemiesTurn.call(e, b);
    expect(e.save.hp).toBe(0);

    const eOne = makeGame({ faction: 'earth', endure_once: true, hp: 1 });
    const bOne = makeBattle([{ atk: 200, spd: 99 }]);
    await (Game.prototype as any).enemiesTurn.call(eOne, bOne);
    expect(eOne.save.hp).toBe(0);

    vi.restoreAllMocks();
  });

  it('pvpShow で endured: true のとき HP が 1 に保たれ、相手が消えない（foe.alive === true）', async () => {
    const g = makeGame();
    const foe: any = {
      key: 'pvp',
      def: { name: '相手', hp: 50, atk: 10, def: 5, mag: 5, spd: 5, exp: 0, gold: 0 },
      name: '相手',
      hp: 2,
      maxhp: 50,
      atk: 10,
      df: 5,
      mag: 5,
      spd: 5,
      flash: 0,
      dying: 0,
      alive: true,
    };
    const b: any = {
      enemies: [foe],
      bg: 'hall',
      popups: [],
      shake: 0,
      burst: null,
      usedFriends: new Set<string>(),
      target: null,
      boss: true,
      pvp: { user_id: 'a', name: '自分', attr: 'fire', hp: 2, maxhp: 50, mp: 20, maxmp: 20, atk: 10, def: 5, mag: 5, spd: 5, spells: [], guard: false },
    };

    await (Game.prototype as any).pvpShow.call(g, b, foe, [
      { t: 'attack', by: 'a', dmg: 30, crit: false, endured: true },
      { t: 'spell', by: 'b', spell_id: 'fire', name: 'ファイア', color: '#ff6a3d', dmg: 40, endured: true },
    ]);

    expect(foe.hp).toBe(1);
    expect(foe.alive).toBe(true);
    expect(foe.dying).toBe(0);
    expect(b.pvp.hp).toBe(1);
  });

  it('drawStatus で派閥補正とサーバー装備の描画座標（y）が重ならない', () => {
    const g = makeGame({ faction: 'earth', faction_bonus: { hp: 15, atk: 0, mag: 0, def: 4, spd: 0 } });
    g.player = { sprite: { portrait: null } };
    g.o.profile.equipment = { weapon: { name: 'とても長い武器の名前テスト' }, armor: { name: 'とても長い防具の名前テスト' }, title: null };
    g.o.profile.bonus = { hp: 5, atk: 2, mag: 0, def: 0 };
    g.save.name = 'テスト';
    g.save.challenge = 0;
    g.save.play_seconds = 60;
    g.save.chapter = 0;
    g.save.gold = 100;
    g.save.exp = 0;

    const drawn: { s: string; x: number; y: number }[] = [];
    const ctx: any = {
      fillStyle: '',
      font: '',
      textAlign: '',
      textBaseline: '',
      fillRect: () => {},
      fillText: (s: string, x: number, y: number) => {
        if (s.includes('派閥補正') || s.includes('サーバー装備')) drawn.push({ s, x, y });
      },
      drawImage: () => {},
    };
    (Game.prototype as any).drawStatus.call(g, ctx);
    const facLine = drawn.find((d) => d.s.includes('派閥補正'));
    const gearLine = drawn.find((d) => d.s.includes('サーバー装備'));
    expect(facLine).toBeTruthy();
    expect(gearLine).toBeTruthy();
    expect(facLine!.y).not.toBe(gearLine!.y);
  });
});
