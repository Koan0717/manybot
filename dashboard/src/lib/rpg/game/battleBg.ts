/**
 * 戦闘の背景（320x140 のドット絵を2倍で表示）。場所ごとに1枚ずつ描く。
 */
import { makeCanvas, rng } from './art';

export const BG_W = 320;
export const BG_H = 140;
/** 地平線（床の始まり） */
const HZ = 96;

type C2D = CanvasRenderingContext2D;

const lerp = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hx = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
function vgrad(c: C2D, y0: number, y1: number, top: string, bot: string, steps = 12) {
  // ドット絵らしく段々のグラデーション
  const a = hx(top);
  const b = hx(bot);
  const h = y1 - y0;
  for (let i = 0; i < steps; i++) {
    c.fillStyle = `rgb(${lerp(a, b, i / (steps - 1)).join(',')})`;
    c.fillRect(0, y0 + Math.floor((h * i) / steps), BG_W, Math.ceil(h / steps) + 1);
  }
}
const rect = (c: C2D, x: number, y: number, w: number, h: number, col: string) => {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
function blob(c: C2D, x: number, y: number, rx: number, ry: number, col: string) {
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}
/** 奥へ向かう床の線 */
function perspectiveFloor(c: C2D, base: string, line: string, cols = 9, rows = 6) {
  rect(c, 0, HZ, BG_W, BG_H - HZ, base);
  c.fillStyle = line;
  for (let i = 0; i < rows; i++) {
    const t = (i + 1) / rows;
    const y = HZ + Math.round((BG_H - HZ) * t * t);
    c.fillRect(0, y, BG_W, 1);
  }
  for (let i = -cols; i <= cols; i++) {
    const bx = BG_W / 2 + i * 44;
    for (let y = HZ; y < BG_H; y++) {
      const t = (y - HZ) / (BG_H - HZ);
      const x = BG_W / 2 + (bx - BG_W / 2) * (0.25 + 0.75 * t);
      c.fillRect(Math.round(x), y, 1, 1);
    }
  }
}

function castleSilhouette(c: C2D, cx: number, base: number, col: string, roof: string) {
  const tower = (x: number, w: number, h: number) => {
    rect(c, x, base - h, w, h, col);
    for (let k = 0; k < w + 2; k++) {
      const hh = Math.round((w + 2) * 1.1 * (1 - Math.abs(k - (w + 1) / 2) / ((w + 2) / 2)));
      rect(c, x - 1 + k, base - h - hh, 1, hh, roof);
    }
  };
  rect(c, cx - 60, base - 26, 120, 26, col);
  for (let x = cx - 60; x < cx + 60; x += 6) rect(c, x, base - 29, 3, 3, col);
  tower(cx - 66, 10, 40);
  tower(cx + 56, 10, 40);
  tower(cx - 30, 8, 34);
  tower(cx + 22, 8, 34);
  tower(cx - 9, 18, 52);
  // 窓の灯り
  for (let i = 0; i < 9; i++) rect(c, cx - 48 + i * 12, base - 18, 2, 4, 'rgba(255,230,150,0.55)');
}

function drawField(c: C2D, r: () => number) {
  vgrad(c, 0, HZ, '#4a86d6', '#cde8f8');
  for (let i = 0; i < 6; i++) {
    const x = r() * BG_W;
    const y = 8 + r() * 40;
    for (let k = 0; k < 4; k++) {
      blob(c, x + k * 9, y + 2 - (k % 2) * 3, 10, 5, '#d8e8f6');
      blob(c, x + k * 9 - 1, y - (k % 2) * 3, 9, 4, '#ffffff');
    }
  }
  castleSilhouette(c, 160, 78, '#9fb4d8', '#7088c0');
  // 丘
  c.fillStyle = '#6fae6a';
  c.beginPath();
  c.moveTo(0, HZ);
  for (let x = 0; x <= BG_W; x += 4) c.lineTo(x, 74 + Math.sin(x / 40) * 6 + Math.sin(x / 13) * 2);
  c.lineTo(BG_W, HZ);
  c.fill();
  c.fillStyle = '#4f9a45';
  c.beginPath();
  c.moveTo(0, HZ);
  for (let x = 0; x <= BG_W; x += 4) c.lineTo(x, 86 + Math.sin(x / 30 + 2) * 4);
  c.lineTo(BG_W, HZ);
  c.fill();
  for (let i = 0; i < 14; i++) {
    const x = r() * BG_W;
    blob(c, x, 84 + r() * 4, 6, 7, '#2f7a3a');
    blob(c, x - 1, 82 + r() * 2, 4, 4, '#46994f');
  }
  rect(c, 0, HZ, BG_W, BG_H - HZ, '#5aa64e');
  for (let i = 0; i < 260; i++) {
    const y = HZ + Math.pow(r(), 0.7) * (BG_H - HZ);
    rect(c, r() * BG_W, y, 1, 1 + (y - HZ) / 16, r() < 0.5 ? '#4a9040' : '#72c060');
  }
  for (let i = 0; i < 30; i++) rect(c, r() * BG_W, HZ + 4 + r() * 40, 1, 1, ['#ffd1e8', '#fff27a', '#ffffff'][i % 3]);
}

function drawDungeon(c: C2D, r: () => number) {
  rect(c, 0, 0, BG_W, HZ, '#2a2440');
  // れんが
  for (let y = 0; y < HZ; y += 8) {
    rect(c, 0, y + 7, BG_W, 1, '#1a1628');
    const o = (y / 8) % 2 === 0 ? 0 : 10;
    for (let x = o; x < BG_W; x += 20) rect(c, x, y, 1, 7, '#1a1628');
    rect(c, 0, y, BG_W, 1, '#3a3456');
  }
  for (let i = 0; i < 60; i++) rect(c, r() * BG_W, r() * HZ, 2, 1, '#342e4c');
  // アーチ
  for (const ax of [60, 160, 260]) {
    blob(c, ax, 46, 26, 30, '#16121f');
    rect(c, ax - 26, 46, 52, HZ - 46, '#16121f');
    blob(c, ax, 46, 20, 24, '#0c0a14');
    rect(c, ax - 20, 46, 40, HZ - 46, '#0c0a14');
  }
  // たいまつ
  for (const tx of [110, 210]) {
    const g = c.createRadialGradient(tx, 40, 0, tx, 40, 46);
    g.addColorStop(0, 'rgba(255,170,80,0.45)');
    g.addColorStop(1, 'rgba(255,170,80,0)');
    c.fillStyle = g;
    c.fillRect(tx - 46, 0, 92, 92);
    rect(c, tx - 1, 42, 3, 10, '#6b4423');
    blob(c, tx + 0.5, 38, 3, 5, '#ff8c1a');
    blob(c, tx + 0.5, 39, 1.5, 3, '#fff1a8');
  }
  perspectiveFloor(c, '#3a3549', '#2a2538');
  for (let i = 0; i < 40; i++) rect(c, r() * BG_W, HZ + r() * 44, 2, 1, '#4a4560');
  // 魔法陣
  c.strokeStyle = 'rgba(94,231,255,0.5)';
  c.lineWidth = 1;
  c.beginPath();
  c.ellipse(160, 118, 90, 12, 0, 0, Math.PI * 2);
  c.stroke();
}

function drawForest(c: C2D, r: () => number) {
  vgrad(c, 0, HZ, '#1a3a3a', '#5a8a6a');
  const layer = (base: number, col: string, hi: string, size: number) => {
    for (let x = -10; x < BG_W + 20; x += size * 1.3) {
      const h = base - r() * 14;
      rect(c, x - 2, h, 4, HZ - h, '#1a1008');
      blob(c, x, h, size, size * 1.2, col);
      blob(c, x - size * 0.3, h - size * 0.4, size * 0.5, size * 0.5, hi);
    }
  };
  layer(40, '#24503e', '#2e6048', 22);
  layer(56, '#1c4430', '#28583c', 18);
  layer(70, '#143424', '#1e4a30', 15);
  // 木もれ日
  c.fillStyle = 'rgba(255,250,200,0.10)';
  for (const sx of [40, 140, 230]) {
    c.beginPath();
    c.moveTo(sx, 0);
    c.lineTo(sx + 16, 0);
    c.lineTo(sx + 60, BG_H);
    c.lineTo(sx + 30, BG_H);
    c.fill();
  }
  rect(c, 0, HZ, BG_W, BG_H - HZ, '#2f6a2d');
  for (let i = 0; i < 220; i++) {
    const y = HZ + Math.pow(r(), 0.7) * (BG_H - HZ);
    rect(c, r() * BG_W, y, 1, 1 + (y - HZ) / 12, r() < 0.5 ? '#245a24' : '#4f9a45');
  }
  for (let i = 0; i < 16; i++) {
    const x = r() * BG_W;
    const y = 40 + r() * 70;
    const g = c.createRadialGradient(x, y, 0, x, y, 5);
    g.addColorStop(0, 'rgba(220,255,140,0.8)');
    g.addColorStop(1, 'rgba(220,255,140,0)');
    c.fillStyle = g;
    c.fillRect(x - 5, y - 5, 10, 10);
  }
}

function drawTower(c: C2D, r: () => number) {
  rect(c, 0, 0, BG_W, HZ, '#2c2148');
  for (let y = 0; y < HZ; y += 10) {
    rect(c, 0, y + 9, BG_W, 1, '#1e1634');
    const o = (y / 10) % 2 === 0 ? 0 : 12;
    for (let x = o; x < BG_W; x += 24) rect(c, x, y, 1, 9, '#1e1634');
  }
  // 大窓と夜空
  blob(c, 160, 40, 46, 40, '#c9a227');
  rect(c, 114, 40, 92, HZ - 40, '#c9a227');
  blob(c, 160, 40, 43, 37, '#0e0a28');
  rect(c, 117, 40, 86, HZ - 40, '#0e0a28');
  for (let i = 0; i < 40; i++) {
    const x = 120 + r() * 80;
    const y = 6 + r() * 86;
    if (Math.hypot(x - 160, Math.min(0, y - 40)) < 42) rect(c, x, y, 1, 1, r() < 0.3 ? '#fff7b0' : '#b8b0ff');
  }
  blob(c, 178, 26, 10, 10, '#fff7d8');
  blob(c, 182, 23, 9, 9, '#0e0a28');
  rect(c, 159, 4, 2, HZ - 4, '#c9a227');
  rect(c, 117, 58, 86, 2, '#c9a227');
  // 歯車
  for (const [gx, gy, gr] of [
    [40, 30, 22],
    [80, 64, 14],
    [270, 40, 26],
  ]) {
    c.fillStyle = '#3a2c5e';
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      c.fillRect(Math.round(gx + Math.cos(a) * gr - 2), Math.round(gy + Math.sin(a) * gr - 2), 5, 5);
    }
    blob(c, gx, gy, gr - 2, gr - 2, '#3a2c5e');
    blob(c, gx, gy, gr * 0.4, gr * 0.4, '#2c2148');
  }
  perspectiveFloor(c, '#3c3060', '#2a2148');
  for (let y = HZ; y < BG_H; y += 2) for (let x = (y / 2) % 2 === 0 ? 0 : 8; x < BG_W; x += 16) rect(c, x, y, 8, 1, 'rgba(80,60,130,0.25)');
}

