/**
 * 無限迷宮（Endless Labyrinth）の純粋ロジック（DOM / DB 非依存）。
 * - 1日3回挑戦・階層ルート選択（戦闘/宝箱/鍵付き宝箱/罠/泉/5階層ボス）
 * - 状態異常（毒・封印・衰弱）＆第2弾 cure / adv_key_bundle / boss_only 連動
 * - 第3弾派閥特権: 光(1回40%回復), 氷(罠開示+50%回避), 雷(追加行動最大3回), 風(全ルート開示+25%報酬), 闇(5階層ボス深淵報酬)
 */
import { SeededRng } from './battle/rng';
import type { RpgConsumableEffect } from './items';
import { hasAnyStatus, tickStatusEffects, type EndgameFighter, type EndgameStatusEffects } from './endgame';

export const LABYRINTH_DAILY_LIMIT = 3;
const rngInt = (rng: SeededRng, min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));
export const THUNDER_MAX_EXTRA = 3;

export type LabyrinthRouteKind = 'battle' | 'chest' | 'locked_chest' | 'trap' | 'spring' | 'boss';

export interface LabyrinthRoute {
  id: string;
  kind: LabyrinthRouteKind;
  label: string;
  /** 氷の派閥: 罠・危険マーク表示、風の派閥: 詳細すべて表示 */
  danger: boolean;
  detail: string;
}

export interface LabyrinthEnemy {
  name: string;
  boss: boolean;
  /** 5階層ごとの大ボスか（通常階層の中ボスと区別） */
  major_boss?: boolean;
  maxhp: number;
  hp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  debuff_turns: number;
  status_skill?: 'poison' | 'seal' | 'weaken';
}

export interface LabyrinthRun {
  v: 1;
  seed: number;
  floor: number;
  hp: number;
  maxhp: number;
  mp: number;
  maxmp: number;
  atk_buff: number;
  def_buff: number;
  spd_buff: number;
  status: EndgameStatusEffects;
  endure_used: boolean;
  /** 光の派閥: 1挑戦1回のHP40%回復 */
  light_heal_used: boolean;
  /** 雷の派閥: 残りの追加行動回数 */
  thunder_extra_left: number;
  /** 現在のフェーズ */
  phase: 'choose' | 'battle' | 'floor_clear';
  /** 戦闘中の段階（雑魚→階層ボス） */
  stage?: 'mob' | 'boss';
  routes: LabyrinthRoute[];
  enemy: LabyrinthEnemy | null;
  turn: number;
  /** 未確定の累積報酬（撤退で100%、敗北で50%） */
  pending_currency: number;
  pending_items: Record<string, number>;
  logs: string[];
}

export interface LabyrinthClientRun {
  floor: number;
  hp: number;
  maxhp: number;
  mp: number;
  maxmp: number;
  status: LabyrinthRun['status'];
  light_heal_used: boolean;
  thunder_extra_left: number;
  phase: LabyrinthRun['phase'];
  stage?: 'mob' | 'boss';
  routes: ReturnType<typeof maskRoutesForFaction>;
  enemy: LabyrinthRun['enemy'];
  turn: number;
  pending_currency: number;
  pending_items: Record<string, number>;
  logs: string[];
}

export interface LabyrinthView {
  best_floor: number;
  resume_floor: number | null;
  left_today: number;
  daily_limit: number;
  faction: string;
  spells: { id: string; name: string; mp: number; kind: 'attack' | 'heal' }[];
  consumables: { item_id: string; name: string; qty: number; boss_only: boolean; cure: boolean }[];
  key_count: number;
  run: LabyrinthClientRun | null;
  ranking: { user_id: string; name: string; best_floor: number }[];
}

export interface LabyrinthActionResult {
  view: LabyrinthView;
  message?: string;
  finished?: { defeated: boolean; currency: number; items: { item_id: string; qty: number }[] };
}

const ENEMY_TEMPLATES = [
  { name: '迷宮の影兵', hp: 58, atk: 18, def: 10, mag: 10, spd: 11, status_skill: undefined },
  { name: '毒霧の魔花', hp: 54, atk: 16, def: 9, mag: 16, spd: 10, status_skill: 'poison' as const },
  { name: '封魔の石像', hp: 64, atk: 17, def: 13, mag: 15, spd: 9, status_skill: 'seal' as const },
  { name: '虚脱の亡霊', hp: 56, atk: 16, def: 10, mag: 18, spd: 13, status_skill: 'weaken' as const },
];

