import { describe, expect, it } from 'vitest';
import { buildEndgameFighter } from './endgame';
import {
  advanceLabyrinthFloor,
  applyLightDungeonHeal,
  applyThunderExtraAction,
  createLabyrinthRun,
  finalizeLabyrinthRewards,
  maskRoutesForFaction,
  resolveLabyrinthBattleTurn,
  resolveLabyrinthRoute,
} from './labyrinth';
import { EMPTY_ALLOC } from './stats';

const makeFighter = (faction: any = 'none') =>
  buildEndgameFighter({
    user_id: '1',
    name: 'テスト勇者',
    attr: 'fire',
    level: 30,
    bonus: { ...EMPTY_ALLOC, atk: 20, def: 15, hp: 50, mag: 20 },
    spd_bonus: 5,
    learned: [],
    heal_rate: faction === 'light' ? 1.15 : 1,
    faction,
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
});
