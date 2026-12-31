import { describe, expect, it } from 'vitest';
import {
  calcBattleEnemySize,
  calcFieldMonsterSize,
  mergeStaticNpc,
  spriteDrawSize,
  unionOpaqueBounds,
  type CustomChar,
  type StaticNpcAssets,
} from './custom';

const fakeImg = (w: number, h: number) => ({ width: w, height: h, naturalWidth: w, naturalHeight: h }) as HTMLImageElement;
const fakeCanvas = (w: number, h: number) => ({ width: w, height: h }) as HTMLCanvasElement;

function fakeRgbaCanvas(w: number, h: number, pixels: Array<{ x: number; y: number; a: number }>): HTMLCanvasElement {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const p of pixels) {
    const i = (p.y * w + p.x) * 4;
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = p.a;
  }
  return {
    width: w,
    height: h,
    getContext: () => ({
      getImageData: () => ({ data }),
    }),
  } as unknown as HTMLCanvasElement;
}

describe('mergeStaticNpc', () => {
  const staticNpc: StaticNpcAssets = {
    sprite: fakeImg(288, 512),
    portrait: fakeImg(192, 192),
  };

  it('未変更時は静的 PNG をそのまま使う', () => {
    expect(mergeStaticNpc(null, staticNpc)).toEqual({
      sprite: staticNpc.sprite,
      layout: 'sheet',
      portrait: staticNpc.portrait,
    });
  });

  it('名前のみ変更時は名前を保ちつつ静的 PNG を補完する', () => {
    const custom: CustomChar = { name: '新しいリオ' };
    expect(mergeStaticNpc(custom, staticNpc)).toEqual({
      name: '新しいリオ',
      sprite: staticNpc.sprite,
      layout: 'sheet',
      portrait: staticNpc.portrait,
    });
  });

  it('portrait のみ変更時はカスタム顔画像を優先しつつ歩行 PNG を補完する', () => {
    const customPortrait = fakeImg(128, 128);
    const custom: CustomChar = { portrait: customPortrait };
    expect(mergeStaticNpc(custom, staticNpc)).toEqual({
      sprite: staticNpc.sprite,
      layout: 'sheet',
      portrait: customPortrait,
    });
  });

  it('custom.sprite がある場合は管理者の画像を優先する', () => {
    const custom: CustomChar = { sprite: fakeImg(96, 128), layout: 'single' };
    expect(mergeStaticNpc(custom, staticNpc)).toBe(custom);
  });

  it('custom.look がある場合は管理者の色・見た目変更を優先する', () => {
    const custom: CustomChar = { look: { hair: '#111111', style: 'short', robe: '#222222' } };
    expect(mergeStaticNpc(custom, staticNpc)).toBe(custom);
  });

  it('静的画像が無い場合は custom をそのまま返す', () => {
    const custom: CustomChar = { name: 'テスト' };
    expect(mergeStaticNpc(custom, { sprite: null, portrait: null })).toBe(custom);
    expect(mergeStaticNpc(null, { sprite: null, portrait: null })).toBeNull();
  });
});

describe('spriteDrawSize', () => {
  it('従来の自動生成ドット絵（16x24）は 32x48 でにじませない', () => {
    expect(spriteDrawSize(fakeCanvas(16, 24), false)).toEqual({ w: 32, h: 48, smooth: false });
  });

  it('カスタム PNG（96x128）は 36x48 に縮小し smooth: true にする', () => {
    expect(spriteDrawSize(fakeCanvas(96, 128), true)).toEqual({ w: 36, h: 48, smooth: true });
  });

  it('静的NPC・デフォルト・各種カスタムプレイヤーの高さが 44〜48px に揃う', () => {
    const cases: Array<{ label: string; w: number; h: number; custom: boolean; expected: { w: number; h: number; smooth: boolean } }> = [
      { label: 'デフォルト自動生成 16x24', w: 16, h: 24, custom: false, expected: { w: 32, h: 48, smooth: false } },
      { label: 'カスタム 16x24', w: 16, h: 24, custom: true, expected: { w: 32, h: 48, smooth: false } },
      { label: 'トリミング済み小 14x22', w: 14, h: 22, custom: true, expected: { w: 28, h: 44, smooth: false } },
      { label: '小ドット 24x32', w: 24, h: 32, custom: true, expected: { w: 36, h: 48, smooth: false } },
      { label: '小ドット正方形 32x32', w: 32, h: 32, custom: true, expected: { w: 48, h: 48, smooth: false } },
      { label: '32x48 シート', w: 32, h: 48, custom: true, expected: { w: 32, h: 48, smooth: false } },
      { label: '正方形 48x48', w: 48, h: 48, custom: true, expected: { w: 48, h: 48, smooth: false } },
      { label: '静的NPC 生 96x128', w: 96, h: 128, custom: true, expected: { w: 36, h: 48, smooth: true } },
      { label: '静的NPC musician トリミング後 88x119', w: 88, h: 119, custom: true, expected: { w: 35, h: 48, smooth: true } },
      { label: '高解像度正方形 128x128', w: 128, h: 128, custom: true, expected: { w: 48, h: 48, smooth: true } },
      { label: '高解像度縦長 120x176', w: 120, h: 176, custom: true, expected: { w: 33, h: 48, smooth: true } },
    ];
    for (const c of cases) {
      const actual = spriteDrawSize(fakeCanvas(c.w, c.h), c.custom);
      expect(actual, c.label).toEqual(c.expected);
      expect(actual.h, `${c.label} height`).toBeGreaterThanOrEqual(44);
      expect(actual.h, `${c.label} height`).toBeLessThanOrEqual(48);
    }
  });
});

