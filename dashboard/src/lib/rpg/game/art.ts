/**
 * ドット絵の素材。画像ファイルは使わず、起動時に小さな canvas へ1ドットずつ描いて作る。
 * タイル・キャラクターは 16x16、モンスターは 32x32（ボスは 48x48）。
 */

export const TILE = 16;

type C2D = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 決まった種から同じ乱数列を出す（タイルの模様を毎回同じにする） */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const px = (c: C2D, x: number, y: number, w: number, h: number, color: string) => {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
};

function ellipse(c: C2D, cx: number, cy: number, rx: number, ry: number, color: string) {
  c.fillStyle = color;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) c.fillRect(x, y, 1, 1);
    }
  }
}

/** 不透明なドットのまわり（上下左右）に縁取りを付ける */
function outline(canvas: HTMLCanvasElement, color = '#1a1220') {
  const c = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const img = c.getImageData(0, 0, w, h);
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img.data[(y * w + x) * 4 + 3]);
  const marks: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a(x, y) > 0) continue;
      if (a(x - 1, y) > 200 || a(x + 1, y) > 200 || a(x, y - 1) > 200 || a(x, y + 1) > 200) marks.push([x, y]);
    }
  }
  c.fillStyle = color;
  for (const [x, y] of marks) c.fillRect(x, y, 1, 1);
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

// ───────────────────────── タイル ─────────────────────────

export interface TileInfo {
  solid: boolean;
  /** 草むら・迷宮の床など、敵が出る床 */
  wild?: boolean;
  /** アニメーションするタイル（2コマ） */
  anim?: boolean;
}

export const TILE_INFO: Record<string, TileInfo> = {
  '.': { solid: false, wild: true },
  ',': { solid: false, wild: true },
  ';': { solid: false, wild: true },
  '=': { solid: false },
  ':': { solid: false, wild: true },
  _: { solid: false },
  s: { solid: false, wild: true },
  y: { solid: false, wild: true },
  c: { solid: false },
  m: { solid: false, anim: true },
  '*': { solid: false, anim: true },
  '#': { solid: true },
  k: { solid: true },
  Y: { solid: true },
  W: { solid: true },
  w: { solid: true },
  R: { solid: true },
  D: { solid: false },
  G: { solid: true },
  T: { solid: true },
  '~': { solid: true, anim: true },
  F: { solid: true, anim: true },
  B: { solid: true },
  b: { solid: true },
  t: { solid: true },
  C: { solid: true },
  x: { solid: true },
  S: { solid: false },
  L: { solid: true, anim: true },
  p: { solid: true },
  h: { solid: true },
  '^': { solid: true },
  '@': { solid: true },
  P: { solid: true },
  N: { solid: true },
  // お城
  V: { solid: true },
  K: { solid: true },
  A: { solid: true },
  Z: { solid: true },
  Q: { solid: true },
  U: { solid: true },
  E: { solid: false },
  ' ': { solid: true },
};

function grassBase(c: C2D, r: () => number, base = '#4f9a45', dark = '#3f8239', light = '#68b356') {
  px(c, 0, 0, 16, 16, base);
  for (let i = 0; i < 14; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, r() < 0.5 ? dark : light);
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(r() * 14) + 1;
    const y = Math.floor(r() * 13) + 2;
    px(c, x, y, 1, 2, dark);
    px(c, x + 1, y - 1, 1, 2, dark);
  }
}

function stoneFloor(c: C2D, r: () => number, base: string, line: string, hi: string) {
  px(c, 0, 0, 16, 16, base);
  px(c, 0, 0, 16, 1, line);
  px(c, 0, 8, 16, 1, line);
  const off = r() < 0.5 ? 0 : 4;
  px(c, (4 + off) % 16, 0, 1, 8, line);
  px(c, (12 + off) % 16, 0, 1, 8, line);
  px(c, (0 + off) % 16, 8, 1, 8, line);
  px(c, (8 + off) % 16, 8, 1, 8, line);
  for (let i = 0; i < 5; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, hi);
}

function bricks(c: C2D, base: string, line: string, hi: string) {
  px(c, 0, 0, 16, 16, base);
  for (let row = 0; row < 4; row++) {
    const y = row * 4;
    px(c, 0, y + 3, 16, 1, line);
    px(c, 0, y, 16, 1, hi);
    const o = row % 2 === 0 ? 0 : 4;
    px(c, o + 3, y, 1, 3, line);
    px(c, o + 11, y, 1, 3, line);
  }
}

/** お城の白い石壁 */
function castleStone(c: C2D, r: () => number) {
  px(c, 0, 0, 16, 16, '#e4dccb');
  for (let row = 0; row < 4; row++) {
    const y = row * 4;
    px(c, 0, y, 16, 1, '#f2ecdf');
    px(c, 0, y + 3, 16, 1, '#bdb3a0');
    const o = row % 2 === 0 ? 0 : 4;
    px(c, o + 7, y, 1, 3, '#c8bfac');
    px(c, (o + 15) % 16, y, 1, 3, '#c8bfac');
  }
  for (let i = 0; i < 3; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, '#d2c8b4');
}

