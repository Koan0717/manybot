import type { RpgSave } from '../shared';
import type { Look } from './art';

/**
 * マップ。1文字が1タイル（文字の意味は art.ts の TILE_INFO）。
 * NPC の会話や出来事は story.ts に NPC の id ごとに書く。
 */

export type Dir = 0 | 1 | 2 | 3; // 下 / 左 / 右 / 上

export interface NpcDef {
  id: string;
  x: number;
  y: number;
  look: Look | string; // 文字列なら LOOKS のキー
  dir?: Dir;
  /** 近くをうろうろ歩く */
  wander?: boolean;
  /** 戦闘用の大きい見た目（ボス）をフィールドでもそのまま出す */
  monster?: string;
  /** 出てくる条件 */
  cond?: (s: RpgSave) => boolean;
}

export interface WarpDef {
  x: number;
  y: number;
  to: string;
  tx: number;
  ty: number;
  dir: Dir;
  /** 通れないときの理由（通れるなら null） */
  block?: (s: RpgSave) => string | null;
}

export interface ChestDef {
  id: string;
  x: number;
  y: number;
  item?: string;
  equip?: string;
  gold?: number;
}

export interface SignDef {
  x: number;
  y: number;
  id: string;
}

export interface MapDef {
  id: string;
  name: string;
  tiles: string[];
  bg: 'field' | 'dungeon' | 'forest' | 'tower' | 'hall';
  encounter?: { rate: number; groups: string[][]; scale?: number };
  npcs: NpcDef[];
  warps: WarpDef[];
  chests: ChestDef[];
  signs: SignDef[];
  /** 夜っぽく暗くする */
  dark?: boolean;
}

export const LOOKS: Record<string, Look> = {
  examiner: { hair: '#8a8a9a', style: 'short', robe: '#2a3a6a', hat: '#2a3a6a', beard: '#c8c8d0', trim: '#c9a227' },
  headmaster: { hair: '#f0f0f8', style: 'long', robe: '#4a2a80', hat: '#4a2a80', beard: '#f0f0f8', trim: '#e8c050' },
  librarian: { hair: '#6b4423', style: 'bun', robe: '#3a5a4a', glasses: true, trim: '#e8e4ee' },
  shopkeeper: { hair: '#c0703a', style: 'short', robe: '#8a5a30', trim: '#f4ecd8' },
  instructor: { hair: '#555', style: 'bald', robe: '#5a2a2a', beard: '#555', trim: '#c9a227' },
  roommate: { hair: '#3a2a20', style: 'short', robe: '#2a4a8a', trim: '#e8c050' },
  student_a: { hair: '#e8c050', style: 'long', robe: '#2a3a6a', trim: '#c9a227' },
  student_b: { hair: '#2a2a3a', style: 'short', robe: '#2a3a6a', trim: '#c9a227', glasses: true },
  student_c: { hair: '#d86a9a', style: 'bun', robe: '#2a3a6a', trim: '#c9a227' },
  student_d: { hair: '#6a4a2a', style: 'spiky', robe: '#2a3a6a', trim: '#c9a227' },
  applicant: { hair: '#7a5a3a', style: 'short', robe: '#6a6a7a', trim: '#aaaaaa' },
  vendor: { hair: '#e8742a', style: 'bun', robe: '#c0392b', trim: '#fff27a' },
  vendor2: { hair: '#2a2a3a', style: 'short', robe: '#27ae60', trim: '#fff27a' },
  arena_clerk: { hair: '#d8d8e0', style: 'short', robe: '#7a1f2b', trim: '#e8c050' },
  musician: { hair: '#9a7ad8', style: 'long', robe: '#8e44ad', hat: '#8e44ad', trim: '#fff27a' },
  rio: { hair: '#e8742a', style: 'spiky', robe: '#7a1f2b', trim: '#f0a030' },
  mina: { hair: '#7ec8f0', style: 'long', robe: '#1f3f7a', trim: '#8fd0ff' },
  seira: { hair: '#9a7ad8', style: 'long', robe: '#3a2a6a', trim: '#e8c050', glasses: true },
  labyrinth_keeper: { hair: '#e8e4ff', style: 'long', robe: '#261844', hat: '#261844', trim: '#b794f4' },
  guild_clerk: { hair: '#b83227', style: 'bun', robe: '#1e3a5f', trim: '#f0d060' },
  forge_master: { hair: '#4a4a55', style: 'spiky', robe: '#5c2c16', beard: '#3a3a45', trim: '#f59e0b' },
  town_elder: { hair: '#e5e7eb', style: 'short', robe: '#5c4d3c', beard: '#e5e7eb', trim: '#d4b483' },
  hunter: { hair: '#4a3728', style: 'spiky', robe: '#2e5939', trim: '#c8a96e' },
};