const FLOOR_BOSS_TEMPLATES = [
  { name: '迷宮の角獣・ミノタウロス', hp: 82, atk: 20, def: 12, mag: 12, spd: 11, status_skill: 'weaken' as const },
  { name: '深紅の双頭蛇・ヒドラ', hp: 78, atk: 19, def: 10, mag: 18, spd: 12, status_skill: 'poison' as const },
  { name: '封鎖の騎士・センチネル', hp: 86, atk: 21, def: 14, mag: 14, spd: 10, status_skill: 'seal' as const },
];

const BOSS_TEMPLATES = [
  { name: '迷宮の番人・アークゴーレム', hp: 135, atk: 24, def: 15, mag: 16, spd: 11, status_skill: 'weaken' as const },
  { name: '深層の呪術王・ヴェノム', hp: 128, atk: 21, def: 13, mag: 24, spd: 14, status_skill: 'poison' as const },
  { name: '星封の魔導騎士', hp: 142, atk: 26, def: 16, mag: 22, spd: 15, status_skill: 'seal' as const },
];

export function floorScale(floor: number): number {
  return 1 + Math.max(0, floor - 1) * 0.16;
}

export function generateFloorRoutes(floor: number, rng: SeededRng): LabyrinthRoute[] {
  if (floor % 5 === 0) {
    return [
      {
        id: 'boss',
        kind: 'boss',
        label: `第${floor}階層 守護ボス部屋`,
        danger: true,
        detail: `強敵ボスが待ち受ける（撃破で迷宮の証を獲得）`,
      },
    ];
  }
  const pool: { kind: LabyrinthRouteKind; label: string; danger: boolean; detail: string }[] = [
    { kind: 'battle', label: '魔物の気配がする通路', danger: false, detail: '魔物との戦闘（通貨・素材を獲得）' },
    { kind: 'chest', label: '古びた宝箱の間', danger: false, detail: '宝箱から通貨・素材を入手' },
    { kind: 'locked_chest', label: '施錠された宝物庫', danger: false, detail: '「解錠の鍵束」1個で希少報酬を開封' },
    { kind: 'trap', label: '妖しい霧の回廊', danger: true, detail: '罠あり（回避で報酬／失敗でダメージ＋状態異常）' },
    { kind: 'spring', label: '静かな癒しの泉', danger: false, detail: 'HP・MPを35%回復し状態異常を癒す' },
  ];
  const count = rngInt(rng, 2, 3);
  const picked: LabyrinthRoute[] = [];
  const used = new Set<LabyrinthRouteKind>();
  for (let i = 0; i < count; i++) {
    let idx = rngInt(rng, 0, pool.length - 1);
    while (used.has(pool[idx].kind)) idx = (idx + 1) % pool.length;
    used.add(pool[idx].kind);
    const base = pool[idx];
    picked.push({ id: `r${i}`, ...base });
  }
  // Ensure at least one non-trap route exists
  if (picked.every((r) => r.kind === 'trap')) {
    picked[0] = { id: 'r0', kind: 'battle', label: '魔物の気配がする通路', danger: false, detail: '魔物との戦闘（通貨・素材を獲得）' };
  }
  return picked;
}

/** 派閥に応じてブラウザへ返すルート表示をマスクする */
export function maskRoutesForFaction(
  routes: LabyrinthRoute[],
  faction: EndgameFighter['faction']
): { id: string; label: string; kind_hint: string | null; danger_hint: boolean; detail_hint: string | null }[] {
  const isWind = faction === 'wind';
  const isIce = faction === 'ice';
  return routes.map((r) => {
    if (r.kind === 'boss') {
      return { id: r.id, label: r.label, kind_hint: 'boss', danger_hint: true, detail_hint: r.detail };
    }
    return {
      id: r.id,
      label: isWind ? r.label : `未知の分岐 ${r.id.replace('r', '')}`,
      kind_hint: isWind ? r.kind : null,
      danger_hint: (isWind || isIce) && r.danger,
      detail_hint: isWind ? r.detail : isIce && r.danger ? '氷の直感: 罠・危険区域を感知！' : null,
    };
  });
}