function drawTile(ch: string, c: C2D, seed: number, frame: number) {
  const r = rng(seed * 7919 + ch.charCodeAt(0) * 131);
  switch (ch) {
    case '.':
      grassBase(c, r);
      break;
    case ',': {
      grassBase(c, r);
      const colors = ['#ffd1e8', '#fff27a', '#ffffff', '#b8d8ff'];
      for (let i = 0; i < 4; i++) {
        const x = Math.floor(r() * 13) + 1;
        const y = Math.floor(r() * 13) + 1;
        const col = colors[Math.floor(r() * colors.length)];
        px(c, x, y, 1, 1, col);
        px(c, x + 1, y + 1, 1, 1, col);
        px(c, x + 1, y, 1, 1, '#f39c12');
      }
      break;
    }
    case ';': {
      grassBase(c, r, '#3f7f3a', '#2f6a2d', '#4f9a45');
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(r() * 14) + 1;
        const y = Math.floor(r() * 10) + 4;
        px(c, x, y, 1, 3, '#2a5a27');
        px(c, x - 1, y - 1, 1, 2, '#5fae4e');
        px(c, x + 1, y - 2, 1, 3, '#2a5a27');
      }
      break;
    }
    case '=': {
      px(c, 0, 0, 16, 16, '#b9a27a');
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(r() * 12) + 1;
        const y = Math.floor(r() * 12) + 1;
        ellipse(c, x + 2, y + 2, 2.6, 2, '#d4c19b');
        px(c, x + 1, y + 3, 3, 1, '#9c8762');
      }
      break;
    }
    case ':': {
      px(c, 0, 0, 16, 16, '#8b6b45');
      for (let i = 0; i < 12; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, r() < 0.5 ? '#755838' : '#a07e55');
      break;
    }
    case '_': {
      px(c, 0, 0, 16, 16, '#b07a45');
      for (let y = 0; y < 16; y += 4) {
        px(c, 0, y, 16, 1, '#8a5a30');
        const o = (y / 4) % 2 === 0 ? 5 : 11;
        px(c, o, y, 1, 4, '#8a5a30');
      }
      px(c, Math.floor(r() * 14), 2 + Math.floor(r() * 12), 2, 1, '#c48e58');
      break;
    }
    case 's':
      stoneFloor(c, r, '#4d4860', '#3a3549', '#5d5872');
      break;
    case 'y': {
      const odd = seed % 2 === 1;
      px(c, 0, 0, 16, 16, odd ? '#3c3358' : '#4a4070');
      px(c, 0, 0, 16, 1, '#2c2542');
      px(c, 0, 0, 1, 16, '#2c2542');
      px(c, 7, 7, 2, 2, '#8f7bd0');
      break;
    }
    case 'c': {
      px(c, 0, 0, 16, 16, '#9b2335');
      for (let i = 0; i < 16; i += 4) px(c, i, i, 2, 2, '#b8394c');
      px(c, 6, 6, 4, 4, '#c9a227');
      px(c, 7, 7, 2, 2, '#9b2335');
      break;
    }
    case 'm': {
      stoneFloor(c, r, '#4d4860', '#3a3549', '#5d5872');
      const glow = frame === 0 ? '#5ee7ff' : '#b28cff';
      px(c, 4, 2, 8, 1, glow);
      px(c, 4, 13, 8, 1, glow);
      px(c, 2, 4, 1, 8, glow);
      px(c, 13, 4, 1, 8, glow);
      px(c, 3, 3, 1, 1, glow);
      px(c, 12, 3, 1, 1, glow);
      px(c, 3, 12, 1, 1, glow);
      px(c, 12, 12, 1, 1, glow);
      px(c, 7, 5, 2, 6, glow);
      px(c, 5, 7, 6, 2, glow);
      break;
    }
    case '*': {
      px(c, 0, 0, 16, 16, '#2d4a3a');
      for (let i = 0; i < 10; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, '#243d30');
      const g = frame === 0 ? '#fff7b0' : '#9ff3ff';
      px(c, 7, 4, 2, 8, g);
      px(c, 4, 7, 8, 2, g);
      px(c, 6, 6, 4, 4, '#ffffff');
      break;
    }
    case '#':
      bricks(c, '#6f6882', '#4f495f', '#857e98');
      break;
    case 'k':
      bricks(c, '#34304a', '#211e30', '#433e5c');
      break;
    case 'Y':
      bricks(c, '#3b3155', '#251e38', '#4d4270');
      px(c, 0, 14, 16, 2, '#c9a227');
      break;
    case 'L': {
      bricks(c, '#34304a', '#211e30', '#433e5c');
      px(c, 7, 9, 2, 5, '#7a5230');
      const f1 = frame === 0;
      ellipse(c, 8, 7, 2.5, 3.5, f1 ? '#ff8c1a' : '#ffb21a');
      ellipse(c, 8, 7.5, 1.3, 2, '#fff1a8');
      break;
    }
    case 'W':
      bricks(c, '#e6d8b8', '#bfae8c', '#f5ead2');
      break;
    case 'w': {
      bricks(c, '#e6d8b8', '#bfae8c', '#f5ead2');
      px(c, 3, 2, 10, 12, '#5a4a32');
      px(c, 4, 3, 8, 10, '#6fb6e8');
      px(c, 4, 3, 8, 2, '#a8d8f8');
      px(c, 7, 3, 2, 10, '#5a4a32');
      px(c, 4, 8, 8, 1, '#5a4a32');
      px(c, 2, 13, 12, 2, '#8a7a5a');
      break;
    }
    case 'R': {
      px(c, 0, 0, 16, 16, '#3d4f8a');
      for (let y = 0; y < 16; y += 4) {
        px(c, 0, y + 3, 16, 1, '#2a3766');
        const o = (y / 4) % 2 === 0 ? 0 : 4;
        for (let x = o; x < 16; x += 8) px(c, x, y, 1, 3, '#2a3766');
        px(c, 0, y, 16, 1, '#5063a6');
      }
      break;
    }
    case 'D': {
      bricks(c, '#e6d8b8', '#bfae8c', '#f5ead2');
      px(c, 2, 1, 12, 15, '#4a2e18');
      px(c, 3, 2, 10, 14, '#7a4a26');
      px(c, 4, 1, 8, 1, '#4a2e18');
      px(c, 8, 2, 1, 14, '#4a2e18');
      px(c, 6, 9, 1, 2, '#e8c050');
      px(c, 10, 9, 1, 2, '#e8c050');
      break;
    }
    case 'G': {
      grassBase(c, r);
      px(c, 3, 2, 10, 14, '#d8d0c0');
      px(c, 3, 2, 2, 14, '#f0ead8');
      px(c, 11, 2, 2, 14, '#a8a090');
      px(c, 2, 0, 12, 3, '#c9a227');
      px(c, 2, 0, 12, 1, '#f0d060');
      px(c, 2, 14, 12, 2, '#a8a090');
      break;
    }
    case 'T': {
      grassBase(c, r);
      ellipse(c, 8, 14.5, 6, 1.6, 'rgba(0,0,0,0.25)');
      px(c, 7, 10, 3, 5, '#6b4423');
      px(c, 7, 10, 1, 5, '#87592f');
      ellipse(c, 8, 6.5, 7, 6, '#24602e');
      ellipse(c, 7, 5.5, 5.5, 4.5, '#2f7a3a');
      ellipse(c, 6, 4, 2.5, 2, '#46994f');
      break;
    }
    case '~': {
      px(c, 0, 0, 16, 16, '#2f6fb8');
      const o = frame === 0 ? 0 : 4;
      for (let y = 2; y < 16; y += 5) {
        px(c, (o + y * 3) % 12, y, 4, 1, '#7fb8f0');
        px(c, (o + y * 3 + 8) % 14, y + 2, 2, 1, '#5a98dc');
      }
      break;
    }
    case 'F': {
      stoneFloor(c, r, '#b9a27a', '#9c8762', '#d4c19b');
      ellipse(c, 8, 8, 7.5, 7, '#cfc6b4');
      ellipse(c, 8, 8, 6, 5.5, '#2f6fb8');
      const o = frame === 0;
      px(c, 7, 3, 2, 6, o ? '#bfe4ff' : '#ffffff');
      px(c, o ? 5 : 6, 5, 1, 2, '#bfe4ff');
      px(c, o ? 10 : 9, 5, 1, 2, '#bfe4ff');
      px(c, 4, 9, 8, 1, '#7fb8f0');
      break;
    }
    case 'B': {
      px(c, 0, 0, 16, 16, '#5a3a20');
      px(c, 1, 1, 14, 6, '#2a1a10');
      px(c, 1, 9, 14, 6, '#2a1a10');
      const bc = ['#c0392b', '#2980b9', '#27ae60', '#8e44ad', '#d4a017', '#e67e22'];
      for (const sy of [1, 9]) {
        let x = 1;
        while (x < 15) {
          const w = 1 + Math.floor(r() * 2);
          const h = 4 + Math.floor(r() * 3);
          px(c, x, sy + 6 - h, w, h, bc[Math.floor(r() * bc.length)]);
          x += w + (r() < 0.2 ? 1 : 0);
        }
      }
      px(c, 0, 7, 16, 2, '#7a5230');
      px(c, 0, 15, 16, 1, '#7a5230');
      break;
    }
    case 'b': {
      px(c, 0, 0, 16, 16, '#b07a45');
      px(c, 1, 0, 14, 16, '#6b4423');
      px(c, 2, 1, 12, 4, '#f4f4f4');
      px(c, 2, 5, 12, 10, '#3d5aa8');
      px(c, 2, 5, 12, 1, '#5a78c8');
      px(c, 2, 10, 12, 1, '#2d4484');
      break;
    }
    case 't': {
      px(c, 0, 0, 16, 16, '#b07a45');
      px(c, 1, 3, 14, 9, '#7a4a26');
      px(c, 1, 3, 14, 2, '#9a6236');
      px(c, 2, 12, 2, 3, '#5a3418');
      px(c, 12, 12, 2, 3, '#5a3418');
      px(c, 5, 5, 4, 3, '#f4ecd8');
      px(c, 10, 5, 2, 2, '#5ee7ff');
      break;
    }
    case 'C': {
      px(c, 0, 0, 16, 16, '#b07a45');
      px(c, 0, 4, 16, 12, '#6b4423');
      px(c, 0, 4, 16, 3, '#9a6236');
      px(c, 0, 7, 16, 1, '#4a2e18');
      for (let x = 2; x < 16; x += 5) px(c, x, 9, 2, 5, '#5a3418');
      break;
    }
    case 'x': {
      grassBase(c, r);
      px(c, 0, 6, 16, 2, '#a0703c');
      px(c, 0, 11, 16, 2, '#a0703c');
      px(c, 2, 3, 3, 12, '#b88450');
      px(c, 11, 3, 3, 12, '#b88450');
      px(c, 2, 3, 3, 1, '#d4a06a');
      px(c, 11, 3, 3, 1, '#d4a06a');
      break;
    }
    case 'S': {
      px(c, 0, 0, 16, 16, '#2a2535');
      for (let i = 0; i < 4; i++) {
        px(c, 1 + i, 2 + i * 3, 14 - i * 2, 2, i % 2 ? '#5d5872' : '#6f6882');
        px(c, 1 + i, 4 + i * 3, 14 - i * 2, 1, '#1a1622');
      }
      break;
    }
    case 'p': {
      px(c, 0, 0, 16, 16, '#9b2335');
      px(c, 4, 0, 8, 16, '#e8e4ee');
      px(c, 4, 0, 2, 16, '#ffffff');
      px(c, 10, 0, 2, 16, '#b8b0c8');
      px(c, 3, 0, 10, 2, '#c9a227');
      px(c, 3, 14, 10, 2, '#c9a227');
      break;
    }
    case 'h': {
      grassBase(c, r);
      ellipse(c, 8, 9, 7.5, 6.5, '#2c6b34');
      ellipse(c, 7, 8, 5.5, 4.5, '#3c8a44');
      for (let i = 0; i < 4; i++) px(c, 3 + Math.floor(r() * 10), 5 + Math.floor(r() * 7), 1, 1, r() < 0.5 ? '#ff9ccf' : '#fff27a');
      break;
    }
    case '^': {
      grassBase(c, r);
      ellipse(c, 8, 10, 7, 5.5, '#77788a');
      ellipse(c, 7, 8.5, 5, 3.5, '#9a9bb0');
      px(c, 5, 7, 2, 1, '#c4c5d6');
      break;
    }
    case '@': {
      stoneFloor(c, r, '#b9a27a', '#9c8762', '#d4c19b');
      px(c, 3, 11, 10, 5, '#8a8496');
      px(c, 4, 10, 8, 1, '#a49eb0');
      ellipse(c, 8, 4, 3, 3, '#cfcadb');
      px(c, 5, 6, 6, 5, '#cfcadb');
      px(c, 4, 7, 1, 3, '#b8b2c6');
      px(c, 11, 7, 1, 3, '#b8b2c6');
      px(c, 6, 0, 4, 2, '#a49eb0');
      break;
    }
    case 'P': {
      px(c, 0, 0, 16, 16, '#b07a45');
      px(c, 4, 10, 8, 6, '#b05a3a');
      px(c, 4, 10, 8, 1, '#d07a5a');
      ellipse(c, 8, 6, 5.5, 5, '#2f7a3a');
      ellipse(c, 7, 5, 3, 2.5, '#46994f');
      break;
    }
    case 'N': {
      grassBase(c, r);
      px(c, 3, 8, 2, 8, '#6b4423');
      px(c, 11, 8, 2, 8, '#6b4423');
      px(c, 1, 1, 14, 10, '#7a4a26');
      px(c, 2, 2, 12, 8, '#f4ecd8');
      px(c, 3, 3, 5, 1, '#555');
      px(c, 3, 5, 8, 1, '#555');
      px(c, 3, 7, 6, 1, '#555');
      px(c, 11, 3, 2, 2, '#c0392b');
      break;
    }
    case 'V':
      px(c, 0, 0, 16, 16, '#9ccbf2');
      break;
    case 'K':
    case 'Q':
      castleStone(c, r);
      break;
    case 'A': {
      castleStone(c, r);
      // アーチ窓（ステンドグラス）
      px(c, 4, 3, 8, 12, '#8a7e6a');
      px(c, 5, 2, 6, 1, '#8a7e6a');
      px(c, 5, 4, 6, 10, '#2c3f86');
      px(c, 6, 3, 4, 1, '#2c3f86');
      px(c, 5, 4, 6, 3, '#4f74c8');
      px(c, 6, 4, 2, 6, '#7fa8ee');
      px(c, 7, 3, 2, 11, '#c9a227');
      px(c, 5, 9, 6, 1, '#c9a227');
      px(c, 9, 10, 1, 3, '#e05a7a');
      px(c, 6, 11, 1, 2, '#5fd38a');
      px(c, 3, 14, 10, 2, '#cfc6b4');
      px(c, 3, 14, 10, 1, '#f4eee2');
      break;
    }
    case 'Z': {
      // 城壁の凸凹（すき間は透明。後ろのタイルが見える）
      for (let x = 0; x < 16; x += 8) {
        px(c, x, 0, 5, 6, '#e4dccb');
        px(c, x, 0, 5, 1, '#f4eee2');
        px(c, x + 4, 1, 1, 5, '#bdb3a0');
      }
      px(c, 0, 6, 16, 10, '#d8cfbc');
      px(c, 0, 6, 16, 1, '#f4eee2');
      px(c, 0, 12, 16, 2, '#c9a227');
      px(c, 0, 12, 16, 1, '#f0d060');
      px(c, 0, 14, 16, 2, '#a89e8a');
      break;
    }
    case 'U': {
      castleStone(c, r);
      // 大扉のアーチ（上半分）
      ellipse(c, 8, 16, 8, 13, '#a89e8a');
      ellipse(c, 8, 16, 6.5, 11.5, '#cfc6b4');
      ellipse(c, 8, 16, 5.5, 10.5, '#4a2a14');
      ellipse(c, 8, 16, 4.5, 9.5, '#6e3e1c');
      px(c, 7, 5, 2, 11, '#4a2a14');
      px(c, 7, 2, 2, 2, '#f0d060');
      px(c, 4, 12, 1, 1, '#f0d060');
      px(c, 11, 12, 1, 1, '#f0d060');
      break;
    }
    case 'E': {
      // 大扉（下半分・通れる）
      castleStone(c, r);
      px(c, 0, 0, 16, 16, '#a89e8a');
      px(c, 1, 0, 14, 16, '#cfc6b4');
      px(c, 2, 0, 12, 16, '#4a2a14');
      px(c, 3, 0, 10, 16, '#6e3e1c');
      for (let y = 2; y < 16; y += 4) px(c, 3, y, 10, 1, '#5a3218');
      px(c, 7, 0, 2, 16, '#4a2a14');
      px(c, 5, 7, 1, 2, '#f0d060');
      px(c, 10, 7, 1, 2, '#f0d060');
      px(c, 0, 15, 16, 1, '#8a7e6a');
      break;
    }
    case ' ':
    default:
      px(c, 0, 0, 16, 16, '#0b0a10');
  }
}

