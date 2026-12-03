/** ゲームの魔法の引き方（ストーリーの魔法・魔導書の魔法・消えた魔法） */
import { describe, expect, it } from 'vitest';
import { Game } from './engine';
import { SPELLS } from './data';

const frost = { id: 'srv_tome_frost', name: 'フロスト', mp: 5, kind: 'attack' as const, target: 'one' as const, power: 24, desc: '', color: '#9ad8ff' };
const fake = (spells: any[] = []) => ({ o: { profile: { spells } }, save: { attr: 'water', lv: 1, extra_spells: [] } });

describe('魔法の中身（spellDef）', () => {
  it('ストーリーの魔法・魔導書の魔法を引け、無い魔法は使えない扱い', () => {
    const g = fake([frost]);
    const def = (id: string) => (Game.prototype as any).spellDef.call(g, id);
    expect(def('fire')).toBe(SPELLS.fire);
    expect(def('srv_tome_frost')).toMatchObject({ name: 'フロスト', mp: 5 });
    expect(def('srv_gone')).toMatchObject({ mp: 999 });
  });
  it('spells() に魔導書の魔法が足される', () => {
    const g: any = fake([frost]);
    g.spellDef = (id: string) => (Game.prototype as any).spellDef.call(g, id);
    const ids = (Game.prototype as any).spells.call(g);
    expect(ids).toContain('srv_tome_frost');
    expect(ids).toContain('aqua');
  });
});
