import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TILE_INFO } from './game/art';
import { templateRows } from './game/chars';
import { ENEMIES, EQUIPS, ITEMS, SPELLS, ATTRS } from './game/data';
import { BUILDING_SPRITES, MAP_BACKGROUNDS, calcBuildingDrawRect } from './game/mapRender';
import { MAPS, LOOKS, respawnPoint } from './game/maps';
import {
  DEFAULT_RPG_SETTINGS,
  RPG_IMAGE_MAX_CHARS,
  RPG_NPC_CHARACTERS,
  hasReachedMilestone,
  isRpgImage,
  normalizeRpgSettings,
  sanitizeRpgCharacter,
  SELECTABLE_RPG_ATTRS, sanitizeRpgSave,
  type RpgSave,
} from './shared';

const walkable = (m: (typeof MAPS)[string], x: number, y: number) => {
  const ch = m.tiles[y]?.[x];
  return ch !== undefined && !TILE_INFO[ch]?.solid;
};

/** (sx,sy) から歩いて行けるマス（宝箱・NPC はふさぐ。ワープのマスは入れる） */
function reachable(m: (typeof MAPS)[string], sx: number, sy: number) {
  const blocked = new Set([...m.chests.map((c) => `${c.x},${c.y}`), ...m.npcs.map((n) => `${n.x},${n.y}`)]);
  const seen = new Set<string>([`${sx},${sy}`]);
  const q: [number, number][] = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      const k = `${nx},${ny}`;
      if (seen.has(k) || blocked.has(k) || !walkable(m, nx, ny)) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return seen;
}
const adjacentTo = (set: Set<string>, x: number, y: number) =>
  [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(([dx, dy]) => set.has(`${x + dx},${y + dy}`));

describe('RPG のマップ', () => {
  for (const m of Object.values(MAPS)) {
    describe(m.id, () => {
      it('行の長さがそろっていて、知らない文字が無い', () => {
        const w = m.tiles[0].length;
        m.tiles.forEach((row, y) => {
          expect(row.length, `${m.id} の ${y} 行目`).toBe(w);
          for (const ch of row) expect(TILE_INFO[ch], `${m.id} の文字 "${ch}"`).toBeDefined();
        });
      });

      it('ワープ先が歩けるマスで、ワープ自体も入れる', () => {
        for (const w of m.warps) {
          const to = MAPS[w.to];
          expect(to, `${m.id} → ${w.to}`).toBeDefined();
          expect(walkable(to, w.tx, w.ty), `${m.id} → ${w.to} (${w.tx},${w.ty})`).toBe(true);
          expect(walkable(m, w.x, w.y), `${m.id} のワープ (${w.x},${w.y})`).toBe(true);
        }
      });

      it('NPC・宝箱が床の上にあり、入口から話しかけ・開けられる', () => {
        const entries = Object.values(MAPS).flatMap((o) => o.warps.filter((w) => w.to === m.id).map((w) => [w.tx, w.ty] as const));
        if (m.id === 'gate') entries.push([11, 15]);
        expect(entries.length).toBeGreaterThan(0);
        const area = new Set<string>();
        for (const [x, y] of entries) reachable(m, x, y).forEach((k) => area.add(k));
        for (const n of m.npcs) {
          expect(walkable(m, n.x, n.y), `${m.id} の ${n.id}`).toBe(true);
          if (typeof n.look === 'string') expect(LOOKS[n.look], n.id).toBeDefined();
          // カウンター越しに話す相手（店員など）は、カウンターの向こうから届けばよい
          const reach =
            adjacentTo(area, n.x, n.y) ||
            [
              [0, 2],
              [0, -2],
              [2, 0],
              [-2, 0],
            ].some(([dx, dy]) => area.has(`${n.x + dx},${n.y + dy}`) && ['C', 't'].includes(m.tiles[n.y + dy / 2]?.[n.x + dx / 2]));
          expect(reach, `${m.id} の ${n.id} に話しかけられない`).toBe(true);
        }
        for (const c of m.chests) {
          expect(walkable(m, c.x, c.y), `${m.id} の宝箱 ${c.id}`).toBe(true);
          expect(adjacentTo(area, c.x, c.y), `${m.id} の宝箱 ${c.id} に届かない`).toBe(true);
          if (c.item) expect(ITEMS[c.item]).toBeDefined();
          if (c.equip) expect(EQUIPS[c.equip]).toBeDefined();
        }
        for (const w of m.warps) expect(adjacentTo(area, w.x, w.y) || area.has(`${w.x},${w.y}`), `${m.id} のワープ (${w.x},${w.y})`).toBe(true);
      });

      it('出てくる敵が定義されている', () => {
        for (const g of m.encounter?.groups ?? []) for (const e of g) expect(ENEMIES[e], e).toBeDefined();
      });
    });
  }

  it('倒れたときの戻り先が歩けるマス', () => {
    for (const chapter of [0, 1, 3]) {
      const p = respawnPoint({ chapter } as RpgSave);
      expect(walkable(MAPS[p.map], p.x, p.y)).toBe(true);
    }
  });

  it('属性ごとの魔法がすべて定義されている', () => {
    for (const a of Object.values(ATTRS)) for (const s of a.spells) expect(SPELLS[s.id], s.id).toBeDefined();
  });

  it('第0章から学院正門前の4方向（試験の迷宮・蒼霧の森・門前町・古の迷宮）へ往復できる', () => {
    const ch0 = { chapter: 0, flags: [] as string[] } as RpgSave;
    const southWarp = MAPS.gate.warps.find((w) => w.x === 11 && w.y === 17);
    expect(southWarp?.to).toBe('town');
    expect(southWarp?.block?.(ch0) ?? null).toBeNull();
    const eastWarp = MAPS.gate.warps.find((w) => w.x === 23 && w.y === 10);
    expect(eastWarp?.to).toBe('outer_forest');
    expect(eastWarp?.block?.(ch0) ?? null).toBeNull();

    const links: [string, string][] = [
      ['gate', 'exam'],
      ['exam', 'gate'],
      ['gate', 'town'],
      ['town', 'gate'],
      ['gate', 'outer_forest'],
      ['outer_forest', 'gate'],
      ['town', 'inn'],
      ['inn', 'town'],
      ['town', 'town_shop'],
      ['town_shop', 'town'],
      ['town', 'guild'],
      ['guild', 'town'],
      ['town', 'forge'],
      ['forge', 'town'],
      ['town', 'outer_forest'],
      ['outer_forest', 'town'],
      ['town', 'abyss_dungeon'],
      ['abyss_dungeon', 'town'],
    ];
    for (const [from, to] of links) {
      expect(MAPS[from].warps.some((w) => w.to === to), `${from} → ${to}`).toBe(true);
    }
    expect(MAPS.guild.npcs.some((n) => n.id === 'guild_clerk')).toBe(true);
    expect(MAPS.forge.npcs.some((n) => n.id === 'forge_master')).toBe(true);
    expect(MAPS.abyss_dungeon.npcs.some((n) => n.id === 'labyrinth_keeper')).toBe(true);
    expect(MAPS.gate.signs.some((s) => s.id === 'gate_south')).toBe(true);
    expect(MAPS.town.signs.some((s) => s.id === 'town_sign')).toBe(true);
  });

  it('MAP_BACKGROUNDS の画像ファイルが存在し、対象マップが定義されている', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const [mapId, src] of Object.entries(MAP_BACKGROUNDS)) {
      expect(MAPS[mapId], mapId).toBeDefined();
      const imgPath = path.join(publicDir, src.replace(/^\/+/, ''));
      expect(fs.existsSync(imgPath), `${mapId}: ${src}`).toBe(true);
    }
  });

  it('建物スプライト配置が画像ファイル・マップ範囲・入口ワープ・扉位置計算と整合している', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const [mapId, list] of Object.entries(BUILDING_SPRITES)) {
      const m = MAPS[mapId];
      expect(m, mapId).toBeDefined();
      const mapW = m.tiles[0].length;
      const mapH = m.tiles.length;
      for (const b of list) {
        const imgPath = path.join(publicDir, b.src.replace(/^\/+/, ''));
        expect(fs.existsSync(imgPath), `${mapId}: ${b.src}`).toBe(true);
        expect(b.x, b.src).toBeGreaterThanOrEqual(0);
        expect(b.y, b.src).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, b.src).toBeLessThanOrEqual(mapW);
        expect(b.y + b.h, b.src).toBeLessThanOrEqual(mapH);
        const doorY = b.y + b.h - 1;
        const doorCandidates = [Math.floor(b.doorX), Math.floor(b.doorX - 0.1)];
        const hasWarp = m.warps.some((w) => w.y === doorY && doorCandidates.includes(w.x));
        expect(hasWarp, `${mapId}: ${b.src} door (${b.doorX}, ${doorY})`).toBe(true);

        const rect = calcBuildingDrawRect(b, 320, 320, 32);
        const renderedDoorX = rect.dx + rect.dw * b.doorRatio;
        expect(Math.abs(renderedDoorX - b.doorX * 32), b.src).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('RPG の設定・セーブデータ', () => {
  it('VCポイントの設定項目の初期値と範囲', () => {
    const s = normalizeRpgSettings({ points_per_level: 999, realloc_cost: -5, stat_gain: { hp: 0, atk: 99 } });
    expect(s.points_per_level).toBe(20);
    expect(s.realloc_cost).toBe(0);
    expect(s.stat_gain).toEqual({ hp: 1, atk: 10, mag: 1, def: 1 });
    expect(normalizeRpgSettings({}).stat_gain).toEqual({ hp: 5, atk: 1, mag: 1, def: 1 });
    expect(normalizeRpgSettings({}).points_per_level).toBe(3);
    expect(normalizeRpgSettings({}).realloc_cost).toBe(1000);
  });
  it('古いセーブは挑戦度 0', () => {
    const s = sanitizeRpgSave({ attr: 'fire' })!;
    expect(s.challenge).toBe(0);
    expect(s.streak).toBe(0);
    expect(sanitizeRpgSave({ attr: 'fire', challenge: 99 })!.challenge).toBe(5);
  });
  it('設定の足りない値は既定値で埋め、範囲外は丸める', () => {
    const s = normalizeRpgSettings({ is_enabled: true, exp_rate: 99999, rewards: { exam_pass: -5, tower_clear: '200' }, difficulty: 'nightmare' });
    expect(s.is_enabled).toBe(true);
    expect(s.exp_rate).toBe(1000);
    expect(s.rewards.exam_pass).toBe(0);
    expect(s.rewards.tower_clear).toBe(200);
    expect(s.rewards.forest_clear).toBe(DEFAULT_RPG_SETTINGS.rewards.forest_clear);
    expect(s.difficulty).toBe('normal');
    expect(s.enemy_rate).toBe(100);
    expect(normalizeRpgSettings({ enemy_rate: 10 }).enemy_rate).toBe(30);
    expect(normalizeRpgSettings({ enemy_rate: 999 }).enemy_rate).toBe(300);
    expect(normalizeRpgSettings({ enemy_rate: 85 }).enemy_rate).toBe(85);
    expect(s.title).toBe('ELYSIA');
    expect(s.endgame_labyrinth_enabled).toBe(true);
    expect(s.endgame_guild_enabled).toBe(true);
    expect(s.endgame_forge_enabled).toBe(true);

    const custom = normalizeRpgSettings({
      endgame_labyrinth_enabled: false,
      endgame_guild_enabled: false,
      endgame_forge_enabled: true,
      legendary_overrides: {
        leg_star_blade: {
          enabled: false,
          cost_currency: -10,
          materials: [{ item_id: 'enhance_crystal', qty: 2 }, { item_id: 'bad id!', qty: 1 }],
          condition_note: 'テスト条件',
          required_item_id: 'relic_core',
        },
        'invalid!': { enabled: false },
      },
    });
    expect(custom.endgame_labyrinth_enabled).toBe(false);
    expect(custom.endgame_guild_enabled).toBe(false);
    expect(custom.endgame_forge_enabled).toBe(true);
    expect(custom.legendary_overrides['invalid!']).toBeUndefined();
    expect(custom.legendary_overrides.leg_star_blade).toMatchObject({
      enabled: false,
      cost_currency: 0,
      materials: [{ item_id: 'enhance_crystal', qty: 2 }],
      condition_note: 'テスト条件',
      required_item_id: 'relic_core',
    });
  });

  it('おかしなセーブデータは弾くか丸める', () => {
    expect(sanitizeRpgSave(null)).toBeNull();
    expect(sanitizeRpgSave({ attr: 'unknown_attr' })).toBeNull();
    expect(SELECTABLE_RPG_ATTRS).toEqual(['light', 'fire', 'ice', 'thunder', 'wind', 'earth', 'dark', 'colorless', 'fairy']);
    for (const a of SELECTABLE_RPG_ATTRS) {
      expect(sanitizeRpgSave({ attr: a })?.attr).toBe(a);
      expect(ATTRS[a]).toBeDefined();
    }
    const s = sanitizeRpgSave({
      attr: 'fire',
      lv: 999,
      gold: -10,
      items: { potion: 500, 'bad key!': 3, ether: 0 },
      flags: ['exam_pass', 'exam_pass', 'DROP TABLE', 12],
      bonds: { rio: 9, mina: 2 },
      chapter: 7,
      name: '  ',
    })!;
    expect(s.lv).toBe(200);
    expect(s.gold).toBe(0);
    expect(s.items).toEqual({ potion: 99 });
    expect(s.flags).toEqual(['exam_pass']);
    expect(s.bonds).toEqual({ rio: 3, mina: 2, seira: 0 });
    expect(s.chapter).toBe(3);
    expect(s.name).toBe('新入生');
  });

  it('節目の達成はフラグと絆で判定する', () => {
    const s = sanitizeRpgSave({ attr: 'water', flags: ['exam_pass'], bonds: { rio: 3, mina: 3, seira: 2 } })!;
    expect(hasReachedMilestone(s, 'exam_pass')).toBe(true);
    expect(hasReachedMilestone(s, 'forest_clear')).toBe(false);
    expect(hasReachedMilestone(s, 'bonds_max')).toBe(false);
    s.bonds.seira = 3;
    expect(hasReachedMilestone(s, 'bonds_max')).toBe(true);
  });
});

describe('RPG のキャラの見た目', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';

  it('正しい上書きは残し、おかしな値は捨てる', () => {
    const c = sanitizeRpgCharacter(
      {
        look: { hair: '#ff0000', robe: '#123', style: 'mohawk', eye: 'red', glasses: 'yes', hat: '#abcdef' },
        sprite: png,
        sprite_layout: 'weird',
        portrait: 'javascript:alert(1)',
        name: '  先生\n  ',
      },
      { allowName: true }
    )!;
    expect(c.look).toEqual({ hair: '#ff0000', robe: '#123', style: 'short', hat: '#abcdef' });
    expect(c.sprite).toBe(png);
    expect(c.sprite_layout).toBe('sheet');
    expect(c.portrait).toBeUndefined();
    expect(c.name).toBe('先生');
  });

  it('プレイヤーは名前を変えられず、空なら null', () => {
    expect(sanitizeRpgCharacter({ name: 'なまえ' })).toBeNull();
    expect(sanitizeRpgCharacter({ look: { hair: '#fff' } })).toBeNull();
    expect(sanitizeRpgCharacter(null)).toBeNull();
  });

  it('大きすぎる画像・画像以外は受け付けない', () => {
    expect(isRpgImage('data:image/png;base64,' + 'A'.repeat(RPG_IMAGE_MAX_CHARS))).toBe(false);
    expect(isRpgImage('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isRpgImage('data:image/png;base64,AA"><script>')).toBe(false);
    expect(isRpgImage(png)).toBe(true);
  });

  it('変えられる NPC はすべて見た目が定義されている', () => {
    for (const c of RPG_NPC_CHARACTERS) expect(LOOKS[c.key], c.key).toBeDefined();
  });

  it('キャラの型紙はどの行も16文字', () => {
    for (const g of templateRows()) for (const row of g) expect(row.length).toBe(16);
  });
});

describe('素材集めの設定', () => {
  it('既定値と範囲', () => {
    const d = normalizeRpgSettings({});
    expect(d.drop_daily_limit).toBe(30);
    expect(d.gather_cooldown_min).toBe(60);
    const s = normalizeRpgSettings({ drop_daily_limit: 999, gather_cooldown_min: 1 });
    expect(s.drop_daily_limit).toBe(200);
    expect(s.gather_cooldown_min).toBe(5);
    expect(normalizeRpgSettings({ drop_daily_limit: -3, gather_cooldown_min: 99999 })).toMatchObject({ drop_daily_limit: 0, gather_cooldown_min: 1440 });
  });
});

describe('闘技場の設定', () => {
  it('同じ相手に1日に挑める回数: 既定 3、1〜20', () => {
    expect(normalizeRpgSettings({}).pvp_daily_per_opponent).toBe(3);
    expect(normalizeRpgSettings({ pvp_daily_per_opponent: 0 }).pvp_daily_per_opponent).toBe(1);
    expect(normalizeRpgSettings({ pvp_daily_per_opponent: 99 }).pvp_daily_per_opponent).toBe(20);
  });
});

describe('闘技場のマップ', () => {
  it('魔法訓練場の奥から入れて、受付がいる', () => {
    const arena = MAPS.arena;
    expect(arena).toBeTruthy();
    expect(arena.npcs.some((n) => n.id === 'arena_clerk')).toBe(true);
    expect(MAPS.training.warps.some((w) => w.to === 'arena')).toBe(true);
    expect(arena.warps.some((w) => w.to === 'training')).toBe(true);
    expect(arena.encounter).toBeUndefined();
  });
});

describe('RPG 静的ドット絵アセット', () => {
  it('RPG_NPC_CHARACTERS に arena_clerk が含まれる', () => {
    expect(RPG_NPC_CHARACTERS.some((c) => c.key === 'arena_clerk')).toBe(true);
  });

  it('dashboard/public/rpg/ に 53 枚の PNG アセットが配置されている', () => {
    const base = path.resolve(process.cwd(), 'public/rpg');
    const countPng = (dir: string) => fs.readdirSync(path.join(base, dir)).filter((f) => f.endsWith('.png')).length;
    expect(countPng('npcs')).toBe(18);
    expect(countPng('portraits')).toBe(18);
    expect(countPng('monsters')).toBe(13);
    expect(countPng('raids')).toBe(4);
    expect(fs.existsSync(path.join(base, 'npcs/arena_clerk.png'))).toBe(true);
    expect(fs.existsSync(path.join(base, 'portraits/arena_clerk.png'))).toBe(true);
  });
});
