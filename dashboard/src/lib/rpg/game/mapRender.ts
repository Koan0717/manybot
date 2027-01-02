/**
 * マップ全体を1枚の絵に描き出す（ドット絵の倍率 = 1タイル16px）。
 * となりのタイルを見て、道のふち・水辺・屋根のひさし・壁の上面・影・背の高い木を描き足す。
 */
import { TILE, TILE_INFO, makeCanvas, rng, type TileAtlas } from './art';
import { loadImage } from './custom';
import type { MapDef } from './maps';

type C2D = CanvasRenderingContext2D;

export interface RenderedMap {
  /** 地面と建物（アニメの2コマ） */
  base: HTMLCanvasElement[];
  /** キャラより手前に描くもの（木の葉の上の部分） */
  over: HTMLCanvasElement;
  /** 明かりの位置（タイル座標・色・半径） */
  lights: { x: number; y: number; color: string; r: number; flicker: boolean }[];
}

const GRASSY = new Set(['.', ',', ';', 'T', 'h', '^', 'x', 'N', 'G']);
const PATHY = new Set(['=', ':', 'F', 'S']);
const WALL = new Set(['#', 'k', 'Y', 'L']);
/** 下に影を落とす背の高いもの */
const CASTLE = new Set(['K', 'A', 'Q', 'Z', 'U']);
const TALL = new Set(['K', 'A', 'Q', 'Z', 'U', '#', 'k', 'Y', 'L', 'W', 'w', 'R', 'G', 'B', 'p', '@', 'x', 'C', 'b', 't', 'N', '^', 'h', 'P']);

const rect = (c: C2D, x: number, y: number, w: number, h: number, col: string) => {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
};

function grassColors(ch: string, forest: boolean) {
  if (ch === ';' || forest) return { base: '#3f7f3a', dark: '#2f6a2d', light: '#4f9a45' };
  return { base: '#4f9a45', dark: '#3f8239', light: '#68b356' };
}

/** 木（16x26 の範囲。根元がタイルの下側） */
function drawTree(c: C2D, x: number, y: number, seed: number, forest: boolean) {
  const r = rng(seed);
  const pal = forest
    ? { o: '#0f2a18', d: '#1b4a2a', m: '#25603a', l: '#367a46', h: '#4f9a58' }
    : { o: '#14381e', d: '#22602e', m: '#2f7a3a', l: '#46994f', h: '#6cbf5e' };
  // 影
  c.fillStyle = 'rgba(10,20,10,0.32)';
  c.beginPath();
  c.ellipse(x + 9, y + 14.5, 7.5, 2.2, 0, 0, Math.PI * 2);
  c.fill();
  // 幹
  rect(c, x + 6, y + 8, 4, 7, '#3e2614');
  rect(c, x + 7, y + 8, 2, 7, '#6b4423');
  rect(c, x + 7, y + 8, 1, 6, '#87592f');
  rect(c, x + 5, y + 14, 6, 1, '#3e2614');
  // 葉のかたまり
  const blob = (bx: number, by: number, rx: number, ry: number, col: string) => {
    c.fillStyle = col;
    c.beginPath();
    c.ellipse(x + bx, y + by, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  };
  const cy = -1 + Math.floor(r() * 2);
  blob(8, cy + 2, 8.6, 8.4, pal.o);
  blob(4, cy + 6, 4.4, 3.6, pal.o);
  blob(12, cy + 6, 4.4, 3.6, pal.o);
  blob(8, cy + 2, 7.6, 7.4, pal.d);
  blob(4, cy + 5.5, 3.5, 2.8, pal.d);
  blob(12, cy + 5.5, 3.5, 2.8, pal.d);
  blob(7.2, cy + 0.6, 6, 5.6, pal.m);
  blob(4.5, cy + 3.5, 2.8, 2.4, pal.m);
  blob(10.5, cy + 3, 3, 2.6, pal.m);
  blob(6, cy - 1.2, 3.6, 3, pal.l);
  blob(10, cy - 0.5, 2.4, 2, pal.l);
  blob(5.2, cy - 2.4, 1.6, 1.2, pal.h);
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 5.5;
    rect(c, Math.round(x + 8 + Math.cos(a) * d), Math.round(y + cy + 2 + Math.sin(a) * d * 0.9), 1, 1, r() < 0.5 ? pal.h : pal.d);
  }
  // 実や花（たまに）
  if (!forest && r() < 0.35) {
    rect(c, x + 4 + Math.floor(r() * 8), y + cy + Math.floor(r() * 5), 1, 1, '#ff8fb8');
    rect(c, x + 4 + Math.floor(r() * 8), y + cy + Math.floor(r() * 5), 1, 1, '#fff27a');
  }
}