export type TileAtlas = Map<string, HTMLCanvasElement[][]>;

let cachedTiles: TileAtlas | null = null;

/** タイルの画像（文字 → [コマ][模様の違い]） */
export function buildTiles(): TileAtlas {
  if (typeof document !== 'undefined' && cachedTiles) return cachedTiles;
  const atlas: TileAtlas = new Map();
  for (const ch of Object.keys(TILE_INFO)) {
    const frames: HTMLCanvasElement[][] = [];
    const nFrames = TILE_INFO[ch].anim ? 2 : 1;
    for (let f = 0; f < nFrames; f++) {
      const variants: HTMLCanvasElement[] = [];
      for (let v = 0; v < 4; v++) {
        const cv = makeCanvas(TILE, TILE);
        drawTile(ch, cv.getContext('2d')!, v + 1, f);
        variants.push(cv);
      }
      frames.push(variants);
    }
    atlas.set(ch, frames);
  }
  if (typeof document !== 'undefined') cachedTiles = atlas;
  return atlas;
}

// ───────────────────────── キャラクター ─────────────────────────

export interface Look {
  hair: string;
  style: 'short' | 'long' | 'spiky' | 'bun' | 'bald';
  robe: string;
  trim?: string;
  skin?: string;
  hat?: string;
  beard?: string;
  glasses?: boolean;
  eye?: string;
}

