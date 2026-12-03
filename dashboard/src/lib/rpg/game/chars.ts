/**
 * キャラクターのドット絵。
 *  - フィールド用: 16x24 のちびキャラ（大きな頭・大きな瞳）。文字の型紙を重ねて作る
 *  - 会話用の顔: 32x32 のバストアップ。図形と型紙を組み合わせて描く
 *
 * 型紙の文字
 *   .  透明        o  輪郭（あとで隣の色を暗くした色にする）
 *   s S  肌 / 影   k  ほお   m  口
 *   e  まつげ  E  瞳の光  i  瞳  j  瞳の明るいところ
 *   r R q  服 / 影 / 光   t  縁取り   w  えり（白）
 *   p  タイツ   b  靴
 *   h H L  髪 / 影 / ツヤ
 *   g  メガネ   B  ひげ   x y z  帽子 / 影 / 光
 */
import type { Look } from './art';

export const CHAR_W = 16;
export const CHAR_H = 24;

type Grid = string[];
type RGB = [number, number, number];

const fit = (g: Grid, w = 16): Grid => g.map((r) => (r + '.'.repeat(w)).slice(0, w));
const mirror = (g: Grid): Grid => g.map((r) => r.split('').reverse().join(''));

// ───────────── フィールド用（下向き） ─────────────

const HEAD_D: Grid = fit([
  '................',
  '................',
  '................',
  '...oooooooooo...',
  '..ossssssssssso.',
  '.osssssssssssso.',
  '.osssssssssssso.',
  '.osssssssssssso.',
  '.oseeessssseeeso',
  '.osEiissssEiiso.',
  '.osijissssijiso.',
  '.oskksmmsskksso.',
  '..oSssssssssSo..',
  '...ooSSSSSSoo...',
]);

const BODY_D: Grid = fit([
  '....oRwttwRo....',
  '...orrrttrrro...',
  '..oRrrrrrrrrRo..',
  '..osRrrrrrrRso..',
  '...oRttttttRo...',
  '..oRrrrrrrrrRo..',
  '..otttttttttto..',
]);
const BODY_D_SWING: Grid = fit([
  '....oRwttwRo....',
  '...orrrttrrro...',
  '..oRrrrrrrrrRo..',
  '..oRrrrrrrrRso..',
  '..osRttttttRo...',
  '..oRrrrrrrrrRo..',
  '..otttttttttto..',
]);
const FEET_STAND: Grid = fit(['....oppppppo....', '....obboobbo....', '....oooooooo....']);
const FEET_WALK: Grid = fit(['....oppppppo....', '....obbooppo....', '....oooo.obbo...']);

// ───────────── フィールド用（横向き・左） ─────────────

const HEAD_S: Grid = fit([
  '................',
  '................',
  '................',
  '....ooooooooo...',
  '...ossssssssso..',
  '..osssssssssso..',
  '..osssssssssso..',
  '..osssssssssso..',
  '.oeeessssssssso.',
  '.oEiisssssssso..',
  '.oijissssssso...',
  '.ommkkssssssso..',
  '..oSSssssssSo...',
  '....ooSSSSoo....',
]);
const BODY_S: Grid = fit([
  '.....owrrRo.....',
  '....orrrrrRo....',
  '....orrrrrRo....',
  '....orrsrrRo....',
  '....oRttttRo....',
  '...oRrrrrrrRo...',
  '...otttttttto...',
]);
const BODY_S_SWING: Grid = fit([
  '.....owrrRo.....',
  '....orrrrrRo....',
  '....orrrrrRo....',
  '....orrrrsRo....',
  '....oRttttRo....',
  '...oRrrrrrrRo...',
  '...otttttttto...',
]);
const FEET_S_STAND: Grid = fit(['.....oppppo.....', '.....obbbbo.....', '.....oooooo.....']);
const FEET_S_WALK: Grid = fit(['....oppo.opo....', '...obbo..obbo...', '...oooo..oooo...']);

// ───────────── 髪型（下向き / 上向き / 横向き） ─────────────

type HairSet = { down: Grid; up: Grid; side: Grid };