function drawHall(c: C2D, r: () => number) {
  vgrad(c, 0, HZ, '#4a2418', '#8a5034');
  // 柱と旗
  for (let x = 20; x < BG_W; x += 70) {
    rect(c, x, 0, 16, HZ, '#cfc6b4');
    rect(c, x, 0, 4, HZ, '#f0ead8');
    rect(c, x + 12, 0, 4, HZ, '#a8a090');
    rect(c, x - 2, HZ - 6, 20, 6, '#a8a090');
    if (x + 40 < BG_W) {
      rect(c, x + 28, 8, 18, 40, '#6a2a8a');
      rect(c, x + 28, 8, 18, 3, '#c9a227');
      c.fillStyle = '#6a2a8a';
      c.beginPath();
      c.moveTo(x + 28, 48);
      c.lineTo(x + 37, 56);
      c.lineTo(x + 46, 48);
      c.fill();
      blob(c, x + 37, 28, 4, 4, '#f0d060');
    }
  }
  for (let i = 0; i < 12; i++) rect(c, r() * BG_W, r() * 60, 1, 1, 'rgba(255,230,160,0.6)');
  perspectiveFloor(c, '#8a5a30', '#6b4423', 12, 7);
  // じゅうたん
  for (let y = HZ; y < BG_H; y++) {
    const t = (y - HZ) / (BG_H - HZ);
    const hw = 24 + 50 * t;
    rect(c, 160 - hw, y, hw * 2, 1, '#9b2335');
    rect(c, 160 - hw, y, 2, 1, '#c9a227');
    rect(c, 160 + hw - 2, y, 2, 1, '#c9a227');
  }
}

