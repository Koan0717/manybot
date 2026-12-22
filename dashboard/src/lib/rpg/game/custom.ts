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

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 3000);
    const img = new Image();
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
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
      const f = crop(img, 0, 0, img.naturalWidth, img.naturalHeight);
      for (let d = 0; d < 4; d++) out.push([f, f, f]);
    } else {
      // 横3×縦4（RPGツクール形式）: 行は 下・左・右・上、列は 歩き1・立ち・歩き2
      const fw = img.naturalWidth / 3;
      const fh = img.naturalHeight / 4;
      for (let d = 0; d < 4; d++) out.push([1, 0, 2].map((col) => crop(img, col * fw, d * fh, fw, fh)));
    }
    out.custom = true;
  } else {
    out = buildPerson(look);
  }
  if (c.portrait && c.portrait.naturalWidth > 0) out.portrait = squarePortrait(c.portrait);
  else if (!out.portrait) {
    // 歩くキャラの画像だけのとき: 1枚絵なら顔にも使う。キャラチップなら下向きの立ち絵の上の方
    if (c.layout === 'single' && c.sprite) out.portrait = squarePortrait(c.sprite);
    else if (out.custom) {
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

/** フィールドに描く大きさ（自動のドット絵は 32x48。画像は 縦横比のまま、最大 48x64） */
export function spriteDrawSize(frame: HTMLCanvasElement, custom: boolean | undefined) {
  if (!custom) return { w: 32, h: 48, smooth: false };
  const s = Math.min(48 / frame.width, 64 / frame.height);
  // 小さいドット絵は整数倍にしてにじませない
  const k = s >= 1 ? Math.floor(s) : s;
  return { w: Math.round(frame.width * k), h: Math.round(frame.height * k), smooth: frame.width > 96 };
}