const CAP_D: Grid = [
  '................',
  '....oooooooo....',
  '..oohhLLLhhhoo..',
  '.ohhLLLhhhhhhho.',
  'ohhLLhhhhhhhhhho',
  'ohhhhhhhhhhhhhho',
  'ohhhHhhhhHhhhHho',
  'ohH.hHh..hHh.Hho',
  'oH...H.....H..Ho',
  'oH............Ho',
  'oH............Ho',
  '.o............o.',
];
const CAP_U: Grid = [
  '................',
  '....oooooooo....',
  '..oohhhhhhhhoo..',
  '.ohhhhhhhhhhhho.',
  'ohhLLhhhhhhLLhho',
  'ohhhLLhhhhLLhhho',
  'ohhhhhhhhhhhhhho',
  'ohhhhhhhhhhhhhho',
  'ohhhhhhhhhhhhhho',
  'oHhhhhhhhhhhhhHo',
  'oHHhhhhhhhhhhHHo',
  '.oHHHhhhhhhHHHo.',
  '..ooHHHHHHHHoo..',
  '....oooooooo....',
];
const CAP_S: Grid = [
  '................',
  '....ooooooooo...',
  '..oohhLLLhhhoo..',
  '.ohhLLhhhhhhhho.',
  'ohhhhhhhhhhhhhho',
  'ohHhhhhhhhhhhhho',
  'oH.hHhhhhhhhhhho',
  'o...H..ohhhhhhho',
  '.......ohhhhhhHo',
  '.......ohhhhhHHo',
  '.......oHhhhHHo.',
  '........oHHHHo..',
  '.........oooo...',
];

const LONG_D_EXTRA: Grid = [
  'oH............Ho',
  'oH............Ho',
  'ohH..........Hho',
  'ohH..........Hho',
  'ohH..........Hho',
  'oHH..........HHo',
  '.oH..........Ho.',
  '..o..........o..',
];
const LONG_U_EXTRA: Grid = ['.ohhhhhhhhhhhho.', '.ohhhhhhhhhhhho.', '.ohhhhhhhhhhhho.', '.oHhhhhhhhhhhHo.', '..oHHhhhhhhHHo..', '...oooooooooo...'];
const LONG_S_EXTRA: Grid = ['........ohhhhHo.', '........ohhhhHo.', '........oHhhhHo.', '........oHhhHHo.', '.........oHHHo..', '..........ooo...'];

function hairSet(style: Look['style']): HairSet | null {
  if (style === 'bald') return null;
  let down = [...CAP_D];
  let up = [...CAP_U];
  let side = [...CAP_S];
  if (style === 'spiky') {
    const top = ['..o...o..o...o..', '.oho.oho.oho.oho', '.ohhohhhohhhohho'];
    down = [...top, ...down.slice(3)];
    up = [...top, ...up.slice(3)];
    side = ['....o..o..o.....', '...oho.oho.oho..', '..ohhhohhhohhho.', ...side.slice(3)];
  } else if (style === 'bun') {
    const top = ['......oooo......', '.....ohLLho.....', '...ooohhhhooo...'];
    down = [...top, ...down.slice(2)];
    up = [...top, ...up.slice(2)];
    side = ['.........oooo...', '........ohLLho..', '...ooooohhhhoo..', ...side.slice(2)];
  }
  if (style === 'long') {
    down = [...down.slice(0, 11), ...LONG_D_EXTRA];
    up = [...up.slice(0, 12), ...LONG_U_EXTRA];
    side = [...side.slice(0, 10), ...LONG_S_EXTRA];
  }
  return { down: fit(down), up: fit(up), side: fit(side) };
}

const HAT_D: Grid = fit([
  '.......ooo......',
  '......oxzyo.....',
  '.....oxxzyo.....',
  '....oxxxzxyo....',
  '...ottttttttto..',
  '.ooxxxxxxxxxxxo.',
  'oyyyyyyyyyyyyyyo',
  '.oooooooooooooo.',
]);
const HAT_S: Grid = fit([
  '.........ooo....',
  '........ozxyo...',
  '.......ozxxyo...',
  '......oxzxxxyo..',
  '....ottttttttto.',
  '..ooxxxxxxxxxxo.',
  'ooyyyyyyyyyyyyyo',
  '.ooooooooooooooo',
]);
const BEARD_D: Grid = fit(['..oBBB.mm.BBBo..', '..oBBBBBBBBBBo..', '...oBBBBBBBBo...', '....oBBBBBBo....', '......oBBo......']);
const BEARD_S: Grid = fit(['.omBBBBBo.......', '.oBBBBBBo.......', '..oBBBBo........', '...oBBo.........']);
const GLASSES_D: Grid = fit(['.ggggg....ggggg.', '.g...gggggg...g.', '.ggggg....ggggg.']);
const GLASSES_S: Grid = fit(['.gggg...........', '.g..gg..........', '.gggg...........']);