export function createLabyrinthRun(fighter: EndgameFighter, seed: number, startFloor = 1): LabyrinthRun {
  const rng = new SeededRng(seed);
  const floor = Math.max(1, Math.floor(startFloor || 1));
  const routes = generateFloorRoutes(floor, rng);
  return {
    v: 1,
    seed: rng.state,
    floor,
    hp: fighter.maxhp,
    maxhp: fighter.maxhp,
    mp: fighter.maxmp,
    maxmp: fighter.maxmp,
    atk_buff: 0,
    def_buff: 0,
    spd_buff: 0,
    status: {},
    endure_used: false,
    light_heal_used: false,
    thunder_extra_left: fighter.faction === 'thunder' ? THUNDER_MAX_EXTRA : 0,
    phase: 'choose',
    routes,
    enemy: null,
    turn: 0,
    pending_currency: 0,
    pending_items: {},
    logs: [floor > 1 ? `無限迷宮 第${floor}階層から続きの探索を開始した！` : '無限迷宮 第1階層に足を踏み入れた。'],
  };
}

function addPending(run: LabyrinthRun, itemId: string, qty: number) {
  if (qty <= 0) return;
  run.pending_items[itemId] = (run.pending_items[itemId] ?? 0) + qty;
}

function windBoost(n: number, faction: EndgameFighter['faction']): number {
  return faction === 'wind' ? Math.ceil(n * 1.25) : n;
}

function spawnEnemy(floor: number, kind: 'mob' | 'floor_boss' | 'major_boss', rng: SeededRng): LabyrinthEnemy {
  const sc = floorScale(floor);
  const tpl =
    kind === 'major_boss'
      ? BOSS_TEMPLATES[Math.floor((floor / 5 - 1) % BOSS_TEMPLATES.length)]
      : kind === 'floor_boss'
        ? FLOOR_BOSS_TEMPLATES[(floor - 1) % FLOOR_BOSS_TEMPLATES.length]
        : ENEMY_TEMPLATES[rngInt(rng, 0, ENEMY_TEMPLATES.length - 1)];
  const boss = kind !== 'mob';
  const major_boss = kind === 'major_boss';
  const hpMult = major_boss ? 1.6 : boss ? 1.3 : 1.12;
  const maxhp = Math.round(tpl.hp * sc * hpMult);
  return {
    name: `${tpl.name} (B${floor}F)`,
    boss,
    major_boss,
    maxhp,
    hp: maxhp,
    atk: Math.round(tpl.atk * sc * 1.08),
    def: Math.round(tpl.def * sc * 1.08),
    mag: Math.round(tpl.mag * sc * 1.08),
    spd: Math.round(tpl.spd * (1 + (floor - 1) * 0.05)),
    debuff_turns: 0,
    status_skill: tpl.status_skill,
  };
}