export { buildPerson, type Sprite } from './chars';

let cachedObjects: Record<string, HTMLCanvasElement> | null = null;

/** 宝箱（0: 閉 / 1: 開）・きらめき */
export function buildObjects(): Record<string, HTMLCanvasElement> {
  if (typeof document !== 'undefined' && cachedObjects) return cachedObjects;
  const chest = (open: boolean) => {
    const cv = makeCanvas(16, 16);
    const c = cv.getContext('2d')!;
    px(c, 2, 6, 12, 8, '#8a5a30');
    px(c, 2, 6, 12, 1, '#a8743e');
    px(c, 2, 10, 12, 1, '#c9a227');
    px(c, 7, 9, 2, 3, '#f0d060');
    if (open) {
      px(c, 2, 3, 12, 3, '#5a3418');
      px(c, 3, 6, 10, 2, '#2a1a10');
      px(c, 6, 5, 4, 1, '#fff27a');
    } else {
      px(c, 2, 3, 12, 4, '#a8743e');
      px(c, 2, 3, 12, 1, '#c48e58');
      px(c, 2, 6, 12, 1, '#c9a227');
    }
    outline(cv);
    return cv;
  };
  const spark = makeCanvas(16, 16);
  {
    const c = spark.getContext('2d')!;
    px(c, 7, 2, 2, 12, '#fff7b0');
    px(c, 2, 7, 12, 2, '#fff7b0');
    px(c, 6, 6, 4, 4, '#ffffff');
  }
  const out = { chest: chest(false), chest_open: chest(true), spark };
  if (typeof document !== 'undefined') cachedObjects = out;
  return out;
}