// ───────────── 色 ─────────────

function hex(c: string): RGB {
  let h = c.slice(1);
  if (h.length === 3)
    h = h
      .split('')
      .map((x) => x + x)
      .join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function adj([r, g, b]: RGB, amt: number): RGB {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
  return [f(r), f(g), f(b)];
}
/** 影は少し紫・青に寄せると、ドット絵らしい柔らかい色になる */
function shadeCool(c: RGB, amt: number): RGB {
  const d = adj(c, -amt);
  return [Math.round(d[0] * 0.92), Math.round(d[1] * 0.9), Math.min(255, Math.round(d[2] * 1.05 + 8))];
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

export function lookPalette(look: Look): Record<string, RGB> {
  const robe = hex(look.robe);
  const hair = hex(look.hair);
  const skin = hex(look.skin ?? '#fbe0cc');
  const trim = hex(look.trim ?? '#e8c050');
  const hat = hex(look.hat ?? '#3a2a6a');
  const beard = hex(look.beard ?? '#dddddd');
  const eye = hex(look.eye ?? look.trim ?? '#5a7ad8');
  return {
    s: skin,
    S: shadeCool(skin, 0.14),
    k: mix(skin, [255, 120, 140], 0.45),
    m: [196, 92, 104],
    e: [46, 28, 52],
    E: [255, 255, 255],
    i: mix(adj(eye, -0.35), [40, 30, 80], 0.25),
    j: adj(eye, 0.15),
    r: robe,
    R: shadeCool(robe, 0.25),
    q: adj(robe, 0.2),
    t: trim,
    w: [246, 242, 236],
    p: [48, 38, 64],
    b: [74, 46, 40],
    h: hair,
    H: shadeCool(hair, 0.22),
    L: adj(hair, 0.42),
    g: [120, 120, 150],
    B: beard,
    x: hat,
    y: shadeCool(hat, 0.25),
    z: adj(hat, 0.22),
  };
}

type Px = RGB | 'o' | null;

function paint(px: Px[][], grid: Grid, ox: number, oy: number, pal: Record<string, RGB>) {
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const yy = y + oy;
      const xx = x + ox;
      if (yy < 0 || yy >= px.length || xx < 0 || xx >= px[0].length) continue;
      px[yy][xx] = ch === 'o' ? 'o' : (pal[ch] ?? px[yy][xx]);
    }
  });
}

/** 輪郭は「となりの一番暗い色をさらに暗くした色」。真っ黒の線より柔らかく見える */
function resolveOutline(px: Px[][]): (RGB | null)[][] {
  const h = px.length;
  const w = px[0].length;
  const out = px.map((r) => r.map((p) => (p === 'o' ? null : p))) as (RGB | null)[][];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[y][x] !== 'o') continue;
      let best: RGB | null = null;
      let bestL = 999;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const p = px[y + dy]?.[x + dx];
        if (p && p !== 'o') {
          const l = p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;
          if (l < bestL) {
            bestL = l;
            best = p;
          }
        }
      }
      out[y][x] = best ? shadeCool(best, 0.6) : [36, 22, 44];
    }
  }
  return out;
}

function toCanvas(res: (RGB | null)[][]): HTMLCanvasElement {
  const h = res.length;
  const w = res[0].length;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = res[y][x];
      if (!p) continue;
      const i = (y * w + x) * 4;
      img.data[i] = p[0];
      img.data[i + 1] = p[1];
      img.data[i + 2] = p[2];
      img.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  return cv;
}