/** 分岐ルートを選択する。鍵付き宝箱で鍵を使う場合は useKey=true。通常階層の分岐後は雑魚戦→階層ボス戦へ進む */
export function resolveLabyrinthRoute(
  run: LabyrinthRun,
  fighter: EndgameFighter,
  routeId: string,
  useKey: boolean
): { run: LabyrinthRun; consumedKey: boolean; defeated: boolean } {
  const next: LabyrinthRun = structuredClone(run);
  const route = next.routes.find((r) => r.id === routeId);
  if (!route || next.phase !== 'choose') return { run: next, consumedKey: false, defeated: false };
  const rng = new SeededRng(next.seed);
  let consumedKey = false;
  let defeated = false;

  if (route.kind === 'boss') {
    next.enemy = spawnEnemy(next.floor, 'major_boss', rng);
    next.stage = 'boss';
    next.phase = 'battle';
    next.turn = 1;
    next.logs.push(`${next.enemy.name} が現れた！`);
  } else {
    if (route.kind === 'battle') {
      next.logs.push('魔物の気配がする通路へ踏み込んだ！');
    } else if (route.kind === 'chest') {
      const cur = windBoost(60 + next.floor * 15, fighter.faction);
      next.pending_currency += cur;
      const mat = next.floor >= 10 ? 'enhance_crystal' : 'enhance_shard';
      const qty = windBoost(1 + Math.floor(next.floor / 8), fighter.faction);
      addPending(next, mat, qty);
      next.logs.push(`宝箱を開けた！ ${cur} 通貨と素材を獲得。`);
    } else if (route.kind === 'locked_chest') {
      if (useKey) {
        consumedKey = true;
        const cur = windBoost(150 + next.floor * 25, fighter.faction);
        next.pending_currency += cur;
        addPending(next, 'labyrinth_crest', 1);
        addPending(next, next.floor >= 10 ? 'relic_core' : 'enhance_crystal', 1);
        next.logs.push(`解錠の鍵束で施錠された宝物庫を開けた！ 迷宮の証×1・${cur} 通貨を獲得！`);
      } else {
        next.logs.push('鍵を持っていなかったため、施錠された宝物庫を通り過ぎた。');
      }
    } else if (route.kind === 'trap') {
      // 氷の派閥は罠回避率 +50%（基本25% → 75%）
      const dodgeRate = fighter.faction === 'ice' ? 0.75 : 0.25;
      if (rng.next() < dodgeRate) {
        const cur = windBoost(50 + next.floor * 12, fighter.faction);
        next.pending_currency += cur;
        next.logs.push(
          fighter.faction === 'ice'
            ? `氷の静寂で罠を見抜いて回避した！ 隠し通貨 ${cur} を発見。`
            : `間一髪で罠を回避した！ 通貨 ${cur} を発見。`
        );
      } else {
        const dmg = Math.max(5, Math.round(next.maxhp * 0.16));
        next.hp = Math.max(0, next.hp - dmg);
        if (next.hp === 0 && fighter.endure_once && !next.endure_used) {
          next.hp = 1;
          next.endure_used = true;
          next.logs.push(`罠で ${dmg} ダメージを受けたが、土の不動で HP1 で踏みとどまった！`);
        } else {
          next.status.poison = Math.max(next.status.poison ?? 0, 3);
          next.logs.push(`罠にかかり ${dmg} ダメージと「毒」を受けた！`);
        }
        if (next.hp <= 0) defeated = true;
      }
    } else if (route.kind === 'spring') {
      const healHp = Math.round(next.maxhp * 0.35 * fighter.heal_rate);
      const healMp = Math.round(next.maxmp * 0.35);
      next.hp = Math.min(next.maxhp, next.hp + healHp);
      next.mp = Math.min(next.maxmp, next.mp + healMp);
      next.status = {};
      next.logs.push(`癒しの泉で HP+${healHp}・MP+${healMp} 回復し、状態異常が癒えた。`);
    }

    if (!defeated) {
      next.enemy = spawnEnemy(next.floor, 'mob', rng);
      next.stage = 'mob';
      next.phase = 'battle';
      next.turn = 1;
      next.logs.push(`B${next.floor}Fの魔物 ${next.enemy.name} が立ちふさがった！`);
    }
  }

  next.seed = rng.state;
  next.logs = next.logs.slice(-12);
  return { run: next, consumedKey, defeated };
}

export type LabyrinthBattleMove =
  | { kind: 'attack' }
  | { kind: 'guard' }
  | { kind: 'spell'; spell_id: string }
  | { kind: 'item'; item_name: string; effect: RpgConsumableEffect };