describe('unionOpaqueBounds', () => {
  it('複数フレームの不透明画素の和集合を返す', () => {
    const f1 = fakeRgbaCanvas(10, 10, [
      { x: 2, y: 3, a: 255 },
      { x: 5, y: 7, a: 255 },
    ]);
    const f2 = fakeRgbaCanvas(10, 10, [
      { x: 1, y: 4, a: 200 },
      { x: 7, y: 8, a: 16 },
    ]);
    expect(unionOpaqueBounds([f1, f2])).toEqual({ x: 1, y: 3, w: 7, h: 6 });
  });

  it('alpha がしきい値未満の薄いゴミピクセルは無視する', () => {
    const cv = fakeRgbaCanvas(8, 8, [
      { x: 0, y: 0, a: 15 },
      { x: 3, y: 2, a: 16 },
      { x: 5, y: 6, a: 255 },
      { x: 7, y: 7, a: 10 },
    ]);
    expect(unionOpaqueBounds([cv])).toEqual({ x: 3, y: 2, w: 3, h: 5 });
  });

  it('余白のない完全不透明画像は元サイズそのままの範囲を返す', () => {
    const pixels: Array<{ x: number; y: number; a: number }> = [];
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 3; x++) pixels.push({ x, y, a: 255 });
    }
    expect(unionOpaqueBounds([fakeRgbaCanvas(3, 4, pixels)])).toEqual({ x: 0, y: 0, w: 3, h: 4 });
  });

  it('全透過・空配列・getContext null・例外発生時は安全に null を返す', () => {
    expect(unionOpaqueBounds([])).toBeNull();
    expect(unionOpaqueBounds([fakeRgbaCanvas(4, 4, [{ x: 1, y: 1, a: 15 }])])).toBeNull();
    const noCtx = { width: 4, height: 4, getContext: () => null } as unknown as HTMLCanvasElement;
    expect(unionOpaqueBounds([noCtx])).toBeNull();
    const throwing = {
      width: 4,
      height: 4,
      getContext: () => ({
        getImageData: () => {
          throw new Error('SecurityError');
        },
      }),
    } as unknown as HTMLCanvasElement;
    expect(unionOpaqueBounds([throwing])).toBeNull();
  });
});

describe('calcFieldMonsterSize / calcBattleEnemySize', () => {
  it('フィールド上の通常・大型モンスターは解像度非依存で揃う', () => {
    expect(calcFieldMonsterSize('slime', 32, 32)).toEqual({ w: 64, h: 64, smooth: false });
    expect(calcFieldMonsterSize('slime', 128, 128)).toEqual({ w: 64, h: 64, smooth: true });
    expect(calcFieldMonsterSize('golem', 48, 48)).toEqual({ w: 72, h: 72, smooth: false });
    expect(calcFieldMonsterSize('golem', 192, 192)).toEqual({ w: 72, h: 72, smooth: true });
  });

  it('戦闘中の通常・複数体・大型ボス・PvP/コロシアムキャラのサイズ計算', () => {
    expect(calcBattleEnemySize({ isChar: false, spriteKey: 'slime', enemyCount: 1, imgW: 32, imgH: 32 })).toEqual({
      w: 128,
      h: 128,
      smooth: false,
    });
    expect(calcBattleEnemySize({ isChar: false, spriteKey: 'slime', enemyCount: 1, imgW: 128, imgH: 128 })).toEqual({
      w: 128,
      h: 128,
      smooth: true,
    });
    expect(calcBattleEnemySize({ isChar: false, spriteKey: 'slime', enemyCount: 3, imgW: 128, imgH: 128 })).toEqual({
      w: 109,
      h: 109,
      smooth: true,
    });
    expect(calcBattleEnemySize({ isChar: false, spriteKey: 'nox', enemyCount: 1, imgW: 192, imgH: 192 })).toEqual({
      w: 154,
      h: 154,
      smooth: true,
    });
    expect(calcBattleEnemySize({ isChar: true, spriteKey: 'nox', enemyCount: 1, imgW: 16, imgH: 24 })).toEqual({
      w: 96,
      h: 144,
      smooth: false,
    });
    expect(calcBattleEnemySize({ isChar: true, spriteKey: 'nox', enemyCount: 1, imgW: 96, imgH: 128 })).toEqual({
      w: 108,
      h: 144,
      smooth: true,
    });
  });
});