function flipCanvas(cv: HTMLCanvasElement) {
  const m = document.createElement('canvas');
  m.width = cv.width;
  m.height = cv.height;
  const mc = m.getContext('2d')!;
  mc.translate(cv.width, 0);
  mc.scale(-1, 1);
  mc.drawImage(cv, 0, 0);
  return m;
}

/** 1枚分（向き: 0下 1左 2右 3上 / コマ: 0立ち 1歩き 2歩き） */
function compose(look: Look, dir: number, frame: number): HTMLCanvasElement {
  const pal = lookPalette(look);
  const px: Px[][] = Array.from({ length: CHAR_H }, () => Array<Px>(CHAR_W).fill(null));
  const side = dir === 1 || dir === 2;
  const up = dir === 3;
  const by = frame === 0 ? 1 : 0; // 歩くと少し弾む
  const hair = hairSet(look.style);
  const bodyY = by + 13;
  if (!side) {
    const body = frame === 0 ? BODY_D : frame === 1 ? BODY_D_SWING : mirror(BODY_D_SWING);
    const feet = frame === 0 ? FEET_STAND : frame === 1 ? FEET_WALK : mirror(FEET_WALK);
    // 前向きの長い髪は体の後ろ
    if (!up && hair && look.style === 'long') paint(px, hair.down.slice(11), 0, by + 11, pal);
    paint(px, body, 0, bodyY, pal);
    paint(px, feet, 0, bodyY + 7, pal);
    if (up) {
      paint(px, fit(['....oRrrrrRo....', '...orrrrrrrro...']), 0, bodyY, pal);
      if (hair) paint(px, hair.up, 0, by, pal);
      else
        paint(
          px,
          fit(['...oooooooooo...', '..ossssssssssso.', '.osssssssssssso.', '.osssssssssssSo.', '.oSssssssssssSo.', '..oSSsssssssSSo.', '...ooSSSSSSSoo..']),
          0,
          by + 4,
          pal
        );
    } else {
      paint(px, HEAD_D, 0, by, pal);
      if (look.beard) paint(px, BEARD_D, 0, by + 11, pal);
      if (hair) paint(px, hair.down.slice(0, 11), 0, by, pal);
      if (look.glasses) paint(px, GLASSES_D, 0, by + 8, pal);
    }
    if (look.hat) paint(px, HAT_D, 0, by - 2, pal);
  } else {
    const body = frame === 2 ? BODY_S_SWING : BODY_S;
    const feet = frame === 0 ? FEET_S_STAND : frame === 1 ? FEET_S_WALK : mirror(FEET_S_WALK);
    paint(px, body, 0, bodyY, pal);
    paint(px, feet, 0, bodyY + 7, pal);
    paint(px, HEAD_S, 0, by, pal);
    if (look.beard) paint(px, BEARD_S, 0, by + 11, pal);
    if (hair) paint(px, hair.side, 0, by, pal);
    if (look.glasses) paint(px, GLASSES_S, 0, by + 8, pal);
    if (look.hat) paint(px, HAT_S, 0, by - 2, pal);
  }
  const cv = toCanvas(resolveOutline(px));
  return dir === 2 ? flipCanvas(cv) : cv;
}

export type Sprite = HTMLCanvasElement[][] & { portrait?: HTMLCanvasElement; custom?: boolean }; // [向き][コマ 0立ち 1歩き 2歩き]

export function buildPerson(look: Look): Sprite {
  const out: Sprite = [];
  for (let dir = 0; dir < 4; dir++) {
    const frames: HTMLCanvasElement[] = [];
    for (let f = 0; f < 3; f++) frames.push(compose(look, dir, f));
    out.push(frames);
  }
  out.portrait = buildPortrait(look);
  return out;
}

// ───────────── 会話用の顔（32x32） ─────────────

const P = 32;

/** 大きな瞳（5x6）。光は左上にそろえる */
const EYE: Grid = ['eeeee', 'eEEii', 'eEiii', 'iiiij', 'ijjji', '.jjj.'];