export function resolveLabyrinthBattleTurn(
  run: LabyrinthRun,
  fighter: EndgameFighter,
  move: LabyrinthBattleMove
): { run: LabyrinthRun; defeated: boolean; bossCleared: boolean; mobCleared?: boolean; error?: string } {
  const next: LabyrinthRun = structuredClone(run);
  const enemy = next.enemy;
  if (next.phase !== 'battle' || !enemy) return { run: next, defeated: false, bossCleared: false, error: '戦闘中ではありません' };
  const rng = new SeededRng(next.seed);

  let guarding = false;
  const pAtkMult = (next.atk_buff > 0 ? 1.2 : 1) * ((next.status.weaken ?? 0) > 0 ? 0.8 : 1);
  const eDefMult = enemy.debuff_turns > 0 ? 0.8 : 1;

  // Player action
  if (move.kind === 'attack') {
    const base = Math.max(1, Math.round((fighter.atk * pAtkMult - enemy.def * 0.45 * eDefMult) * (0.9 + rng.next() * 0.2)));
    const crit = rng.next() < 0.1;
    const dmg = crit ? Math.round(base * 1.5) : base;
    enemy.hp = Math.max(0, enemy.hp - dmg);
    next.logs.push(`${fighter.name}の攻撃！ ${enemy.name}に ${dmg} ダメージ${crit ? '（会心！）' : ''}`);
  } else if (move.kind === 'guard') {
    guarding = true;
    const mpGain = Math.max(2, Math.round(next.maxmp * 0.12));
    next.mp = Math.min(next.maxmp, next.mp + mpGain);
    next.logs.push(`${fighter.name}は防御を固めた（MP+${mpGain}）。`);
  } else if (move.kind === 'spell') {
    if ((next.status.seal ?? 0) > 0) {
      return { run: next, defeated: false, bossCleared: false, error: '封印状態のため魔法が使えません（清浄薬などで回復してください）' };
    }
    const sp = fighter.spells.find((s) => s.id === move.spell_id);
    if (!sp) return { run: next, defeated: false, bossCleared: false, error: 'その魔法は覚えていません' };
    if (next.mp < sp.mp) return { run: next, defeated: false, bossCleared: false, error: 'MPが足りません' };
    next.mp -= sp.mp;
    if (sp.kind === 'heal') {
      const baseHeal = Math.round((sp.power + fighter.mag * 0.6) * fighter.heal_rate);
      const pctHeal = sp.self_heal_pct ? Math.round(next.maxhp * sp.self_heal_pct * fighter.heal_rate) : 0;
      const heal = baseHeal + pctHeal;
      next.hp = Math.min(next.maxhp, next.hp + heal);
      if (sp.self_buff === 'atk') next.atk_buff = Math.max(next.atk_buff, 3);
      if (sp.self_buff === 'def') next.def_buff = Math.max(next.def_buff, 3);
      next.logs.push(`${sp.name}を唱えた！ HPが ${heal} 回復。`);
    } else {
      let dmg = 0;
      if (sp.hybrid) {
        const raw = sp.power + fighter.atk * (sp.atk_scale ?? 0.6) + fighter.mag * (sp.mag_scale ?? 0.6) - enemy.def * (sp.def_scale ?? 0.35) * eDefMult;
        dmg = Math.max(1, Math.round(raw * pAtkMult * (0.9 + rng.next() * 0.2)));
      } else {
        const raw = sp.power + fighter.mag * (sp.mag_scale ?? 0.7) - enemy.def * (sp.def_scale ?? 0.25) * eDefMult;
        dmg = Math.max(1, Math.round(raw * pAtkMult * (0.9 + rng.next() * 0.2)));
      }
      if (sp.pct_hp) {
        const rawPct = Math.max(1, Math.round(enemy.hp * sp.pct_hp));
        const cap = Math.max(1, Math.round(enemy.maxhp * (enemy.boss ? 0.15 : 0.25)));
        dmg += Math.min(rawPct, cap);
      }
      enemy.hp = Math.max(0, enemy.hp - dmg);
      if (sp.self_heal_pct) {
        const sh = Math.round(next.maxhp * sp.self_heal_pct * fighter.heal_rate);
        next.hp = Math.min(next.maxhp, next.hp + sh);
      }
      if (sp.self_buff === 'def') next.def_buff = Math.max(next.def_buff, 3);
      if (sp.self_buff === 'atk') next.atk_buff = Math.max(next.atk_buff, 3);
      if (sp.debuff) enemy.debuff_turns = Math.max(enemy.debuff_turns, 3);
      next.logs.push(`${sp.name}！ ${enemy.name}に ${dmg} ダメージ！`);
    }
  } else if (move.kind === 'item') {
    const ef = move.effect;
    if (ef.boss_only && !enemy.boss) {
      return { run: next, defeated: false, bossCleared: false, error: 'ボス戦専用のアイテムです' };
    }
    const parts: string[] = [];
    if (ef.hp) {
      const heal = Math.round(ef.hp * fighter.heal_rate);
      next.hp = Math.min(next.maxhp, next.hp + heal);
      parts.push(`HP+${heal}`);
    }
    if (ef.mp) {
      next.mp = Math.min(next.maxmp, next.mp + ef.mp);
      parts.push(`MP+${ef.mp}`);
    }
    if (ef.cure && hasAnyStatus(next.status)) {
      next.status = {};
      parts.push('状態異常を回復');
    }
    if (ef.atk_buff) {
      next.atk_buff = Math.max(next.atk_buff, ef.atk_buff);
      parts.push('攻魔UP');
    }
    if (ef.def_buff) {
      next.def_buff = Math.max(next.def_buff, ef.def_buff);
      parts.push('防御UP');
    }
    if (ef.spd_buff) {
      next.spd_buff = Math.max(next.spd_buff, ef.spd_buff);
      parts.push('素早さUP');
    }
    if (ef.dmg) {
      const dmg = Math.max(1, Math.round((ef.dmg + fighter.mag * 0.6 - enemy.def * 0.25) * pAtkMult * (0.9 + rng.next() * 0.2)));
      enemy.hp = Math.max(0, enemy.hp - dmg);
      parts.push(`${enemy.name}に${dmg}ダメージ`);
    }
    if (ef.debuff) {
      enemy.debuff_turns = Math.max(enemy.debuff_turns, ef.debuff);
      parts.push('敵を弱体化');
    }
    next.logs.push(`${move.item_name}を使用！（${parts.join('・') || '効果発動'}）`);
  }

  // Victory check
  if (enemy.hp <= 0) {
    if (!enemy.boss) {
      const cur = windBoost(45 + next.floor * 10, fighter.faction);
      next.pending_currency += cur;
      addPending(next, next.floor >= 10 ? 'enhance_crystal' : 'enhance_shard', 1);
      next.logs.push(`${enemy.name}を倒した！（+${cur} 通貨）`);
      next.enemy = spawnEnemy(next.floor, next.floor % 5 === 0 ? 'major_boss' : 'floor_boss', rng);
      next.stage = 'boss';
      next.phase = 'battle';
      next.turn = 1;
      next.logs.push(`階層ボス ${next.enemy.name} が現れた！`);
      next.seed = rng.state;
      next.logs = next.logs.slice(-12);
      return { run: next, defeated: false, bossCleared: false, mobCleared: true };
    }

    const isMajor = enemy.major_boss ?? next.floor % 5 === 0;
    const baseCur = isMajor ? 180 + next.floor * 30 : 100 + next.floor * 18;
    const cur = windBoost(baseCur, fighter.faction);
    next.pending_currency += cur;
    if (isMajor) {
      const crests = 1 + Math.floor(next.floor / 10);
      addPending(next, 'labyrinth_crest', crests);
      next.logs.push(`${enemy.name}を撃破！ 迷宮の証×${crests}・${cur} 通貨を獲得！`);
      // 闇の派閥: 5階層ボス撃破時に特殊深淵報酬
      if (fighter.faction === 'dark') {
        addPending(next, 'abyss_shard', 1);
        next.logs.push('闇の特権発動！ 特殊な深淵報酬「深淵の結晶×1」を獲得！');
      }
    } else {
      addPending(next, next.floor >= 5 ? 'enhance_crystal' : 'enhance_shard', next.floor >= 5 ? 1 : 2);
      next.logs.push(`${enemy.name}を撃破！ 第${next.floor}階層クリア！（+${cur} 通貨）`);
    }
    next.enemy = null;
    next.stage = undefined;
    next.phase = 'floor_clear';
    next.seed = rng.state;
    next.logs = next.logs.slice(-12);
    return { run: next, defeated: false, bossCleared: true };
  }

  // Enemy turn
  const eAtkMult = enemy.debuff_turns > 0 ? 0.8 : 1;
  const pDefMult = (next.def_buff > 0 ? 0.8 : 1) * (guarding ? 0.5 : 1);
  const useSkill = enemy.status_skill && rng.next() < (enemy.boss ? 0.35 : 0.22);
  let eDmg = Math.max(1, Math.round((enemy.atk * eAtkMult - fighter.def * 0.4) * pDefMult * (0.9 + rng.next() * 0.2)));
  if (useSkill && enemy.status_skill) {
    eDmg = Math.max(1, Math.round(eDmg * 0.85));
    const dur = enemy.status_skill === 'seal' ? 2 : 3;
    next.status[enemy.status_skill] = Math.max(next.status[enemy.status_skill] ?? 0, dur);
    next.logs.push(`${enemy.name}の特殊攻撃！ ${eDmg} ダメージ＋状態異常付与！`);
  } else {
    next.logs.push(`${enemy.name}の攻撃！ ${eDmg} ダメージを受けた。`);
  }
  next.hp = Math.max(0, next.hp - eDmg);

  // Status tick
  if (next.hp > 0) {
    const ticked = tickStatusEffects(next.hp, next.maxhp, next.status);
    next.hp = ticked.hp;
    next.status = ticked.status;
    if (ticked.poisonDmg > 0) next.logs.push(`毒で ${ticked.poisonDmg} ダメージを受けた。`);
  }

  // Endure check (土の派閥)
  if (next.hp === 0 && fighter.endure_once && !next.endure_used) {
    next.hp = 1;
    next.endure_used = true;
    next.logs.push('土の不動が発動！ HP1 で踏みとどまった！');
  }

  // Buff decrement
  if (next.atk_buff > 0) next.atk_buff--;
  if (next.def_buff > 0) next.def_buff--;
  if (next.spd_buff > 0) next.spd_buff--;
  if (enemy.debuff_turns > 0) enemy.debuff_turns--;
  next.turn++;

  next.seed = rng.state;
  next.logs = next.logs.slice(-12);
  return { run: next, defeated: next.hp <= 0, bossCleared: false };
}