// ───────────────────────── モンスター ─────────────────────────

type MonsterDraw = (c: C2D, s: number) => void;

const MONSTERS: Record<string, { size: number; draw: MonsterDraw }> = {
  slime: {
    size: 32,
    draw: (c) => {
      ellipse(c, 16, 21, 11, 9, '#4cc3e8');
      ellipse(c, 16, 23, 10, 6, '#2c9ac0');
      ellipse(c, 16, 19, 9, 7, '#6fd8f5');
      ellipse(c, 11, 15, 3, 2, '#e6fbff');
      px(c, 11, 19, 3, 4, '#1a2a40');
      px(c, 18, 19, 3, 4, '#1a2a40');
      px(c, 12, 19, 1, 1, '#ffffff');
      px(c, 19, 19, 1, 1, '#ffffff');
      px(c, 14, 25, 4, 1, '#1a2a40');
    },
  },
  bat: {
    size: 32,
    draw: (c) => {
      for (let i = 0; i < 9; i++) {
        px(c, 2 + i, 10 + Math.floor(i / 2), 1, 10 - i, '#5a3a7a');
        px(c, 29 - i, 10 + Math.floor(i / 2), 1, 10 - i, '#5a3a7a');
      }
      ellipse(c, 16, 17, 6, 6, '#6b4a90');
      px(c, 11, 9, 2, 4, '#6b4a90');
      px(c, 19, 9, 2, 4, '#6b4a90');
      px(c, 13, 16, 2, 2, '#ffde4a');
      px(c, 17, 16, 2, 2, '#ffde4a');
      px(c, 14, 20, 1, 2, '#ffffff');
      px(c, 17, 20, 1, 2, '#ffffff');
    },
  },
  pixie: {
    size: 32,
    draw: (c) => {
      ellipse(c, 9, 13, 6, 8, 'rgba(180,240,255,0.85)');
      ellipse(c, 23, 13, 6, 8, 'rgba(180,240,255,0.85)');
      ellipse(c, 16, 12, 4, 4, '#f6d2b0');
      px(c, 12, 7, 8, 3, '#7be07b');
      px(c, 14, 12, 1, 2, '#2a1e30');
      px(c, 17, 12, 1, 2, '#2a1e30');
      px(c, 13, 16, 6, 8, '#7be07b');
      px(c, 12, 22, 8, 2, '#4cb84c');
      px(c, 14, 24, 1, 4, '#f6d2b0');
      px(c, 17, 24, 1, 4, '#f6d2b0');
      px(c, 21, 15, 1, 6, '#c9a227');
      px(c, 20, 14, 3, 1, '#fff27a');
    },
  },
  golem: {
    size: 48,
    draw: (c) => {
      px(c, 10, 14, 28, 22, '#8a8496');
      px(c, 10, 14, 28, 3, '#a49eb0');
      px(c, 14, 4, 20, 12, '#9a94a8');
      px(c, 14, 4, 20, 2, '#b8b2c6');
      px(c, 2, 16, 9, 18, '#7a7488');
      px(c, 37, 16, 9, 18, '#7a7488');
      px(c, 1, 32, 11, 6, '#6a6478');
      px(c, 36, 32, 11, 6, '#6a6478');
      px(c, 13, 36, 9, 10, '#6a6478');
      px(c, 26, 36, 9, 10, '#6a6478');
      px(c, 18, 9, 4, 3, '#5ee7ff');
      px(c, 26, 9, 4, 3, '#5ee7ff');
      ellipse(c, 24, 25, 4, 4, '#5ee7ff');
      ellipse(c, 24, 25, 2, 2, '#e6fbff');
      px(c, 12, 20, 6, 1, '#6a6478');
      px(c, 30, 28, 6, 1, '#6a6478');
    },
  },
  wisp: {
    size: 32,
    draw: (c) => {
      ellipse(c, 16, 18, 9, 9, '#3f6fd8');
      ellipse(c, 16, 12, 6, 9, '#5a8ff0');
      px(c, 15, 2, 2, 6, '#5a8ff0');
      ellipse(c, 16, 18, 6, 6, '#9fc8ff');
      ellipse(c, 16, 19, 3, 3, '#ffffff');
      px(c, 13, 16, 2, 2, '#1a2a60');
      px(c, 18, 16, 2, 2, '#1a2a60');
    },
  },
  mushroom: {
    size: 32,
    draw: (c) => {
      ellipse(c, 16, 12, 13, 8, '#c0392b');
      ellipse(c, 16, 10, 11, 6, '#e05040');
      ellipse(c, 10, 9, 2.5, 2, '#ffffff');
      ellipse(c, 20, 7, 2, 1.6, '#ffffff');
      ellipse(c, 22, 13, 2, 1.6, '#ffffff');
      px(c, 10, 17, 12, 11, '#f4e4c8');
      px(c, 10, 17, 12, 2, '#d8c4a0');
      px(c, 12, 21, 2, 3, '#2a1e30');
      px(c, 18, 21, 2, 3, '#2a1e30');
      px(c, 14, 25, 4, 1, '#2a1e30');
      px(c, 8, 28, 6, 2, '#a87a50');
      px(c, 18, 28, 6, 2, '#a87a50');
    },
  },
  wolf: {
    size: 32,
    draw: (c) => {
      ellipse(c, 17, 19, 11, 6, '#6a7080');
      px(c, 7, 22, 3, 8, '#5a6070');
      px(c, 12, 23, 3, 7, '#5a6070');
      px(c, 21, 23, 3, 7, '#5a6070');
      px(c, 25, 22, 3, 8, '#5a6070');
      ellipse(c, 8, 13, 6, 5, '#7a8090');
      px(c, 2, 13, 6, 4, '#7a8090');
      px(c, 5, 6, 3, 5, '#7a8090');
      px(c, 10, 6, 3, 5, '#7a8090');
      px(c, 6, 12, 2, 2, '#ffde4a');
      px(c, 1, 14, 2, 2, '#1a1220');
      px(c, 2, 17, 5, 1, '#ffffff');
      for (let i = 0; i < 5; i++) px(c, 27 + i, 14 - i, 2, 2, '#8a90a0');
      px(c, 12, 15, 14, 2, '#8a90a0');
    },
  },
  shadow: {
    size: 32,
    draw: (c) => {
      ellipse(c, 16, 9, 5, 5, '#2a2140');
      px(c, 13, 8, 2, 2, '#ff4a6a');
      px(c, 17, 8, 2, 2, '#ff4a6a');
      px(c, 9, 14, 14, 14, '#2a2140');
      px(c, 7, 26, 18, 4, '#1e1830');
      px(c, 9, 14, 14, 2, '#4a3a70');
      px(c, 24, 6, 2, 22, '#c8c8d8');
      px(c, 22, 18, 6, 2, '#c9a227');
      px(c, 5, 15, 4, 10, '#3a2a58');
    },
  },
  gargoyle: {
    size: 32,
    draw: (c) => {
      for (let i = 0; i < 8; i++) {
        px(c, 1 + i, 6 + i, 1, 12 - i, '#6a6478');
        px(c, 30 - i, 6 + i, 1, 12 - i, '#6a6478');
      }
      ellipse(c, 16, 20, 8, 8, '#8a8496');
      ellipse(c, 16, 10, 6, 5, '#9a94a8');
      px(c, 10, 3, 2, 5, '#7a7488');
      px(c, 20, 3, 2, 5, '#7a7488');
      px(c, 13, 9, 2, 2, '#ff8c1a');
      px(c, 17, 9, 2, 2, '#ff8c1a');
      px(c, 14, 13, 4, 1, '#1a1220');
      px(c, 10, 27, 4, 4, '#6a6478');
      px(c, 18, 27, 4, 4, '#6a6478');
    },
  },
  grimoire: {
    size: 32,
    draw: (c) => {
      px(c, 5, 8, 22, 18, '#6b2a8a');
      px(c, 5, 8, 22, 2, '#8a3ab0');
      px(c, 15, 8, 2, 18, '#3a1450');
      px(c, 7, 10, 7, 14, '#f4ecd8');
      px(c, 18, 10, 7, 14, '#f4ecd8');
      for (let y = 12; y < 22; y += 2) {
        px(c, 8, y, 5, 1, '#7a6a90');
        px(c, 19, y, 5, 1, '#7a6a90');
      }
      ellipse(c, 16, 16, 3, 3, '#ff4a6a');
      px(c, 15, 15, 2, 2, '#ffe0e8');
      px(c, 3, 26, 3, 3, '#b28cff');
      px(c, 26, 4, 3, 3, '#b28cff');
    },
  },
  guardian: {
    size: 48,
    draw: (c) => {
      ellipse(c, 26, 30, 18, 11, '#3f7a4a');
      ellipse(c, 26, 27, 16, 8, '#5aa060');
      px(c, 12, 36, 6, 10, '#2f5a38');
      px(c, 22, 37, 6, 9, '#2f5a38');
      px(c, 32, 37, 6, 9, '#2f5a38');
      px(c, 40, 36, 6, 10, '#2f5a38');
      ellipse(c, 11, 20, 9, 8, '#5aa060');
      px(c, 2, 20, 8, 6, '#5aa060');
      // 角（枝）
      px(c, 6, 4, 2, 10, '#8a6a44');
      px(c, 3, 6, 3, 2, '#8a6a44');
      px(c, 14, 4, 2, 10, '#8a6a44');
      px(c, 16, 5, 3, 2, '#8a6a44');
      ellipse(c, 4, 5, 2, 2, '#7be07b');
      ellipse(c, 18, 4, 2, 2, '#7be07b');
      px(c, 8, 18, 3, 3, '#fff27a');
      px(c, 2, 23, 6, 1, '#1a1220');
      // 背中の花
      ellipse(c, 24, 20, 3, 3, '#ff9ccf');
      ellipse(c, 32, 21, 3, 3, '#fff27a');
      ellipse(c, 38, 24, 2.5, 2.5, '#9fc8ff');
      px(c, 43, 26, 4, 3, '#5aa060');
    },
  },
  nox: {
    size: 48,
    draw: (c) => {
      ellipse(c, 24, 26, 20, 20, 'rgba(120,60,200,0.35)');
      // マント
      for (let y = 18; y < 46; y++) {
        const w = 6 + Math.floor((y - 18) * 0.6);
        px(c, 24 - w, y, w * 2, 1, y % 3 === 0 ? '#2a1450' : '#33195e');
      }
      px(c, 20, 18, 8, 16, '#4a2a80');
      // 顔（仮面）
      ellipse(c, 24, 14, 5, 6, '#e8e4ee');
      px(c, 21, 13, 2, 2, '#8a2be2');
      px(c, 26, 13, 2, 2, '#8a2be2');
      px(c, 23, 17, 2, 1, '#9a94a8');
      // 帽子
      px(c, 13, 8, 22, 3, '#1e0e3a');
      px(c, 17, 2, 14, 7, '#1e0e3a');
      px(c, 21, -1 + 1, 6, 3, '#1e0e3a');
      px(c, 17, 7, 14, 1, '#c9a227');
      // 杖
      px(c, 40, 10, 2, 34, '#5a3418');
      ellipse(c, 41, 8, 4, 4, '#b28cff');
      ellipse(c, 41, 8, 2, 2, '#ffffff');
      // 手
      px(c, 37, 24, 4, 3, '#e8e4ee');
      px(c, 7, 26, 4, 3, '#e8e4ee');
      ellipse(c, 6, 22, 3, 3, '#5ee7ff');
    },
  },
  dummy: {
    size: 32,
    draw: (c) => {
      px(c, 15, 18, 2, 12, '#8a6a44');
      px(c, 8, 28, 16, 2, '#6b4423');
      ellipse(c, 16, 15, 8, 7, '#d8c49a');
      ellipse(c, 16, 15, 5, 4, '#c0392b');
      ellipse(c, 16, 15, 2, 2, '#f4f4f4');
      ellipse(c, 16, 6, 4, 4, '#d8c49a');
      px(c, 6, 13, 4, 2, '#d8c49a');
      px(c, 22, 13, 4, 2, '#d8c49a');
    },
  },
};

