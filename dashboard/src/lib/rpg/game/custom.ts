/**
 * プレイヤーが設定した自分のキャラ・ダッシュボードで変えた NPC を、ゲームの絵にする。
 */
import type { RpgCharacter } from '../shared';
import type { Look } from './art';
import { buildPerson, buildPortrait, type Sprite } from './chars';

/** 画像を読み込み済みのキャラ */
export interface CustomChar {
  look?: Look | null;
  name?: string | null;
  sprite?: HTMLImageElement | null;
  layout?: 'sheet' | 'single';
  portrait?: HTMLImageElement | null;
}

export function loadImage(src: string, retries = 3): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  const tryOnce = () =>
    new Promise<HTMLImageElement | null>((resolve) => {
      let settled = false;
      const finish = (v: HTMLImageElement | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => finish(null), 5000);
      const img = new Image();
      img.onload = () => finish(img);
      img.onerror = () => finish(null);
      img.src = src;
    });
  return (async () => {
    for (let i = 0; i < retries; i++) {
      const img = await tryOnce();
      if (img) return img;
      if (i + 1 < retries) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
    return null;
  })();
}

/** 静的アセット（dashboard/public/rpg/npcs・portraits）の読み込み結果 */
export interface StaticNpcAssets {
  sprite: HTMLImageElement | null;
  portrait: HTMLImageElement | null;
}

export async function loadStaticNpc(key: string): Promise<StaticNpcAssets> {
  if (!/^[a-z0-9_]+$/i.test(key)) return { sprite: null, portrait: null };
  const [sprite, portrait] = await Promise.all([
    loadImage(`/rpg/npcs/${key}.png`),
    loadImage(`/rpg/portraits/${key}.png`),
  ]);
  return { sprite, portrait };
}

/**
 * 管理者カスタムと静的 PNG の優先順位を解決する。
 * - custom.sprite や custom.look がある場合は管理者の変更を優先
 * - 未変更、または name / portrait のみ変更の場合は静的 PNG を補完
 */
export function mergeStaticNpc(
  custom: CustomChar | null | undefined,
  staticNpc: StaticNpcAssets | null | undefined
): CustomChar | null {
  if (custom?.sprite || custom?.look) return custom;
  if (staticNpc?.sprite || staticNpc?.portrait) {
    return {
      ...(custom ?? {}),
      sprite: staticNpc.sprite ?? null,
      layout: 'sheet',
      portrait: custom?.portrait ?? staticNpc.portrait ?? null,
    };
  }
  return custom ?? null;
}

export async function loadCustomChar(c: RpgCharacter | null | undefined): Promise<CustomChar | null> {
  if (!c) return null;
  const [sprite, portrait] = await Promise.all([c.sprite ? loadImage(c.sprite) : null, c.portrait ? loadImage(c.portrait) : null]);
  return { look: (c.look as Look) ?? null, name: c.name ?? null, sprite, layout: c.sprite_layout ?? 'sheet', portrait };
}

export async function loadCustomChars(map: Record<string, RpgCharacter> | null | undefined): Promise<Record<string, CustomChar>> {
  const out: Record<string, CustomChar> = {};
  if (!map) return out;
  await Promise.all(
    Object.entries(map).map(async ([k, v]) => {
      const c = await loadCustomChar(v);
      if (c) out[k] = c;
    })
  );
  return out;
}

function crop(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(sw));
  cv.height = Math.max(1, Math.round(sh));
  const c = cv.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv;
}

const ALPHA_THRESHOLD = 16;

export interface SpriteBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 複数フレーム全体で不透明（alpha >= threshold）な画素の和集合範囲を返す。
 * 歩行アニメのコマ間で同じ範囲を切り抜くことで、上下左右のがたつきや足元ずれを防ぐ。
 */