/** 次の階層へ進む */
export function advanceLabyrinthFloor(run: LabyrinthRun): LabyrinthRun {
  const next: LabyrinthRun = structuredClone(run);
  if (next.phase !== 'floor_clear') return next;
  const rng = new SeededRng(next.seed);
  next.floor += 1;
  next.routes = generateFloorRoutes(next.floor, rng);
  next.phase = 'choose';
  next.logs.push(`第${next.floor}階層へ進んだ。`);
  next.seed = rng.state;
  next.logs = next.logs.slice(-12);
  return next;
}

/** 光の派閥第3弾特権: 1挑戦1回のHP40%回復 */
export function applyLightDungeonHeal(run: LabyrinthRun, fighter: EndgameFighter): { run: LabyrinthRun; ok: boolean; error?: string } {
  if (fighter.faction !== 'light') return { run, ok: false, error: '光の派閥限定の特権です' };
  if (run.light_heal_used) return { run, ok: false, error: 'この挑戦ではすでに「導きの祈り」を使いました' };
  if (run.phase === 'battle') return { run, ok: false, error: '戦闘外で使用してください' };
  const next: LabyrinthRun = structuredClone(run);
  const heal = Math.round(next.maxhp * 0.4 * fighter.heal_rate);
  next.hp = Math.min(next.maxhp, next.hp + heal);
  next.light_heal_used = true;
  next.logs.push(`光の特権「導きの祈り」発動！ HPが ${heal} 回復した。`);
  next.logs = next.logs.slice(-12);
  return { run: next, ok: true };
}