export function buildBattleBg(bg: 'field' | 'dungeon' | 'forest' | 'tower' | 'hall'): HTMLCanvasElement {
  const cv = makeCanvas(BG_W, BG_H);
  const c = cv.getContext('2d')!;
  const r = rng(bg.length * 1013 + 7);
  ({ field: drawField, dungeon: drawDungeon, forest: drawForest, tower: drawTower, hall: drawHall })[bg](c, r);
  return cv;
}

/** タイトル画面の夜のお城（320x240。上は透明。月明かりは右上から） */
export function buildNightCastle(): HTMLCanvasElement {
  const cv = makeCanvas(320, 240);
  const c = cv.getContext('2d')!;
  const r = rng(2024);
  const BASE = 196;
  const stone = [70, 62, 112];
  const roof = [44, 40, 104];
  const col = (rgbv: number[], f: number) => `rgb(${rgbv.map((v) => Math.max(0, Math.min(255, Math.round(v * f)))).join(',')})`;
  const windows: [number, number][] = [];
  // 遠くの山
  c.fillStyle = '#1a1640';
  c.beginPath();
  c.moveTo(0, BASE);
  for (let x = 0; x <= 320; x += 4) c.lineTo(x, 150 + Math.sin(x / 37) * 10 + Math.sin(x / 11) * 3);
  c.lineTo(320, BASE);
  c.fill();
  const tower = (x: number, w: number, h: number, spire: number, clock = false) => {
    const top = BASE - h;
    for (let i = 0; i < w; i++) {
      const t = i / (w - 1);
      const f = 0.55 + 0.6 * Math.max(0, Math.cos((t - 0.7) * Math.PI * 0.9));
      for (let y = top; y < BASE; y++) {
        const joint = (y - top) % 6 === 5 || (i + Math.floor((y - top) / 6) * 3) % 8 === 0;
        c.fillStyle = col(stone, joint ? f * 0.82 : f);
        c.fillRect(x + i, y, 1, 1);
      }
    }
    // 帯
    c.fillStyle = col(stone, 1.1);
    c.fillRect(x - 2, top - 2, w + 4, 2);
    c.fillStyle = '#c9a227';
    c.fillRect(x - 2, top, w + 4, 1);
    // 屋根
    for (let k = 0; k < spire; k++) {
      const half = (w / 2 + 2) * (1 - k / spire);
      const x0 = Math.round(x + w / 2 - half);
      const x1 = Math.round(x + w / 2 + half);
      for (let xx = x0; xx < x1; xx++) {
        const t = (xx - x0) / Math.max(1, x1 - x0);
        let f = t > 0.62 ? 1.45 : t < 0.25 ? 0.7 : 1;
        if (k % 4 === 0) f *= 0.85;
        c.fillStyle = col(roof, f);
        c.fillRect(xx, top - 2 - k, 1, 1);
      }
    }
    c.fillStyle = '#f0d060';
    c.fillRect(Math.round(x + w / 2) - 1, top - 2 - spire - 5, 1, 6);
    c.fillStyle = '#d8344a';
    c.fillRect(Math.round(x + w / 2), top - 2 - spire - 5, 5, 2);
    // 窓
    for (let wy = top + 8; wy < BASE - 10; wy += 14) windows.push([Math.round(x + w / 2) - 1, wy]);
    if (clock) {
      const cx = x + w / 2;
      const cy = top + 12;
      c.fillStyle = '#c9a227';
      c.beginPath();
      c.arc(cx, cy, 8, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#fff3c8';
      c.beginPath();
      c.arc(cx, cy, 6.5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#3a2a50';
      c.fillRect(Math.round(cx), Math.round(cy) - 5, 1, 5);
      c.fillRect(Math.round(cx), Math.round(cy), 4, 1);
    }
  };
  // 城壁
  const wall = (x0: number, x1: number, h: number) => {
    for (let x = x0; x < x1; x++) {
      for (let y = BASE - h; y < BASE; y++) {
        const joint = (y - (BASE - h)) % 6 === 5 || (x + Math.floor(y / 6) * 4) % 10 === 0;
        c.fillStyle = col(stone, joint ? 0.7 : 0.82);
        c.fillRect(x, y, 1, 1);
      }
      if ((x - x0) % 6 < 3) {
        c.fillStyle = col(stone, 0.9);
        c.fillRect(x, BASE - h - 3, 1, 3);
      }
    }
    for (let x = x0 + 6; x < x1 - 6; x += 12) windows.push([x, BASE - h + 8], [x, BASE - h + 22]);
  };
  wall(30, 290, 44);
  wall(96, 224, 72);
  tower(14, 18, 84, 26);
  tower(288, 18, 84, 26);
  tower(70, 20, 104, 30);
  tower(230, 20, 104, 30);
  tower(118, 16, 120, 26);
  tower(186, 16, 120, 26);
  tower(146, 28, 150, 40, true);
  // 大扉
  c.fillStyle = '#1a1230';
  c.beginPath();
  c.ellipse(160, BASE - 20, 10, 12, 0, Math.PI, 0);
  c.fill();
  c.fillRect(150, BASE - 20, 20, 20);
  c.fillStyle = 'rgba(255,200,110,0.55)';
  c.fillRect(152, BASE - 18, 16, 18);
  // 灯りのついた窓
  for (const [x, y] of windows) {
    const on = r() < 0.8;
    c.fillStyle = on ? '#ffd27a' : '#2a2448';
    c.fillRect(x, y, 2, 4);
    if (on) {
      c.fillStyle = 'rgba(255,210,122,0.25)';
      c.fillRect(x - 1, y - 1, 4, 6);
    }
  }
  // 湖と映りこみ
  for (let y = BASE; y < 240; y++) {
    const t = (y - BASE) / 44;
    c.fillStyle = `rgb(${Math.round(16 + 8 * t)},${Math.round(14 + 6 * t)},${Math.round(48 + 10 * t)})`;
    c.fillRect(0, y, 320, 1);
  }
  for (const [x, y] of windows) {
    const ry = BASE + (BASE - y) * 0.35;
    if (ry < 240 && r() < 0.7) {
      c.fillStyle = 'rgba(255,210,122,0.35)';
      c.fillRect(x - 1 + Math.round(r() * 2), Math.round(ry), 3, 1);
    }
  }
  for (let i = 0; i < 40; i++) {
    c.fillStyle = 'rgba(180,190,255,0.25)';
    c.fillRect(Math.round(r() * 320), BASE + 2 + Math.round(r() * 40), 4 + Math.round(r() * 8), 1);
  }
  c.fillStyle = 'rgba(255,246,208,0.35)';
  for (let i = 0; i < 8; i++) c.fillRect(250 + Math.round(r() * 20) - i, BASE + 4 + i * 5, 6 + i, 1);
  return cv;
}