export function renderMap(map: MapDef, atlas: TileAtlas): RenderedMap {
  const h = map.tiles.length;
  const w = map.tiles[0].length;
  const buildings = BUILDING_SPRITES[map.id] ?? [];
  const inBuilding = (x: number, y: number) => buildings.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const rawAt = (x: number, y: number) => map.tiles[y]?.[x];
  // 建物スプライトで差し替える領域は、草地として扱って旧屋根・壁・影・塔を描かない
  const at = (x: number, y: number) => (inBuilding(x, y) ? '.' : rawAt(x, y));
  const forest = map.bg === 'forest';
  const lights: RenderedMap['lights'] = [];
  const base: HTMLCanvasElement[] = [];
  const over = makeCanvas(w * TILE, h * TILE);
  const oc = over.getContext('2d')!;

  // 空の高さ（空のマスがある一番下の行まで）
  let skyH = 0;
  map.tiles.forEach((row, y) => {
    if (row.includes('V')) skyH = (y + 1) * TILE;
  });

  for (let frame = 0; frame < 2; frame++) {
    const cv = makeCanvas(w * TILE, h * TILE);
    const c = cv.getContext('2d')!;
    const tileImg = (ch: string, x: number, y: number) => {
      const frames = atlas.get(ch) ?? atlas.get(' ')!;
      const f = frames[frame % frames.length];
      return f[(x * 7 + y * 13) % f.length];
    };

    // 1. タイル
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = at(x, y);
        if (ch === 'V') {
          drawSky(c, x * TILE, y * TILE, skyH);
          continue;
        }
        if (ch === 'Z') {
          // 城壁のすき間から後ろ（上のマス）が見える
          const above = at(x, y - 1);
          if (!above || above === 'V') drawSky(c, x * TILE, y * TILE, skyH);
          else c.drawImage(tileImg(above === 'T' ? '.' : above, x, y - 1), x * TILE, y * TILE);
        }
        // 木は地面だけ先に描く（木そのものはあとで）
        c.drawImage(tileImg(ch === 'T' ? (forest ? ';' : '.') : ch, x, y), x * TILE, y * TILE);
      }
    }

    // 2. ふちどり
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = at(x, y);
        const X = x * TILE;
        const Y = y * TILE;
        const r = rng(x * 92821 + y * 4111 + 7);
        const n = [at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)]; // 上右下左

        // 道・土: となりが草なら、草がはみ出したふちにする（建物の入口扉の直下は除く）
        if (PATHY.has(ch) && ch !== 'F') {
          n.forEach((nb, side) => {
            if (!nb || !GRASSY.has(nb)) return;
            if (side === 0 && (rawAt(x, y - 1) === 'D' || rawAt(x, y - 1) === 'E')) return;
            const g = grassColors(nb, forest);
            for (let i = 0; i < TILE; i++) {
              const d = 1 + Math.floor(r() * 2.2);
              const [gx, gy, sx, sy] =
                side === 0
                  ? [X + i, Y, X + i, Y + d]
                  : side === 2
                    ? [X + i, Y + TILE - d, X + i, Y + TILE - d - 1]
                    : side === 1
                      ? [X + TILE - d, Y + i, X + TILE - d - 1, Y + i]
                      : [X, Y + i, X + d, Y + i];
              const [gw, gh] = side === 0 || side === 2 ? [1, d] : [d, 1];
              rect(c, gx, gy, gw, gh, i % 5 === 0 ? g.light : g.base);
              rect(c, sx, sy, 1, 1, 'rgba(60,40,20,0.28)');
            }
          });
        }

        // 水辺
        if (ch === '~') {
          const foam = frame === 0 ? 'rgba(230,246,255,0.85)' : 'rgba(200,232,255,0.7)';
          if (n[0] && n[0] !== '~') {
            rect(c, X, Y, TILE, 3, '#1f4f8f');
            rect(c, X, Y, TILE, 1, '#16365f');
            for (let i = 0; i < TILE; i += 1) if ((i + frame * 2) % 5 !== 0) rect(c, X + i, Y + 3, 1, 1, foam);
          }
          if (n[2] && n[2] !== '~') rect(c, X, Y + TILE - 1, TILE, 1, foam);
          if (n[1] && n[1] !== '~') rect(c, X + TILE - 1, Y, 1, TILE, foam);
          if (n[3] && n[3] !== '~') {
            rect(c, X, Y, 2, TILE, '#1f4f8f');
            rect(c, X + 2, Y, 1, TILE, foam);
          }
          // きらめき
          if (r() < 0.5) rect(c, X + 2 + Math.floor(r() * 12), Y + 4 + Math.floor(r() * 10), 2, 1, frame === 0 ? '#ffffff' : '#bfe4ff');
        }

        // じゅうたんの金のふち
        if (ch === 'c') {
          if (n[0] !== 'c') rect(c, X, Y, TILE, 2, '#c9a227');
          if (n[2] !== 'c') rect(c, X, Y + TILE - 2, TILE, 2, '#c9a227');
          if (n[3] !== 'c') rect(c, X, Y, 2, TILE, '#c9a227');
          if (n[1] !== 'c') rect(c, X + TILE - 2, Y, 2, TILE, '#c9a227');
          if (n[0] !== 'c') rect(c, X, Y + 2, TILE, 1, '#6a1422');
          if (n[3] !== 'c') rect(c, X + 2, Y, 1, TILE, '#6a1422');
        }

        // 屋根: 上のふちは明るく、下はひさしと影
        if (ch === 'R') {
          if (n[0] !== 'R') {
            rect(c, X, Y, TILE, 2, '#26315e');
            rect(c, X, Y + 2, TILE, 1, '#7083c6');
          }
          if (n[2] !== 'R') {
            rect(c, X, Y + TILE - 4, TILE, 3, '#2a3766');
            rect(c, X, Y + TILE - 1, TILE, 1, '#1a2244');
            for (let i = 1; i < TILE; i += 4) rect(c, X + i, Y + TILE - 4, 2, 1, '#4a5c9c');
          }
          if (n[3] !== 'R') rect(c, X, Y, 1, TILE, '#26315e');
          if (n[1] !== 'R') rect(c, X + TILE - 1, Y, 1, TILE, '#26315e');
        }

        // 壁: 下も壁なら「上面」（暗い天板）として描く
        if (WALL.has(ch) && ch !== 'L') {
          const below = n[2];
          if (below === undefined || WALL.has(below)) {
            const top = ch === '#' ? '#3a3550' : ch === 'Y' ? '#2a2140' : '#1c1a2a';
            const rim = ch === '#' ? '#8a83a2' : ch === 'Y' ? '#6a5a9a' : '#4a4566';
            rect(c, X, Y, TILE, TILE, top);
            for (let i = 0; i < 3; i++) rect(c, X + Math.floor(r() * 15), Y + Math.floor(r() * 15), 1, 1, 'rgba(255,255,255,0.05)');
            if (n[0] && !WALL.has(n[0])) rect(c, X, Y, TILE, 1, rim);
            if (n[3] && !WALL.has(n[3])) rect(c, X, Y, 1, TILE, rim);
            if (n[1] && !WALL.has(n[1])) rect(c, X + TILE - 1, Y, 1, TILE, rim);
            if (below !== undefined && !WALL.has(below)) rect(c, X, Y + TILE - 1, TILE, 1, rim);
          } else {
            // 壁の面: 下のふちに幅木
            rect(c, X, Y + TILE - 2, TILE, 2, 'rgba(10,6,20,0.45)');
            rect(c, X, Y, TILE, 1, 'rgba(255,255,255,0.12)');
          }
        }

        // 外壁の足元
        if ((ch === 'W' || ch === 'w') && n[2] && !TILE_INFO[n[2]]?.solid) rect(c, X, Y + TILE - 2, TILE, 2, '#8a7a5a');
      }
    }

    // 3. 影（背の高いものの下と右）
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = at(x, y);
        if (!TALL.has(ch)) continue;
        const below = at(x, y + 1);
        if (below && !TILE_INFO[below]?.solid && below !== 'D') {
          const deep = CASTLE.has(ch) || WALL.has(ch) || ch === 'W' || ch === 'w' || ch === 'R' || ch === 'B';
          const alphas = deep ? [0.34, 0.24, 0.15, 0.08, 0.04] : [0.22, 0.12, 0.05];
          alphas.forEach((a, i) => rect(c, x * TILE, (y + 1) * TILE + i, TILE, 1, `rgba(16,8,32,${a})`));
        }
        const right = at(x + 1, y);
        if (right && !TILE_INFO[right]?.solid && (CASTLE.has(ch) || WALL.has(ch) || ch === 'W' || ch === 'w' || ch === 'B')) {
          [0.2, 0.1, 0.04].forEach((a, i) => rect(c, (x + 1) * TILE + i, y * TILE, 1, TILE, `rgba(16,8,32,${a})`));
        }
      }
    }

    // 4. 木（上から順に描いて、下の木が手前に重なる）
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (at(x, y) !== 'T') continue;
        drawTree(c, x * TILE, y * TILE, x * 131 + y * 977, forest);
        if (frame === 0) {
          // 上のマスにはみ出す葉は、キャラより手前にも描く
          oc.save();
          oc.beginPath();
          oc.rect(x * TILE - 2, y * TILE - 12, TILE + 4, 12);
          oc.clip();
          drawTree(oc, x * TILE, y * TILE, x * 131 + y * 977, forest);
          oc.restore();
        }
      }
    }
    // 5. 塔（お城の塔・時計塔）。屋根は上のマスにはみ出す
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = at(x, y);
        const isTower = ch === 'Q' || (ch === 'Y' && map.bg === 'field');
        if (!isTower || at(x - 1, y) === ch || at(x, y - 1) === ch) continue;
        let tw = 0;
        while (at(x + tw, y) === ch) tw++;
        let th = 0;
        while (at(x, y + th) === ch) th++;
        drawTower(c, x * TILE, y * TILE, tw * TILE, th * TILE, ch === 'Y', frame);
      }
    }
    // 空に雲
    if (skyH > 0) drawClouds(c, w * TILE, skyH, frame);
    base.push(cv);
  }

  // 明かり
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = at(x, y);
      if (ch === 'L') lights.push({ x: x + 0.5, y: y + 0.45, color: '255,170,80', r: 3.2, flicker: true });
      else if (ch === 'm') lights.push({ x: x + 0.5, y: y + 0.5, color: '120,220,255', r: 1.35, flicker: false });
      else if (ch === '*') lights.push({ x: x + 0.5, y: y + 0.5, color: '255,250,190', r: 1.15, flicker: false });
      else if (ch === 'F') lights.push({ x: x + 0.5, y: y + 0.5, color: '160,210,255', r: 2.4, flicker: false });
      else if (ch === 'w' && map.dark) lights.push({ x: x + 0.5, y: y + 0.5, color: '180,200,255', r: 2.4, flicker: false });
    }
  }
  return { base, over, lights };
}