/** 雷の派閥第3弾特権: 階層クリア時の追加行動（HP/MP15%回復＋ボーナス獲得） */
export function applyThunderExtraAction(run: LabyrinthRun, fighter: EndgameFighter): { run: LabyrinthRun; ok: boolean; error?: string } {
  if (fighter.faction !== 'thunder') return { run, ok: false, error: '雷の派閥限定の特権です' };
  if (run.thunder_extra_left <= 0) return { run, ok: false, error: 'この挑戦での追加行動回数が残っていません' };
  if (run.phase !== 'floor_clear') return { run, ok: false, error: '階層クリア後に発動できます' };
  const next: LabyrinthRun = structuredClone(run);
  next.thunder_extra_left -= 1;
  const healHp = Math.round(next.maxhp * 0.15 * fighter.heal_rate);
  const healMp = Math.round(next.maxmp * 0.15);
  const bonusCur = 60 + next.floor * 12;
  next.hp = Math.min(next.maxhp, next.hp + healHp);
  next.mp = Math.min(next.maxmp, next.mp + healMp);
  next.pending_currency += bonusCur;
  addPending(next, next.floor >= 10 ? 'enhance_crystal' : 'enhance_shard', 1);
  next.logs.push(`雷の特権「閃光ステップ」発動！ 追加探索で HP+${healHp}・MP+${healMp}・${bonusCur} 通貨と素材を獲得！`);
  next.logs = next.logs.slice(-12);
  return { run: next, ok: true };
}

/** 確定報酬を計算（撤退=100%、敗北=50%） */
export function finalizeLabyrinthRewards(run: LabyrinthRun, defeated: boolean): { currency: number; items: { item_id: string; qty: number }[] } {
  const rate = defeated ? 0.5 : 1;
  const currency = Math.floor(run.pending_currency * rate);
  const items = Object.entries(run.pending_items)
    .map(([item_id, qty]) => ({ item_id, qty: defeated ? Math.floor(qty * 0.5) : qty }))
    .filter((x) => x.qty > 0);
  return { currency, items };
}