const ch =
  (min: number, max = 99) =>
  (s: RpgSave) =>
    s.chapter >= min && s.chapter <= max;
const not = (flag: string) => (s: RpgSave) => !s.flags.includes(flag);

export const MAPS: Record<string, MapDef> = {
  gate: {
    id: 'gate',
    name: '学院正門前',
    bg: 'field',
    tiles: [
      'WWWWWWWWWWWWWWWWWWWWWWWW',
      'WWWWWWWWWWWWWWWWWWWWWWWW',
      'WWWWWWWWWWWWWWWWWWWWWWWW',
      'WWWWWWWWWWWWWWWWWWWWWWWW',
      'WWWWWWWWWWWEEWWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
      'WWWWWWWWW======WWWWWWWWW',
      'WWWWWWWW===FF===WWWWWWWW',
      '==========FFFF==========',
      'WWWW======FFFF======WWWW',
      'WWWWWWWW========WWWWWWWW',
      'WWWWWWWWW======WWWWWWWWW',
      'WWWWWWWWWWN==WWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
      'WWWWWWWWWWW==WWWWWWWWWWW',
    ],
    npcs: [
      { id: 'examiner', x: 13, y: 8, look: 'examiner', dir: 0 },
      { id: 'applicant', x: 8, y: 12, look: 'applicant', dir: 2, cond: ch(0, 0) },
      { id: 'gate_guard', x: 10, y: 8, look: 'student_d', dir: 0, cond: ch(1) },
    ],
    warps: [
      {
        x: 11,
        y: 4,
        to: 'campus',
        tx: 14,
        ty: 20,
        dir: 3,
        block: (s) => (s.chapter >= 1 ? null : '門は固く閉ざされている。\n入学試験に合格した者しか通れないようだ。'),
      },
      {
        x: 12,
        y: 4,
        to: 'campus',
        tx: 15,
        ty: 20,
        dir: 3,
        block: (s) => (s.chapter >= 1 ? null : '門は固く閉ざされている。\n入学試験に合格した者しか通れないようだ。'),
      },
      {
        x: 0,
        y: 10,
        to: 'exam',
        tx: 1,
        ty: 12,
        dir: 3,
        block: (s) => (s.flags.includes('exam_briefed') ? null : '西の道だ。この先に「試験の迷宮」がある……\n先に正門の前の試験官に話を聞こう。'),
      },
      { x: 23, y: 10, to: 'outer_forest', tx: 14, ty: 1, dir: 0 },
      { x: 11, y: 17, to: 'town', tx: 14, ty: 1, dir: 0 },
      { x: 12, y: 17, to: 'town', tx: 15, ty: 1, dir: 0 },
    ],
    chests: [],
    signs: [{ x: 10, y: 14, id: 'gate_south' }],
  },

  exam: {
    id: 'exam',
    name: '試験の迷宮',
    bg: 'dungeon',
    dark: true,
    tiles: [
      'kkkkkkkkkkkkkkkkkkkk',
      'kkkkkkLsssssLkkkkkkk',
      'kkkkkkksmmmskkkkkkkk',
      'kkkkkkksssssskkkkkkk',
      'kkkkkkkkLssLkkkkkkkk',
      'kssssssskssssssssssk',
      'kskkkkkskskkkkkkkksk',
      'kskssssskssssssssksk',
      'kskskkkkkkkkkkkskksk',
      'kskssssssssssssskssk',
      'kskkkkkkkskkkkkkkksk',
      'kssssssssssssssssssk',
      'kskkkkkkkkkkkkkkkkkk',
      'kSkkkkkkkkkkkkkkkkkk',
      'kkkkkkkkkkkkkkkkkkkk',
    ],
    encounter: { rate: 0.075, groups: [['slime'], ['slime', 'slime'], ['bat'], ['slime', 'bat'], ['pixie'], ['pixie', 'slime'], ['bat', 'bat']] },
    npcs: [{ id: 'golem', x: 9, y: 2, look: 'examiner', monster: 'golem', cond: not('exam_cleared') }],
    warps: [{ x: 1, y: 13, to: 'gate', tx: 1, ty: 10, dir: 2 }],
    chests: [
      { id: 'exam1', x: 1, y: 5, item: 'potion' },
      { id: 'exam2', x: 16, y: 7, item: 'ether' },
      { id: 'exam3', x: 17, y: 9, gold: 60 },
    ],
    signs: [],
  },

  campus: {
    id: 'campus',
    name: 'エリシア魔法学院 中庭',
    bg: 'field',
    tiles: [
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
      'T...........QQZZQQ......YYY..T',
      'T.,.........QQKAQQ......YYY..T',
      'T..RRRRR....QQKKQQ......YYY..T',
      'T..RRRRR....QKEEKQ......YDY..T',
      'T..WwWwW...h..==..h......=...T',
      'T..WWDWW......==.........=...T',
      'T....=........==.........=...T',
      'T.,..=====================...T',
      'T....=......======.....RRRRR.T',
      '======......==F===.....RRRRR.T',
      'T....=.....N======.....WwWwW.T',
      'T....=......======.....WDWWW.T',
      'T.RRRRR.......===========....T',
      'T.RRRRR.......==.............T',
      'T.WwWwW.......==.....RRRRRR..T',
      'T.WWWDW.......==.....RRRRRR..T',
      'T....=........==.....WwWWwW..T',
      'T....===========.....WWDWWW..T',
      'T.,.....,.....==========....,T',
      'T............h==h............T',
      'TTTTTTTTTTTTTT==TTTTTTTTTTTTTT',
    ],
    npcs: [
      { id: 'rio', x: 17, y: 10, look: 'rio', dir: 1 },
      { id: 'seira', x: 2, y: 9, look: 'seira', dir: 0 },
      { id: 'student1', x: 8, y: 9, look: 'student_a', wander: true },
      { id: 'student2', x: 20, y: 7, look: 'student_b', wander: true },
      { id: 'student3', x: 9, y: 19, look: 'student_c', wander: true },
      { id: 'student4', x: 26, y: 13, look: 'student_d', wander: true, cond: ch(0, 1) },
      { id: 'vendor', x: 12, y: 12, look: 'vendor', dir: 0, cond: ch(2, 2) },
      { id: 'vendor2', x: 17, y: 12, look: 'vendor2', dir: 0, cond: ch(2, 2) },
      { id: 'musician', x: 12, y: 9, look: 'musician', dir: 0, cond: ch(2) },
    ],
    warps: [
      { x: 14, y: 4, to: 'hall', tx: 9, ty: 12, dir: 3 },
      { x: 15, y: 4, to: 'hall', tx: 10, ty: 12, dir: 3 },
      { x: 5, y: 6, to: 'library', tx: 5, ty: 11, dir: 3 },
      { x: 24, y: 12, to: 'dorm', tx: 10, ty: 7, dir: 3 },
      { x: 5, y: 16, to: 'shop', tx: 5, ty: 7, dir: 3 },
      { x: 23, y: 18, to: 'training', tx: 10, ty: 7, dir: 3 },
      {
        x: 25,
        y: 4,
        to: 'tower',
        tx: 9,
        ty: 24,
        dir: 3,
        block: (s) => (s.flags.includes('tower_open') ? null : '時計塔だ。扉には古い封印の紋章が刻まれていて、びくともしない。'),
      },
      {
        x: 0,
        y: 10,
        to: 'forest',
        tx: 28,
        ty: 10,
        dir: 1,
        block: (s) => (s.flags.includes('forest_briefed') ? null : '森へ続く小道だ。\n入口にいる先輩に話を聞いてから行こう。'),
      },
      { x: 14, y: 21, to: 'gate', tx: 11, ty: 6, dir: 0 },
      { x: 15, y: 21, to: 'gate', tx: 12, ty: 6, dir: 0 },
    ],
    chests: [],
    signs: [{ x: 11, y: 11, id: 'notice' }],
  },

  hall: {
    id: 'hall',
    name: '大講堂',
    bg: 'hall',
    tiles: [
      '####################',
      '##BBBB########BBBB##',
      '#p_______cc_______p#',
      '#________cc________#',
      '#p_t_t___cc___t_t_p#',
      '#________cc________#',
      '#p_t_t___cc___t_t_p#',
      '#________cc________#',
      '#p_t_t___cc___t_t_p#',
      '#________cc________#',
      '#p_______cc_______p#',
      '#________cc________#',
      '#P_______cc_______P#',
      '#########DD#########',
    ],
    npcs: [
      { id: 'headmaster', x: 9, y: 2, look: 'headmaster', dir: 0 },
      { id: 'student5', x: 3, y: 9, look: 'student_b', dir: 2 },
      { id: 'student6', x: 16, y: 5, look: 'student_a', dir: 1 },
    ],
    warps: [
      { x: 9, y: 13, to: 'campus', tx: 14, ty: 5, dir: 0 },
      { x: 10, y: 13, to: 'campus', tx: 15, ty: 5, dir: 0 },
    ],
    chests: [],
    signs: [],
  },

  library: {
    id: 'library',
    name: '大図書館',
    bg: 'hall',
    tiles: [
      '####################',
      '#BBBBBBBB##BBBBBBBB#',
      '#__________________#',
      '#_BBBB_BBBB_BBBB___#',
      '#__________________#',
      '#_BBBB_BBBB_BBBB___#',
      '#______________t___#',
      '#_ttt__________t___#',
      '#__________________#',
      '#_BBBB_BBBB_______P#',
      '#__________________#',
      '#P________________P#',
      '#####D##############',
    ],
    npcs: [
      { id: 'librarian', x: 17, y: 7, look: 'librarian', dir: 1 },
      { id: 'mina', x: 3, y: 8, look: 'mina', dir: 3 },
      { id: 'student7', x: 9, y: 4, look: 'student_c', wander: true },
    ],
    warps: [{ x: 5, y: 12, to: 'campus', tx: 5, ty: 7, dir: 0 }],
    chests: [],
    signs: [{ x: 12, y: 3, id: 'book_history' }],
  },

  dorm: {
    id: 'dorm',
    name: '学生寮',
    bg: 'hall',
    tiles: [
      '####################',
      '#b_P_b_##__b_P_b___#',
      '#______##__________#',
      '#______##___t__t___#',
      '#__________________#',
      '#_tt_______________#',
      '#__________________#',
      '#P_______________P_#',
      '##########D#########',
    ],
    npcs: [{ id: 'roommate', x: 14, y: 4, look: 'roommate', dir: 0 }],
    warps: [{ x: 10, y: 8, to: 'campus', tx: 24, ty: 13, dir: 0 }],
    chests: [{ id: 'dorm1', x: 18, y: 1, item: 'potion' }],
    signs: [],
  },

  shop: {
    id: 'shop',
    name: '購買部',
    bg: 'hall',
    tiles: [
      '####################',
      '#BBB____________BBB#',
      '#__________________#',
      '#_CCCCCCC__________#',
      '#__________________#',
      '#__________t__t____#',
      '#__________________#',
      '#P________________P#',
      '#####D##############',
    ],
    npcs: [
      { id: 'shopkeeper', x: 5, y: 2, look: 'shopkeeper', dir: 0 },
      { id: 'student8', x: 13, y: 4, look: 'student_d', dir: 0 },
      { id: 'market_guide', x: 17, y: 3, look: 'vendor2', dir: 0 },
    ],
    warps: [{ x: 5, y: 8, to: 'campus', tx: 5, ty: 17, dir: 0 }],
    chests: [],
    signs: [],
  },

  training: {
    id: 'training',
    name: '魔法訓練場',
    bg: 'hall',
    tiles: [
      '###D################',
      '#P______________P__#',
      '#__________________#',
      '#___mmm______mmm___#',
      '#__________________#',
      '#__________________#',
      '#___t__________t___#',
      '#__________________#',
      '##########D#########',
    ],
    npcs: [{ id: 'instructor', x: 10, y: 2, look: 'instructor', dir: 0 }],
    warps: [
      { x: 10, y: 8, to: 'campus', tx: 23, ty: 19, dir: 0 },
      // 奥の闘技場（PvP）
      { x: 3, y: 0, to: 'arena', tx: 10, ty: 7, dir: 3 },
    ],
    chests: [],
    signs: [],
  },

  arena: {
    id: 'arena',
    name: '闘技場',
    bg: 'hall',
    tiles: [
      '####################',
      '#P____cccccccc____P#',
      '#_____c______c_____#',
      '#_____c______c_____#',
      '#_____c______c_____#',
      '#_____cccccccc_____#',
      '#__________________#',
      '#P________________P#',
      '##########D#########',
    ],
    npcs: [{ id: 'arena_clerk', x: 4, y: 6, look: 'arena_clerk', dir: 0 }],
    warps: [{ x: 10, y: 8, to: 'training', tx: 3, ty: 1, dir: 0 }],
    chests: [],
    signs: [],
  },

  forest: {
    id: 'forest',
    name: '星詠みの森',
    bg: 'forest',
    tiles: [
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
      'TTT*****TTTTTTTTTTTTTTTTTTTTTT',
      'TTT*****TTTTTTTTTTTTTTTTTTTTTT',
      'TTT**:**TTTTTTTTTTTTTT;;;;;TTT',
      'TTTTT:TTTTTTTTTTTT,TTT;;;;;TTT',
      'TTTTT:TTTTTTTTTTTTTTTT;;;;;TTT',
      'TTTTT:TTTTTT:::::::::TTT;TTTTT',
      'TTTTT:TTTTTT:;;;;;;;:;;;;;;;TT',
      'TT;;;:T,TTTT:;,;;;;;:;;;;;;;TT',
      'TT;;;:TTT,TT:;;;;;;;:;;;;;;;TT',
      'TT;,;:TTTTTT:TTTTTTT::::::::::',
      'TT;;;:;;;;;;:TTTTTTTT;;;;;;;TT',
      'TT;;;:;;,;;;:TT,TTTTT;;,;;;;TT',
      'TTTTT:;;;;;;:TTTTTTTT;;;;;;;TT',
      'TTTTT::::::::TTTTTTTT;;;;;;;TT',
      'TTTTTTTTTTTT;;;;;;;TT;;;;;;TTT',
      'TTTTTTTTTTTT;;;;;;;TT;~~~~;TTT',
      'TTTTTTTTTT,T;;;;;;;TT;~~~~;TTT',
      'TTTTTTTTTTTT;;;;;;;TT;~~~~;TTT',
      'TTTTTTTTTTTTTTTTTTTTT;;;;;;TTT',
      'TTTTTTTTTTTTTTTTTTTTTTTTT,TTTT',
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    encounter: {
      rate: 0.08,
      groups: [['wisp'], ['mushroom'], ['wolf'], ['wisp', 'wisp'], ['mushroom', 'wisp'], ['wolf', 'wolf'], ['wolf', 'mushroom', 'wisp']],
    },
    npcs: [{ id: 'guardian', x: 5, y: 2, look: 'examiner', monster: 'guardian', cond: not('forest_clear') }],
    warps: [{ x: 29, y: 10, to: 'campus', tx: 1, ty: 10, dir: 2 }],
    chests: [
      { id: 'forest1', x: 26, y: 3, equip: 'robe_weave' },
      { id: 'forest2', x: 17, y: 18, item: 'hipotion' },
      { id: 'forest3', x: 2, y: 8, gold: 200 },
    ],
    signs: [],
  },

  tower: {
    id: 'tower',
    name: '時計塔',
    bg: 'tower',
    dark: true,
    tiles: [
      'YYYYYYLYYYYYYLYYYYYY',
      'YYYYYYyyyyyyyyYYYYYY',
      'YYYYYYyymmmmyyYYYYYY',
      'YYYYYYyyyyyyyyYYYYYY',
      'YYYYYLYYYyyYYYLYYYYY',
      'YYYYyyyyyyyyyyyyyyYY',
      'YYYYyyyyyyyyyyyyyyYY',
      'YYYYyyyyyyyyyyyyyyYY',
      'YYYYYYYYYYYYYYYYyyYY',
      'YYYYYYLYYYYYLYYYyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyYYYYYYYYYYYYYYYY',
      'YYyyYYYYLYYYYYLYYYYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYYYYYYYYYYYYYYYyyYY',
      'YYYYYLYYYYYYLYYYyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYyyyyyyyyyyyyyyyyYY',
      'YYYYYYYYyyyyYYYYYYYY',
      'YYYYYYYYYDDYYYYYYYYY',
    ],
    encounter: {
      rate: 0.08,
      groups: [
        ['shadow'],
        ['gargoyle'],
        ['grimoire'],
        ['shadow', 'grimoire'],
        ['gargoyle', 'shadow'],
        ['grimoire', 'grimoire'],
        ['shadow', 'gargoyle', 'grimoire'],
      ],
    },
    npcs: [{ id: 'nox', x: 9, y: 2, look: 'examiner', monster: 'nox', cond: not('tower_clear') }],
    warps: [
      { x: 9, y: 25, to: 'campus', tx: 25, ty: 5, dir: 0 },
      { x: 10, y: 25, to: 'campus', tx: 25, ty: 5, dir: 0 },
    ],
    chests: [
      { id: 'tower1', x: 17, y: 21, item: 'hipotion' },
      { id: 'tower2', x: 2, y: 16, item: 'ether' },
      { id: 'tower3', x: 2, y: 10, item: 'elixir' },
      { id: 'tower4', x: 17, y: 5, equip: 'wand_star' },
    ],
    signs: [],
  },

  town: {
    id: 'town',
    name: '門前町エリシア',
    bg: 'field',
    tiles: [
      'TTTTTTTTTTTTTT==TTTTTTTTTTTTTT',
      'T.............==.............T',
      'T..,.........N==..h.......,..T',
      'T.RRRRR.......==.....RRRRRR..T',
      'T.RRRRR.......==.....RRRRRR..T',
      'T.WWWWW.......==.....WWWWWW..T',
      'T.WWWDW.......==.....WWWDWW..T',
      'T....=........==........=....T',
      'T....====================....T',
      'T..,..h...==========..h...,..T',
      'T.........====================',
      'T..,......====F===============',
      'T.........==========.........T',
      'T..RRRRR..==========..RRRRR..T',
      'T..RRRRR......==......RRRRR..T',
      'T..WWWWW......==......WWWWW..T',
      'T..WWDWW......==......WWDWW..T',
      'T....====================....T',
      'TT..,.........==.........,..TT',
      'TTT..........h==h..........TTT',
      'TTTTT.........==.........TTTTT',
      'TTTTTTTTTTTTTT==TTTTTTTTTTTTTT',
    ],
    npcs: [
      { id: 'town_guide', x: 12, y: 7, look: 'student_a', dir: 0 },
      { id: 'town_elder', x: 11, y: 11, look: 'town_elder', dir: 2 },
      { id: 'town_child', x: 17, y: 11, look: 'student_c', dir: 1, wander: true },
      { id: 'town_traveler', x: 16, y: 17, look: 'applicant', dir: 3 },
    ],
    warps: [
      { x: 14, y: 0, to: 'gate', tx: 11, ty: 16, dir: 3 },
      { x: 15, y: 0, to: 'gate', tx: 12, ty: 16, dir: 3 },
      { x: 5, y: 6, to: 'inn', tx: 7, ty: 7, dir: 3 },
      { x: 24, y: 6, to: 'town_shop', tx: 7, ty: 7, dir: 3 },
      { x: 5, y: 16, to: 'guild', tx: 7, ty: 7, dir: 3 },
      { x: 24, y: 16, to: 'forge', tx: 7, ty: 7, dir: 3 },
      { x: 29, y: 10, to: 'outer_forest', tx: 1, ty: 9, dir: 2 },
      { x: 29, y: 11, to: 'outer_forest', tx: 1, ty: 10, dir: 2 },
      { x: 14, y: 21, to: 'abyss_dungeon', tx: 10, ty: 1, dir: 0 },
      { x: 15, y: 21, to: 'abyss_dungeon', tx: 11, ty: 1, dir: 0 },
    ],
    chests: [],
    signs: [{ x: 13, y: 2, id: 'town_sign' }],
  },

  inn: {
    id: 'inn',
    name: '旅人の宿',
    bg: 'hall',
    tiles: [
      'wwwwwwwwwwwwwwww',
      'wwL__w____w__Lww',
      'w_b__w____w__b_w',
      'w______________w',
      'w_____CCCC_____w',
      'w______________w',
      'w__t__cccc__t__w',
      'w_____cccc_____w',
      'wwwwwwwDDwwwwwww',
    ],
    npcs: [{ id: 'innkeeper', x: 7, y: 3, look: 'vendor2', dir: 0 }],
    warps: [
      { x: 7, y: 8, to: 'town', tx: 5, ty: 7, dir: 0 },
      { x: 8, y: 8, to: 'town', tx: 5, ty: 7, dir: 0 },
    ],
    chests: [{ id: 'inn1', x: 1, y: 2, item: 'potion' }],
    signs: [],
  },

  town_shop: {
    id: 'town_shop',
    name: '町の道具屋',
    bg: 'hall',
    tiles: [
      'wwwwwwwwwwwwwwww',
      'wwL__BBBBBB__Lww',
      'w______________w',
      'w___CCCCCCCC___w',
      'w______________w',
      'w__t__cccc__t__w',
      'w_____cccc_____w',
      'w_____cccc_____w',
      'wwwwwwwDDwwwwwww',
    ],
    npcs: [
      { id: 'town_merchant', x: 7, y: 2, look: 'shopkeeper', dir: 0 },
      { id: 'town_scholar', x: 12, y: 4, look: 'librarian', dir: 1 },
    ],
    warps: [
      { x: 7, y: 8, to: 'town', tx: 24, ty: 7, dir: 0 },
      { x: 8, y: 8, to: 'town', tx: 24, ty: 7, dir: 0 },
    ],
    chests: [],
    signs: [],
  },

  guild: {
    id: 'guild',
    name: '冒険者ギルド',
    bg: 'hall',
    tiles: [
      'wwwwwwwwwwwwwwww',
      'wwL__BBBBBB__Lww',
      'w______________w',
      'w___CCCCCCCC___w',
      'w______________w',
      'w__t__cccc__t__w',
      'w_____cccc_____w',
      'w_____cccc_____w',
      'wwwwwwwDDwwwwwww',
    ],
    npcs: [{ id: 'guild_clerk', x: 7, y: 2, look: 'guild_clerk', dir: 0 }],
    warps: [
      { x: 7, y: 8, to: 'town', tx: 5, ty: 17, dir: 0 },
      { x: 8, y: 8, to: 'town', tx: 5, ty: 17, dir: 0 },
    ],
    chests: [],
    signs: [],
  },

  forge: {
    id: 'forge',
    name: '精錬所',
    bg: 'hall',
    tiles: [
      'wwwwwwwwwwwwwwww',
      'wwL__wL__Lw__Lww',
      'w______________w',
      'w___CCCCCCCC___w',
      'w______________w',
      'w__t__cccc__t__w',
      'w_L___cccc___L_w',
      'w_____cccc_____w',
      'wwwwwwwDDwwwwwww',
    ],
    npcs: [{ id: 'forge_master', x: 7, y: 2, look: 'forge_master', dir: 0 }],
    warps: [
      { x: 7, y: 8, to: 'town', tx: 24, ty: 17, dir: 0 },
      { x: 8, y: 8, to: 'town', tx: 24, ty: 17, dir: 0 },
    ],
    chests: [],
    signs: [],
  },

  outer_forest: {
    id: 'outer_forest',
    name: '蒼霧の森',
    bg: 'forest',
    tiles: [
      'TTTTTTTTTTTTTT==TTTTTTTTTTTT',
      'TTT;;;;;,,,;;;==T;;;;;;;TTTT',
      'TT;;,,,;;;;;;;==:;;;,,,;;;TT',
      'T;;:::;;;;;;::===::;;;;;;::T',
      'T;::;;;T;;;;:==T==:;;;T;;;TT',
      'T;::;;TTT;;;:==;==:;;TTT;;TT',
      'T;::;;;T;;;;;====;;;;;T;;;TT',
      'T;::;;,,,;;;;====;;;;,,,;;TT',
      'T::::;;;;;;::====::;;;;;;;TT',
      '=============;;;;=====;;;;TT',
      '=============;;;;=====;~~~TT',
      'T::::;;;;;;::====::;;;;~~~TT',
      'T;::;;,,,;;;;====;;;;;;~~~TT',
      'T;::;;;;;;;::====::;;;;;;;TT',
      'T;::;;T;;;;::====::;;;;;T;TT',
      'T;;::TTT;;;;:====:;;;,,,;;TT',
      'T;;:::T;;;;;:====:;;,,,,,;TT',
      'TT;;;,,,;;;;;====;;;;;;;;TTT',
      'TTT;;;;;;;;;;,,,,;;;;;;;TTTT',
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    encounter: {
      rate: 0.06,
      scale: 1.15,
      groups: [['slime'], ['bat'], ['pixie'], ['slime', 'bat'], ['mushroom'], ['wisp']],
    },
    npcs: [{ id: 'forest_hunter', x: 5, y: 8, look: 'hunter', dir: 0 }],
    warps: [
      { x: 0, y: 9, to: 'town', tx: 28, ty: 10, dir: 1 },
      { x: 0, y: 10, to: 'town', tx: 28, ty: 11, dir: 1 },
      { x: 14, y: 0, to: 'gate', tx: 22, ty: 10, dir: 1 },
      { x: 15, y: 0, to: 'gate', tx: 22, ty: 10, dir: 1 },
    ],
    chests: [
      { id: 'outer_forest1', x: 22, y: 3, item: 'potion' },
      { id: 'outer_forest2', x: 24, y: 15, item: 'ether' },
      { id: 'outer_forest3', x: 12, y: 16, gold: 120 },
    ],
    signs: [],
  },

  abyss_dungeon: {
    id: 'abyss_dungeon',
    name: '古の迷宮',
    bg: 'dungeon',
    dark: true,
    tiles: [
      '##########==##########',
      '########LssssL########',
      '########ssssss########',
      '###Lssssss==ssssssL###',
      '##ssssssss==ssssssss##',
      '##ssssssss==ssssssss##',
      '####p###ss==ss###p####',
      '##ssss##ss==ss##ssss##',
      '##ssss##ss==ss##ssss##',
      '##ssssss==mm==ssssss##',
      '##ssssss==mm==ssssss##',
      '####L###ss==ss###L####',
      '######p#ss==ss#p######',
      '##ssssss______ssssss##',
      '##sssss________sssss##',
      '##sssss___mm___sssss##',
      '##sssss________sssss##',
      '##Lssss________ssssL##',
      '######p________p######',
      '######################',
    ],
    encounter: {
      rate: 0.065,
      scale: 1.25,
      groups: [['slime', 'bat'], ['pixie', 'bat'], ['wisp'], ['mushroom'], ['wisp', 'mushroom']],
    },
    npcs: [{ id: 'labyrinth_keeper', x: 10, y: 15, look: 'labyrinth_keeper', dir: 3 }],
    warps: [
      { x: 10, y: 0, to: 'town', tx: 14, ty: 20, dir: 3 },
      { x: 11, y: 0, to: 'town', tx: 15, ty: 20, dir: 3 },
    ],
    chests: [
      { id: 'abyss_d1', x: 3, y: 8, item: 'hipotion' },
      { id: 'abyss_d2', x: 18, y: 8, item: 'ether' },
      { id: 'abyss_d3', x: 18, y: 15, gold: 250 },
    ],
    signs: [],
  },
};

/** 戦闘に負けたとき・最初に戻る場所 */
export function respawnPoint(s: RpgSave): { map: string; x: number; y: number; dir: Dir } {
  return s.chapter >= 1 ? { map: 'dorm', x: 4, y: 3, dir: 0 } : { map: 'gate', x: 11, y: 14, dir: 3 };
}

/** 訓練場の「模擬戦」で出す敵（いちばん進んだ地域のもの） */
export function sparringGroups(s: RpgSave): string[][] {
  if (s.flags.includes('tower_open')) return MAPS.tower.encounter!.groups;
  if (s.flags.includes('forest_briefed')) return MAPS.forest.encounter!.groups;
  return MAPS.exam.encounter!.groups;
}
