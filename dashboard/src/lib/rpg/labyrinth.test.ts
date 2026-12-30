import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import { unlockedFactionSpells } from './factions';
import {
  advanceLabyrinthFloor,
  applyLightDungeonHeal,
  applyThunderExtraAction,
  createLabyrinthRun,
  finalizeLabyrinthRewards,
  floorScale,
  maskRoutesForFaction,
  resolveLabyrinthBattleTurn,
  resolveLabyrinthRoute,
} from './labyrinth';
import { EMPTY_ALLOC } from './stats';

const makeFighter = (faction: any = 'none', level = 30) =>
  buildEndgameFighter({
    user_id: '1',
    name: 'テスト勇者',
    attr: 'fire',
    level,
    bonus: { ...EMPTY_ALLOC, atk: 20, def: 15, hp: 50, mag: 20 },
    spd_bonus: 5,
    learned: [],
    heal_rate: faction === 'light' ? 1.15 : 1,
    faction,
    faction_spells: unlockedFactionSpells(faction, level),
    endure_once: faction === 'earth',
    first_strike_bonus: faction === 'thunder' ? 0.2 : 0,
  });

describe('無限迷宮 (labyrinth.ts)', () => {
  it('風の派閥は全ルート詳細が開示され、氷の派閥は罠・危険マークが開示される', () => {
    const routes = [
      { id: 'r0', kind: 'trap' as const, label: '妖しい霧の回廊', danger: true, detail: '罠あり' },
      { id: 'r1', kind: 'chest' as const, label: '古びた宝箱の間', danger: false, detail: '宝箱' },
    ];
    const normal = maskRoutesForFaction(routes, 'none');
    expect(normal[0].danger_hint).toBe(false);
    expect(normal[0].detail_hint).toBeNull();

    const ice = maskRoutesForFaction(routes, 'ice');
    expect(ice[0].danger_hint).toBe(true);
    expect(ice[0].detail_hint).toContain('氷の直感');
    expect(ice[1].detail_hint).toBeNull();

    const wind = maskRoutesForFaction(routes, 'wind');
    expect(wind[0].label).toBe('妖しい霧の回廊');
    expect(wind[1].detail_hint).toBe('宝箱');
  });

  it('光の派閥は1挑戦につき1回「導きの祈り」でHPを40%回復できる', () => {
    const f = makeFighter('light');
    const run = createLabyrinthRun(f, 42);
    run.hp = 50;
    const r1 = applyLightDungeonHeal(run, f);
    expect(r1.ok).toBe(true);
    expect(r1.run.hp).toBeGreaterThan(50);
    expect(r1.run.light_heal_used).toBe(true);

    const r2 = applyLightDungeonHeal(r1.run, f);
    expect(r2.ok).toBe(false);
  });

  it('雷の派閥は階層クリア後に追加行動「閃光ステップ」を最大3回発動できる', () => {
    const f = makeFighter('thunder');
    const run = createLabyrinthRun(f, 100);
    expect(run.thunder_extra_left).toBe(3);
    run.phase = 'floor_clear';
    const r1 = applyThunderExtraAction(run, f);
    expect(r1.ok).toBe(true);
    expect(r1.run.thunder_extra_left).toBe(2);
    expect(r1.run.pending_currency).toBeGreaterThan(0);
  });

  it('施錠宝箱で解錠の鍵束を使うと迷宮の証を獲得できる', () => {
    const f = makeFighter('none');
    const run = createLabyrinthRun(f, 7);
    run.routes = [{ id: 'r0', kind: 'locked_chest', label: '施錠された宝物庫', danger: false, detail: '鍵' }];
    const res = resolveLabyrinthRoute(run, f, 'r0', true);
    expect(res.consumedKey).toBe(true);
    expect(res.run.pending_items.labyrinth_crest).toBe(1);
  });

  it('闇の派閥は5階層ボス撃破時に深淵の結晶を追加獲得し、cure消耗品で状態異常を回復できる', () => {
    const f = makeFighter('dark');
    const run = createLabyrinthRun(f, 99);
    run.floor = 4;
    run.phase = 'floor_clear';
    const b5 = advanceLabyrinthFloor(run);
    expect(b5.floor).toBe(5);
    expect(b5.routes[0].kind).toBe('boss');

    const started = resolveLabyrinthRoute(b5, f, 'boss', false).run;
    expect(started.phase).toBe('battle');
    started.status = { poison: 2, seal: 2 };

    // cure 消耗品で状態異常が解除される
    const cured = resolveLabyrinthBattleTurn(started, f, {
      kind: 'item',
      item_name: '清浄薬',
      effect: { hp: 40, cure: true },
    });
    expect(cured.error).toBeUndefined();
    expect(cured.run.status.seal).toBeUndefined();

    // ボス撃破で闇の深淵報酬が入る
    cured.run.enemy!.hp = 1;
    const win = resolveLabyrinthBattleTurn(cured.run, f, { kind: 'attack' });
    expect(win.bossCleared).toBe(true);
    expect(win.run.pending_items.labyrinth_crest).toBeGreaterThanOrEqual(1);
    expect(win.run.pending_items.abyss_shard).toBe(1);

    const rewardsClear = finalizeLabyrinthRewards(win.run, false);
    const rewardsDefeat = finalizeLabyrinthRewards(win.run, true);
    expect(rewardsClear.currency).toBeGreaterThan(rewardsDefeat.currency);
  });

  it('派閥レベル魔法（光・炎）が buildEndgameFighter と無限迷宮戦闘に反映される', () => {
    const fire = makeFighter('fire', 130);
    const light = makeFighter('light', 130);
    const fireLv130 = fire.spells.find((s) => s.id === 'fac_fire_lv130');
    const lightLv23 = light.spells.find((s) => s.id === 'fac_light_lv23');
    const lightLv73 = light.spells.find((s) => s.id === 'fac_light_lv73');
    expect(fireLv130).toBeDefined();
    expect(lightLv23).toBeDefined();
    expect(lightLv73).toBeDefined();

    // 炎Lv130: ボス戦で割合ダメージが maxhp*15% でキャップされつつ mag_scale が効く
    const bossRun = createLabyrinthRun(fire, 123);
    bossRun.phase = 'battle';
    bossRun.enemy = { name: '迷宮の番人・アークゴーレム', boss: true, maxhp: 10000, hp: 10000, atk: 1, def: 10, mag: 1, spd: 1, debuff_turns: 0 };
    bossRun.mp = bossRun.maxmp;
    const fireRes = resolveLabyrinthBattleTurn(bossRun, fire, { kind: 'spell', spell_id: 'fac_fire_lv130' });
    expect(fireRes.error).toBeUndefined();
    const dealt = 10000 - fireRes.run.enemy!.hp;
    const expectedBase = fireLv130!.hybrid
      ? fireLv130!.power + fire.atk * (fireLv130!.atk_scale ?? 0.6) + fire.mag * (fireLv130!.mag_scale ?? 0.6) - 10 * (fireLv130!.def_scale ?? 0.35)
      : fireLv130!.power + fire.mag * (fireLv130!.mag_scale ?? 0.7) - 10 * (fireLv130!.def_scale ?? 0.25);
    // 乱数0.9〜1.1 + ボス上限1500（70%の7000にはならない）
    expect(dealt).toBeLessThanOrEqual(Math.ceil(expectedBase * 1.1) + 1501);
    expect(dealt).toBeGreaterThanOrEqual(Math.floor(expectedBase * 0.9) + 1499);

    // 光Lv73: 割合回復 (self_heal_pct: 0.5) が回復魔法に加算される
    const healRun = createLabyrinthRun(light, 456);
    healRun.phase = 'battle';
    healRun.enemy = { name: '迷宮の影兵', boss: false, maxhp: 500, hp: 500, atk: 1, def: 5, mag: 1, spd: 1, debuff_turns: 0 };
    healRun.hp = 100;
    healRun.mp = healRun.maxmp;
    const healRes = resolveLabyrinthBattleTurn(healRun, light, { kind: 'spell', spell_id: 'fac_light_lv73' });
    expect(healRes.error).toBeUndefined();
    expect(healRes.run.hp).toBeGreaterThan(100 + Math.round(healRun.maxhp * 0.5 * light.heal_rate) - 10);

    // 光Lv23: 攻撃魔法の self_buff: 'atk' が付与される（ターン終了で1減って2になる）
    const atkBuffRun = createLabyrinthRun(light, 789);
    atkBuffRun.phase = 'battle';
    atkBuffRun.enemy = { name: '迷宮の影兵', boss: false, maxhp: 5000, hp: 5000, atk: 1, def: 5, mag: 1, spd: 1, debuff_turns: 0 };
    atkBuffRun.mp = atkBuffRun.maxmp;
    const buffRes = resolveLabyrinthBattleTurn(atkBuffRun, light, { kind: 'spell', spell_id: 'fac_light_lv23' });
    expect(buffRes.error).toBeUndefined();
    expect(buffRes.run.atk_buff).toBeGreaterThanOrEqual(2);
  });

  it('floorScale が階層に応じて増加し、B5F 以降で緩やかに強化される', () => {
    expect(floorScale(1)).toBeCloseTo(1.0);
    expect(floorScale(5)).toBeCloseTo(1.64);
    expect(floorScale(10)).toBeGreaterThan(floorScale(5));
  });

  it('通常階層は分岐選択後に雑魚戦→階層ボス戦→階層クリアの順で進み、開始階層も指定できる', () => {
    const f = makeFighter('none', 35);
    const run = createLabyrinthRun(f, 55, 3);
    expect(run.floor).toBe(3);
    expect(run.logs[0]).toContain('第3階層');
    run.routes = [{ id: 'r0', kind: 'chest', label: '古びた宝箱の間', danger: false, detail: '宝箱' }];

    const afterRoute = resolveLabyrinthRoute(run, f, 'r0', false);
    expect(afterRoute.run.pending_currency).toBeGreaterThan(0);
    expect(afterRoute.run.phase).toBe('battle');
    expect(afterRoute.run.stage).toBe('mob');
    expect(afterRoute.run.enemy?.boss).toBe(false);

    // 雑魚撃破で階層ボス出現
    afterRoute.run.enemy!.hp = 1;
    const afterMob = resolveLabyrinthBattleTurn(afterRoute.run, f, { kind: 'attack' });
    expect(afterMob.mobCleared).toBe(true);
    expect(afterMob.bossCleared).toBe(false);
    expect(afterMob.run.phase).toBe('battle');
    expect(afterMob.run.stage).toBe('boss');
    expect(afterMob.run.enemy?.boss).toBe(true);
    expect(afterMob.run.enemy?.major_boss).toBe(false);

    // 階層ボス撃破で階層クリア
    afterMob.run.enemy!.hp = 1;
    const afterBoss = resolveLabyrinthBattleTurn(afterMob.run, f, { kind: 'attack' });
    expect(afterBoss.bossCleared).toBe(true);
    expect(afterBoss.run.phase).toBe('floor_clear');
    expect(afterBoss.run.enemy).toBeNull();
  });
});