/** 左上から光が当たったように、ふちを明るく・右下を暗くする */
function shadeSprite(cv: HTMLCanvasElement) {
  const c = cv.getContext('2d')!;
  const img = c.getImageData(0, 0, cv.width, cv.height);
  const d = img.data;
  const w = cv.width;
  const h = cv.height;
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3]);
  const out = new Uint8ClampedArray(d);
  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (a(x, y)) {
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!d[i + 3]) continue;
      let f = 1;
      if (!a(x - 1, y) || !a(x, y - 1)) f = 1.22;
      else if (!a(x + 1, y) || !a(x, y + 1)) f = 0.72;
      else if (!a(x + 2, y) || !a(x, y + 2)) f = 0.86;
      // 下のほうは少し暗く（市松で混ぜる）
      const t = (y - minY) / Math.max(1, maxY - minY);
      if (t > 0.62 && (x + y) % 2 === 0) f *= 0.9;
      if (t > 0.8) f *= 0.92;
      for (let k = 0; k < 3; k++) {
        const v = d[i + k];
        out[i + k] = f >= 1 ? v + (255 - v) * (f - 1) : v * f;
      }
    }
  }
  img.data.set(out);
  c.putImageData(img, 0, 0);
}

let cachedMonsters: Record<string, HTMLCanvasElement> | null = null;

export function buildMonsters(): Record<string, HTMLCanvasElement> {
  if (typeof document !== 'undefined' && cachedMonsters) return cachedMonsters;
  const out: Record<string, HTMLCanvasElement> = {};
  for (const [key, m] of Object.entries(MONSTERS)) {
    const cv = makeCanvas(m.size, m.size);
    m.draw(cv.getContext('2d')!, m.size);
    shadeSprite(cv);
    outline(cv);
    out[key] = cv;
  }
  if (typeof document !== 'undefined') cachedMonsters = out;
  return out;
}