export function buildPortrait(look: Look): HTMLCanvasElement {
  const pal = lookPalette(look);
  const px: Px[][] = Array.from({ length: P }, () => Array<Px>(P).fill(null));
  const set = (x: number, y: number, c: RGB | 'o') => {
    if (x >= 0 && y >= 0 && x < P && y < P) px[y][x] = c;
  };
  const get = (x: number, y: number) => (x >= 0 && y >= 0 && x < P && y < P ? px[y][x] : null);
  const ell = (cx: number, cy: number, rx: number, ry: number, c: RGB, pred?: (x: number, y: number) => boolean) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1 && (!pred || pred(x, y))) set(x, y, c);
      }
  };
  const hair = pal.h;
  const hairD = pal.H;
  const hairL = pal.L;
  const style = look.style;

  // 後ろ髪
  if (style === 'long') {
    ell(16, 17, 13, 14, hairD);
    for (let y = 14; y < 32; y++) {
      set(3, y, hairD);
      set(28, y, hairD);
    }
  } else if (style !== 'bald') {
    ell(16, 13, 12.5, 11, hairD);
  }
  // 体（肩から下）
  for (let y = 25; y < 32; y++) {
    const half = 7 + Math.min(8, (y - 25) * 2);
    for (let x = 16 - half; x < 16 + half; x++) set(x, y, x < 16 - half + 2 || x >= 16 + half - 2 ? pal.R : pal.r);
  }
  // えり（白いV）とリボン
  for (let y = 25; y < 31; y++) {
    const d = y - 25;
    for (let x = 12 + d; x <= 19 - d; x++) set(x, y, pal.s);
    set(11 + d, y, pal.w);
    set(20 - d, y, pal.w);
  }
  for (const [x, y] of [
    [15, 28],
    [16, 28],
    [14, 27],
    [17, 27],
    [14, 29],
    [17, 29],
  ])
    set(x, y, pal.t);
  for (let x = 0; x < P; x++) if (get(x, 31) === pal.r) set(x, 31, pal.t);
  // 首
  for (let y = 22; y < 26; y++) for (let x = 13; x < 19; x++) set(x, y, y < 24 ? pal.S : pal.s);
  // 顔（あごに向かって細くなる）
  const faceW = [0, 0, 0, 0, 0, 0, 7, 8, 9, 9, 10, 10, 10, 10, 10, 10, 10, 10, 9, 9, 8, 7, 5, 3];
  for (let y = 6; y < 24; y++) for (let x = 16 - faceW[y]; x < 16 + faceW[y]; x++) set(x, y, pal.s);
  for (let y = 14; y < 22; y++) {
    set(16 - faceW[y], y, pal.S);
    set(15 + faceW[y], y, pal.S);
  }
  // 目
  const eyeY = 14;
  [9, 18].forEach((ex, n) => {
    EYE.forEach((row, dy) => {
      for (let dx = 0; dx < 5; dx++) {
        const ch = row[dx];
        if (ch !== '.') set(ex + dx, eyeY + dy, pal[ch]);
      }
    });
    // まつげのはね
    const fx = n === 0 ? ex - 1 : ex + 5;
    set(fx, eyeY - 1, pal.e);
    set(fx, eyeY, pal.e);
  });
  // まゆ
  for (let x = 9; x < 13; x++) set(x, 11, hairD);
  for (let x = 19; x < 23; x++) set(x, 11, hairD);
  // ほお・鼻・口
  [8, 9, 10, 21, 22, 23].forEach((x) => set(x, 20, pal.k));
  set(16, 19, pal.S);
  set(15, 22, pal.m);
  set(16, 22, pal.m);
  // ひげ
  if (look.beard) {
    ell(16, 25, 8, 6, pal.B, (_x, y) => y >= 21);
    for (let x = 12; x < 20; x++) set(x, 21, pal.B);
    set(15, 22, pal.m);
    set(16, 22, pal.m);
  }
  if (style !== 'bald') {
    // 頭のてっぺん
    ell(16, 11, 12, 9.5, hair, (_x, y) => y <= 11);
    // 前髪の毛束
    const fringe = [13, 12, 14, 13, 11, 13, 12, 14, 13, 12, 10, 12, 13, 14, 12, 13, 11, 13, 14, 12, 13, 12, 14, 13, 12];
    for (let i = 0; i < fringe.length; i++) {
      const x = 4 + i;
      for (let y = 6; y < fringe[i]; y++) set(x, y, hair);
      set(x, fringe[i] - 1, (i + 1) % 3 === 0 ? hairD : hair);
    }
    // 横髪
    const sideLen = style === 'long' ? 31 : 21;
    for (let y = 10; y < sideLen; y++) {
      const w = y > sideLen - 3 ? 1 : 2;
      for (let k = 0; k <= w; k++) {
        set(5 + k, y, k === w ? hairD : hair);
        set(26 - k, y, k === w ? hairD : hair);
      }
    }
    // 前髪の下の影
    for (let x = 6; x < 26; x++) {
      for (let y = 10; y < 16; y++) {
        if (get(x, y) === pal.s && get(x, y - 1) && get(x, y - 1) !== pal.s) {
          set(x, y, pal.S);
          break;
        }
      }
    }
    // ツヤ（天使の輪）
    for (let x = 8; x < 24; x++) {
      const y = 6 + Math.round(Math.abs(x - 15.5) / 4);
      if (get(x, y) === hair && x % 5 !== 0) set(x, y, hairL);
    }
    set(9, 5, hairL);
    set(10, 5, hairL);
    if (style === 'spiky') {
      for (const [sx, h] of [
        [6, 5],
        [11, 6],
        [16, 7],
        [21, 6],
        [26, 4],
      ] as [number, number][]) {
        for (let k = 0; k < h; k++) {
          const w = Math.max(0, 2 - Math.floor(k / 2));
          for (let d = -w; d <= w; d++) set(sx + d, 4 - k, k === h - 1 ? hairL : hair);
        }
      }
    } else if (style === 'bun') {
      ell(16, 2.5, 4.5, 3.2, hair);
      set(14, 1, hairL);
      set(15, 1, hairL);
    }
  } else {
    ell(16, 11, 10, 8, pal.s, (_x, y) => y <= 11);
    set(12, 5, adj(pal.s, 0.4));
    set(13, 5, adj(pal.s, 0.4));
    for (let y = 9; y < 16; y++) {
      set(6, y, hex(look.hair));
      set(25, y, hex(look.hair));
    }
  }
  if (look.glasses) {
    for (const ex of [8, 18]) {
      for (let x = ex; x < ex + 7; x++) {
        set(x, 13, pal.g);
        set(x, 20, pal.g);
      }
      for (let y = 13; y < 21; y++) {
        set(ex, y, pal.g);
        set(ex + 6, y, pal.g);
      }
    }
    set(15, 15, pal.g);
    set(16, 15, pal.g);
  }
  if (look.hat) {
    ell(16, 7.5, 15, 2.6, pal.y);
    ell(16, 7, 14, 2, pal.x);
    for (let y = 0; y < 7; y++) {
      const w = Math.max(1, Math.round((y + 1) * 0.9));
      const cx = 16 + Math.round((6 - y) * 0.5);
      for (let x = cx - w; x <= cx + w; x++) set(x, y, x < cx - w + 2 ? pal.z : x > cx + w - 2 ? pal.y : pal.x);
    }
    for (let x = 6; x < 27; x++) if (get(x, 5)) set(x, 5, pal.t);
  }
  // 輪郭: 透明と接するところ
  const outlined = px.map((r) => [...r]);
  for (let y = 0; y < P; y++)
    for (let x = 0; x < P; x++) {
      if (px[y][x]) continue;
      const near = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const p = get(x + dx, y + dy);
        return p && p !== 'o';
      });
      if (near) outlined[y][x] = 'o';
    }
  return toCanvas(resolveOutline(outlined));
}

/** 型紙（テスト用） */
export function templateRows(): Grid[] {
  const hairs = (['short', 'long', 'spiky', 'bun'] as const).flatMap((s) => {
    const h = hairSet(s)!;
    return [h.down, h.up, h.side];
  });
  return [
    HEAD_D,
    BODY_D,
    BODY_D_SWING,
    FEET_STAND,
    FEET_WALK,
    HEAD_S,
    BODY_S,
    BODY_S_SWING,
    FEET_S_STAND,
    FEET_S_WALK,
    HAT_D,
    HAT_S,
    BEARD_D,
    BEARD_S,
    GLASSES_D,
    GLASSES_S,
    ...hairs,
  ];
}