// ───────────── お城 ─────────────

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgb = ([r, g, b]: [number, number, number], f: number) =>
  `rgb(${Math.max(0, Math.min(255, Math.round(r * f)))},${Math.max(0, Math.min(255, Math.round(g * f)))},${Math.max(0, Math.min(255, Math.round(b * f)))})`;

function drawSky(c: C2D, X: number, Y: number, skyH: number) {
  for (let y = 0; y < TILE; y++) {
    const t = Math.min(1, (Y + y) / Math.max(1, skyH));
    const top = [70, 130, 214];
    const bot = [206, 232, 250];
    c.fillStyle = `rgb(${top.map((v, i) => Math.round(v + (bot[i] - v) * t)).join(',')})`;
    c.fillRect(X, Y + y, TILE, 1);
  }
}

function drawClouds(c: C2D, w: number, skyH: number, frame: number) {
  const r = rng(77);
  for (let i = 0; i < Math.ceil(w / 90); i++) {
    const cx = (r() * w + frame * 2) % w;
    const cy = 6 + r() * Math.max(4, skyH * 0.45);
    const n = 3 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const bx = cx + k * 7 - n * 3;
      const by = cy - (k % 2) * 3;
      c.fillStyle = '#c8dcf0';
      c.beginPath();
      c.ellipse(bx, by + 2, 7, 4, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.ellipse(bx - 1, by, 6, 3.5, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  // 鳥
  for (let i = 0; i < 3; i++) {
    const bx = Math.floor(r() * w);
    const by = Math.floor(4 + r() * skyH * 0.5);
    c.fillStyle = '#3a4a6a';
    c.fillRect(bx, by, 1, 1);
    c.fillRect(bx + 1, by + (frame ? 0 : 1), 1, 1);
    c.fillRect(bx - 1, by + (frame ? 0 : 1), 1, 1);
  }
}

/** 円柱の塔と、とんがり屋根（clock: 時計塔） */
function drawTower(c: C2D, X: number, Y: number, w: number, h: number, clock: boolean, frame: number) {
  const stone = hexRgb(clock ? '#6a5a92' : '#e6dece');
  const roof = hexRgb(clock ? '#4a2a7a' : '#3d58a8');
  // 胴体（左寄りが明るい円柱の陰影）
  for (let i = 0; i < w; i++) {
    const t = i / Math.max(1, w - 1);
    const f = 0.72 + 0.34 * Math.cos((t - 0.36) * Math.PI * 0.95);
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / 5);
      const joint = y % 5 === 4 || (i + (row % 2) * 4) % 9 === 0;
      c.fillStyle = rgb(stone, joint ? f * 0.86 : f);
      c.fillRect(X + i, Y + y, 1, 1);
    }
  }
  c.fillStyle = 'rgba(20,10,40,0.35)';
  c.fillRect(X, Y, 1, h);
  c.fillRect(X + w - 1, Y, 1, h);
  // 窓（細長いアーチ）
  const wx = X + Math.floor(w / 2) - 1;
  const lit = clock ? '#ffd86a' : '#4f74c8';
  for (let wy = Y + 12; wy < Y + h - 10; wy += 18) {
    c.fillStyle = '#3a3050';
    c.fillRect(wx - 1, wy - 1, 4, 10);
    c.fillStyle = lit;
    c.fillRect(wx, wy, 2, 8);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(wx, wy, 1, 3);
  }
  // 時計
  if (clock) {
    const cx = X + w / 2;
    const cy = Y + 12;
    c.fillStyle = '#c9a227';
    c.beginPath();
    c.arc(cx, cy, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f8f2e0';
    c.beginPath();
    c.arc(cx, cy, 7.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#3a2a50';
    for (let k = 0; k < 12; k++) c.fillRect(Math.round(cx + Math.cos((k / 12) * Math.PI * 2) * 6), Math.round(cy + Math.sin((k / 12) * Math.PI * 2) * 6), 1, 1);
    c.fillRect(Math.round(cx), Math.round(cy) - 5, 1, 5);
    c.fillRect(Math.round(cx), Math.round(cy), 4, 1);
  }
  // 上の飾り帯
  c.fillStyle = rgb(stone, 0.8);
  c.fillRect(X - 2, Y - 3, w + 4, 4);
  c.fillStyle = '#c9a227';
  c.fillRect(X - 2, Y - 1, w + 4, 1);
  c.fillStyle = rgb(stone, 1.08);
  c.fillRect(X - 2, Y - 3, w + 4, 1);
  // とんがり屋根
  const hs = Math.min(Math.round(w * 1.15) + 10, Math.max(16, Y - 6));
  const base = Y - 3;
  for (let k = 0; k < hs; k++) {
    const half = (w / 2 + 3) * Math.pow(1 - k / hs, 0.95);
    const yy = base - k;
    const x0 = Math.round(X + w / 2 - half);
    const x1 = Math.round(X + w / 2 + half);
    for (let x = x0; x < x1; x++) {
      const t = (x - x0) / Math.max(1, x1 - x0);
      let f = t < 0.3 ? 1.25 : t > 0.72 ? 0.72 : 1;
      if (k % 4 === 0) f *= 0.85;
      if ((x + (Math.floor(k / 4) % 2) * 2) % 4 === 0 && k % 4 !== 0) f *= 0.93;
      c.fillStyle = rgb(roof, f);
      c.fillRect(x, yy, 1, 1);
    }
  }
  // ひさし
  c.fillStyle = rgb(roof, 0.55);
  c.fillRect(Math.round(X - 3), base, w + 6, 1);
  // 先の金の飾りと旗
  const tx = Math.round(X + w / 2);
  const ty = base - hs;
  c.fillStyle = '#f0d060';
  c.fillRect(tx - 1, ty - 4, 1, 5);
  c.fillRect(tx - 2, ty - 6, 3, 2);
  const flag = clock ? '#b28cff' : '#d8344a';
  c.fillStyle = flag;
  if (frame === 0) {
    c.fillRect(tx, ty - 6, 6, 2);
    c.fillRect(tx, ty - 4, 4, 1);
  } else {
    c.fillRect(tx, ty - 6, 5, 1);
    c.fillRect(tx, ty - 5, 7, 1);
    c.fillRect(tx, ty - 4, 3, 1);
  }
}

// ───────────── 建物スプライト差し替え ─────────────

export interface BuildingPlacement {
  src: string;
  /** 左上のタイル座標（当たり判定フットプリント） */
  x: number;
  y: number;
  /** タイル単位の幅・高さ（当たり判定フットプリント） */
  w: number;
  h: number;
  /** 描画高さ（タイル単位、縦横比維持） */
  drawH: number;
  /** マップ上の扉（ワープ）のタイルX中心座標 */
  doorX: number;
  /** PNG画像内の扉中心の横比率（0.0〜1.0） */
  doorRatio: number;
  /** 底辺の微調整（タイル単位、階段が道に自然に乗るオフセット） */
  bottomOffset?: number;
}

/** マップIDごとの建物スプライト配置（Door/Warp/NPC/当たり判定は maps.ts のまま維持） */
export const BUILDING_SPRITES: Record<string, BuildingPlacement[]> = {
  campus: [
    { src: '/rpg/buildings/academy_main_hall.png', x: 12, y: 1, w: 6, h: 4, drawH: 5.2, doorX: 15.0, doorRatio: 0.5, bottomOffset: 0.25 },
    { src: '/rpg/buildings/academy_clock_tower.png', x: 24, y: 1, w: 3, h: 4, drawH: 5.1, doorX: 25.5, doorRatio: 0.5, bottomOffset: 0.15 },
    { src: '/rpg/buildings/academy_library.png', x: 3, y: 3, w: 5, h: 4, drawH: 5.2, doorX: 5.5, doorRatio: 0.5, bottomOffset: 0.2 },
    { src: '/rpg/buildings/academy_dormitory.png', x: 23, y: 9, w: 5, h: 4, drawH: 4.8, doorX: 24.5, doorRatio: 0.27, bottomOffset: 0.15 },
    { src: '/rpg/buildings/academy_alchemy_lab.png', x: 2, y: 13, w: 5, h: 4, drawH: 4.9, doorX: 5.5, doorRatio: 0.72, bottomOffset: 0.15 },
    { src: '/rpg/buildings/academy_training_hall.png', x: 21, y: 15, w: 6, h: 4, drawH: 5.2, doorX: 23.5, doorRatio: 0.41, bottomOffset: 0.15 },
  ],
  town: [
    { src: '/rpg/buildings/village_inn.png', x: 2, y: 3, w: 5, h: 4, drawH: 5.0, doorX: 5.5, doorRatio: 0.65, bottomOffset: 0.15 },
    { src: '/rpg/buildings/village_item_shop.png', x: 21, y: 3, w: 6, h: 4, drawH: 4.8, doorX: 24.5, doorRatio: 0.6, bottomOffset: 0.15 },
    { src: '/rpg/buildings/village_guildhall.png', x: 3, y: 13, w: 5, h: 4, drawH: 5.4, doorX: 5.5, doorRatio: 0.5, bottomOffset: 0.25 },
    { src: '/rpg/buildings/village_forge.png', x: 22, y: 13, w: 5, h: 4, drawH: 5.1, doorX: 24.5, doorRatio: 0.45, bottomOffset: 0.15 },
  ],
};

/** 建物スプライトの画面描画矩形（ワールドピクセル座標・縦横比維持・扉位置揃え） */
export function calcBuildingDrawRect(
  b: BuildingPlacement,
  imgW: number,
  imgH: number,
  tilePx: number
): { dx: number; dy: number; dw: number; dh: number } {
  const dh = Math.round(b.drawH * tilePx);
  const dw = Math.round(dh * (imgW / Math.max(1, imgH)));
  const dx = Math.round(b.doorX * tilePx - dw * b.doorRatio);
  const dy = Math.round((b.y + b.h + (b.bottomOffset ?? 0)) * tilePx - dh);
  return { dx, dy, dw, dh };
}

/** マップ全体の全面背景画像（タイル背景の代わりにネイティブ解像度で描く） */
export const MAP_BACKGROUNDS: Record<string, string> = {
  gate: '/rpg/maps/gate_plaza.jpg',
};

const buildingImgCache = new Map<string, HTMLImageElement>();
const buildingLoading = new Map<string, Promise<void>>();
const buildingRetries = new Map<string, number>();
const buildingNextRetryAt = new Map<string, number>();
const buildingStatus = new Map<string, string>();
const BUILDING_MAX_RETRIES = 3;

async function fetchBuildingImageFallback(src: string): Promise<{ img: HTMLImageElement | null; note: string }> {
  if (typeof fetch !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { img: null, note: 'no-fetch' };
  }
  let objUrl: string | null = null;
  try {
    const res = await fetch(src, { cache: 'no-store' });
    if (!res.ok) return { img: null, note: `fetch-${res.status}` };
    const blob = await res.blob();
    if (!blob || blob.size <= 0) return { img: null, note: 'fetch-empty' };
    objUrl = URL.createObjectURL(blob);
    const img = await loadImage(objUrl, 1);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      // セッション中は buildingImgCache に保持するため、描画前に失効しないよう revoke しない
      objUrl = null;
      return { img, note: `blob-ok ${img.naturalWidth}x${img.naturalHeight}` };
    }
    return { img: null, note: img ? `blob-0x0` : 'blob-err' };
  } catch (e) {
    const name = e instanceof Error ? e.name : 'err';
    return { img: null, note: `fetch-${name}` };
  } finally {
    if (objUrl) {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {}
    }
  }
}

/** 建物PNG・背景画像の読み込み状態（診断表示用） */
export function getBuildingImageDebugStatus(src: string): string {
  return buildingStatus.get(src) ?? 'idle';
}

/** 建物PNGをキャッシュから取得する（未読み込みなら読み込み開始して null を返す） */
export function getBuildingSpriteImage(src: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const cached = buildingImgCache.get(src);
  if (cached) return cached;
  const retries = buildingRetries.get(src) ?? 0;
  if (retries >= BUILDING_MAX_RETRIES) return null;
  const nextAt = buildingNextRetryAt.get(src) ?? 0;
  if (Date.now() < nextAt) return null;
  if (!buildingLoading.has(src)) {
    buildingStatus.set(src, `loading#${retries + 1}`);
    const p = (async () => {
      const img = await loadImage(src, 3);
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        buildingImgCache.set(src, img);
        buildingRetries.delete(src);
        buildingNextRetryAt.delete(src);
        buildingStatus.set(src, `ok ${img.naturalWidth}x${img.naturalHeight}`);
        return;
      }
      const directNote = img ? `direct-0x0` : 'direct-null';
      buildingStatus.set(src, `${directNote}>fetch`);
      const fb = await fetchBuildingImageFallback(src);
      if (fb.img) {
        buildingImgCache.set(src, fb.img);
        buildingRetries.delete(src);
        buildingNextRetryAt.delete(src);
        buildingStatus.set(src, fb.note);
        return;
      }
      const n = (buildingRetries.get(src) ?? 0) + 1;
      buildingRetries.set(src, n);
      buildingStatus.set(src, `${directNote}/${fb.note} (${n}/${BUILDING_MAX_RETRIES})`);
      if (n < BUILDING_MAX_RETRIES) {
        buildingNextRetryAt.set(src, Date.now() + 1500 * n);
      }
    })().finally(() => {
      buildingLoading.delete(src);
    });
    buildingLoading.set(src, p);
  }
  return null;
}

/** マップの全面背景画像をキャッシュから取得する */
export function getMapBackgroundImage(mapId: string): HTMLImageElement | null {
  const src = MAP_BACKGROUNDS[mapId];
  return src ? getBuildingSpriteImage(src) : null;
}

/** 建物PNG・全面背景画像を事前読み込みする（mapId 未指定時は全マップ分） */
export function preloadBuildingSprites(mapId?: string) {
  const lists = mapId ? [BUILDING_SPRITES[mapId] ?? []] : Object.values(BUILDING_SPRITES);
  for (const list of lists) {
    for (const b of list) getBuildingSpriteImage(b.src);
  }
  if (mapId) {
    const bg = MAP_BACKGROUNDS[mapId];
    if (bg) getBuildingSpriteImage(bg);
  } else {
    for (const bg of Object.values(MAP_BACKGROUNDS)) getBuildingSpriteImage(bg);
  }
}