export function unionOpaqueBounds(frames: HTMLCanvasElement[], alphaThreshold = ALPHA_THRESHOLD): SpriteBounds | null {
  if (!frames.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (const cv of frames) {
    let data: Uint8ClampedArray;
    try {
      const ctx = cv.getContext('2d');
      if (!ctx || typeof ctx.getImageData !== 'function') return null;
      data = ctx.getImageData(0, 0, cv.width, cv.height).data;
    } catch {
      return null;
    }
    const w = cv.width;
    const h = cv.height;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] >= alphaThreshold) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function trimCanvas(src: HTMLCanvasElement, b: SpriteBounds): HTMLCanvasElement {
  if (b.x === 0 && b.y === 0 && b.w === src.width && b.h === src.height) return src;
  const cv = document.createElement('canvas');
  cv.width = b.w;
  cv.height = b.h;
  const c = cv.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return cv;
}

/** 顔画像を正方形に切り出す（横長・縦長でも真ん中を使う） */
function squarePortrait(img: HTMLImageElement): HTMLCanvasElement {
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  return crop(img, (img.naturalWidth - s) / 2, 0, s, s);
}

/**
 * キャラの絵を作る。
 * 画像があればそれを切り分け、無ければ見た目（look）から自動でドット絵を作る。
 */
export function buildCustomSprite(c: CustomChar, fallback: Look): Sprite {
  const look: Look = { ...fallback, ...(c.look ?? {}) };
  let out: Sprite;
  if (c.sprite && c.sprite.naturalWidth > 0) {
    const img = c.sprite;
    out = [];
    if (c.layout === 'single') {
      const raw = crop(img, 0, 0, img.naturalWidth, img.naturalHeight);
      const bounds = unionOpaqueBounds([raw]);
      const f = bounds ? trimCanvas(raw, bounds) : raw;
      for (let d = 0; d < 4; d++) out.push([f, f, f]);
    } else {
      // 横3×縦4（RPGツクール形式）: 行は 下・左・右・上、列は 歩き1・立ち・歩き2
      const fw = img.naturalWidth / 3;
      const fh = img.naturalHeight / 4;
      const rows: HTMLCanvasElement[][] = [];
      for (let d = 0; d < 4; d++) rows.push([1, 0, 2].map((col) => crop(img, col * fw, d * fh, fw, fh)));
      const bounds = unionOpaqueBounds(rows.flat());
      for (const row of rows) out.push(bounds ? row.map((cv) => trimCanvas(cv, bounds)) : row);
    }
    out.custom = true;
  } else {
    out = buildPerson(look);
  }
  if (c.portrait && c.portrait.naturalWidth > 0) out.portrait = squarePortrait(c.portrait);
  else if (!out.portrait) {
    // 歩くキャラの画像だけのとき: トリミング済みの下向き立ち絵の上の方を使う
    if (out.custom) {
      const f = out[0][0];
      const s = Math.min(f.width, f.height);
      const cv = document.createElement('canvas');
      cv.width = s;
      cv.height = s;
      cv.getContext('2d')!.drawImage(f, (f.width - s) / 2, 0, s, s, 0, 0, s, s);
      out.portrait = cv;
    } else out.portrait = buildPortrait(look);
  }
  return out;
}

/** フィールドに描く大きさ（自動のドット絵は 32x48。画像は 縦横比のまま、最大 48x48 に揃える） */
export function spriteDrawSize(frame: HTMLCanvasElement, custom: boolean | undefined) {
  if (!custom) return { w: 32, h: 48, smooth: false };
  const s = Math.min(48 / Math.max(1, frame.width), 48 / Math.max(1, frame.height));
  // 小さいドット絵は整数倍にしてにじませない（大きく縮む場合は比率を優先）
  const k = s >= 1 && Math.floor(s) / s >= 0.85 ? Math.floor(s) : s;
  return {
    w: Math.max(1, Math.round(frame.width * k)),
    h: Math.max(1, Math.round(frame.height * k)),
    smooth: s < 1 || frame.width > 96,
  };
}

const LARGE_MONSTER_KEYS = new Set(['golem', 'guardian', 'nox']);

/** フィールド上のモンスター描画サイズ（解像度非依存） */
export function calcFieldMonsterSize(spriteKey: string, imgW: number, imgH: number) {
  const target = LARGE_MONSTER_KEYS.has(spriteKey) ? 72 : 64;
  const scale = target / Math.max(1, imgW);
  return { w: Math.round(imgW * scale), h: Math.round(imgH * scale), smooth: imgW > target };
}

/** 戦闘中の敵描画サイズ（解像度非依存） */
export function calcBattleEnemySize(opts: {
  isChar: boolean;
  spriteKey: string;
  enemyCount: number;
  imgW: number;
  imgH: number;
}) {
  if (opts.isChar) {
    const scale = Math.min(112 / Math.max(1, opts.imgW), 144 / Math.max(1, opts.imgH));
    return { w: Math.round(opts.imgW * scale), h: Math.round(opts.imgH * scale), smooth: opts.imgW > 48 };
  }
  const target = LARGE_MONSTER_KEYS.has(opts.spriteKey) ? 154 : opts.enemyCount >= 3 ? 109 : 128;
  const scale = target / Math.max(1, opts.imgW);
  return { w: Math.round(opts.imgW * scale), h: Math.round(opts.imgH * scale), smooth: opts.imgW > 48 };
}
