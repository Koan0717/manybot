import { describe, expect, it } from 'vitest';
import {
  calcBattleEnemySize,
  calcFieldMonsterSize,
  mergeStaticNpc,
  spriteDrawSize,
  type CustomChar,
  type StaticNpcAssets,
} from './custom';

const fakeImg = (w: number, h: number) => ({ width: w, height: h, naturalWidth: w, naturalHeight: h }) as HTMLImageElement;
const fakeCanvas = (w: number, h: number) => ({ width: w, height: h }) as HTMLCanvasElement;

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

  it('カスタム PNG（96x128）は 48x64 に縮小し smooth: true にする', () => {
    expect(spriteDrawSize(fakeCanvas(96, 128), true)).toEqual({ w: 48, h: 64, smooth: true });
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
