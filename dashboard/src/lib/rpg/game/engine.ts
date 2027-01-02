import type { RpgAttr, RpgFriend, RpgMilestone, RpgSave, RpgSettings } from '../shared';
import { RPG_FRIENDS, CHAPTER_LABELS, SELECTABLE_RPG_ATTRS } from '../shared';
import { TILE, TILE_INFO, TileAtlas, Sprite, buildMonsters, buildObjects, buildPerson, buildTiles, makeCanvas, rng } from './art';
import {
  ATTRS,
  BOND_NAMES,
  DIFFICULTY_RATE,
  ENEMIES,
  EQUIPS,
  EnemyDef,
  FRIENDS,
  ITEMS,
  MAX_LEVEL,
  SPELLS,
  SpellDef,
  expToNext,
  knownSpells,
  statsAt,
} from './data';
import { Dir, LOOKS, MAPS, MapDef, NpcDef, respawnPoint } from './maps';
import { runNpc, runSign, runOpening } from './story';
import { BUILDING_SPRITES, MAP_BACKGROUNDS, calcBuildingDrawRect, getBuildingImageDebugStatus, getBuildingSpriteImage, getMapBackgroundImage, preloadBuildingSprites, renderMap, type RenderedMap } from './mapRender';
import {
  buildCustomSprite,
  calcBattleEnemySize,
  calcFieldMonsterSize,
  loadImage,
  loadStaticNpc,
  mergeStaticNpc,
  spriteDrawSize,
  type CustomChar,
  type StaticNpcAssets,
} from './custom';
import { buildBattleBg, buildNightCastle, BG_H } from './battleBg';
import type { RpgLearnedSpell, RpgProfileView } from '../server';
import { GATHER_POINTS, type RpgRecipe } from '../crafting';
import { RPG_STAT_KEYS, RPG_STAT_LABELS, allocTotal, type RpgAlloc } from '../stats';
import type { RpgPendingReward } from '../events';
import type { EquipSlot, RpgOwnedItem } from '../inventory';
import { BASE_ITEM_DEFS, RPG_RANK_LABELS, consumableSummary, isBattleOnlyEffect, isGearType, rankAtLeast, type RpgConsumableEffect, type RpgItemDef, type RpgRank } from '../items';
import {
  GEAR_ASCENSION_SPECS,
  GEAR_EXP_MATERIALS,
  MAX_GEAR_ASC,
  gearExpToNext,
  gearLevelCap,
  resolveGearLevelState,
  simulateGearLevelUp,
} from '../enchant';
import type { RpgShopListing } from '../shop';
import { PURCHASE_SHOP_IDS, SHOP_DEFS } from '../shops';
import { FACTION_DEFS, type FactionSkillSpec, type RpgFactionState } from '../factions';
import { PVP_BASE_LEVEL, type PvpEvent, type PvpFighterState, type PvpMode, type PvpMove, type PvpSide } from '../battle/pvp';
import type { PvpOverview, PvpView } from '../pvpServer';
import { STATUS_LABELS, type EndgameStatusType } from '../endgame';
import type { LabyrinthActionResult, LabyrinthView } from '../labyrinth';
import type { ExpeditionDuration, ExpeditionStrategy } from '../expedition';
import type { ExpeditionView } from '../expeditionServer';
import type { RaidStrategy } from '../raid';
import type { RaidView } from '../raidServer';
import { COLOSSEUM_RANKS, type ColosseumMatchResult } from '../colosseum';
import type { ColosseumView } from '../colosseumServer';
import type { ForgedLegendaryResult, LegendaryView } from '../legendaryServer';
import { MAX_CHALLENGE, challengeEnemyRate, challengeRewardRate, nextChallenge, enemyScales, levelEnemyScales } from '../difficulty';

// ───────────────────────── 定数 ─────────────────────────

export const W = 640;
export const H = 480;
const S = 2; // ドットの拡大率
const T = TILE * S; // 画面上の1タイル（32px）
const FONT = '"DotGothic16", "Hiragino Kaku Gothic ProN", "Noto Sans JP", monospace';
const WALK_MS = 165;
/** 戦闘画面の床の高さ（敵の足元） */
const FLOOR = 246;

const DIRS: Record<Dir, [number, number]> = { 0: [0, 1], 1: [-1, 0], 2: [1, 0], 3: [0, -1] };

export type Key = 'up' | 'down' | 'left' | 'right' | 'a' | 'b';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  settings: RpgSettings;
  currencyName: string;
  displayName: string;
  save: RpgSave | null;
  /** セーブ（サーバーへ）。成功したら true */
  onSave: (save: RpgSave) => Promise<boolean>;
  /** 画面非表示・離脱時の即時ローカル保存 */
  onAutoSaveLocal?: (save: RpgSave) => void;
  /** 節目の報酬を受け取る。表示する文（受け取れなかった・0 のときは null） */
  onMilestone: (key: RpgMilestone, save: RpgSave) => Promise<string | null>;
  /** セーブデータを消して最初から（許可されていないときは false） */
  onRestart: () => Promise<boolean>;
  /** 名前の入力（ゲームの外の入力欄を出す） */
  requestName: (defaultName: string) => Promise<string>;
  /** 自分のキャラ（プロフィールで設定） */
  avatar?: CustomChar | null;
  /** ダッシュボードで変えた NPC（キーは LOOKS のキー） */
  npcs?: Record<string, CustomChar>;
  /** VC ポイント（サーバーで計算したもの） */
  profile?: RpgProfileView | null;
  /** VC ポイントを振り分けて保存する。成功なら新しい profile、失敗なら表示する文 */
  onAllocate?: (alloc: RpgAlloc) => Promise<RpgProfileView | string>;
  /** 届いているイベント報酬（受け取る前） */
  pendingRewards?: RpgPendingReward[];
  /** イベント報酬を受け取る。成功なら表示する文と新しい profile、失敗なら表示する文 */
  onClaimRewards?: () => Promise<{ text: string; profile?: RpgProfileView } | string>;
  /** サーバー側の持ち物・ショップ（失敗は表示する文） */
  server?: RpgServerApi;
}

export interface RpgServerApi {
  inventory(): Promise<RpgOwnedItem[] | string>;
  equip(slot: EquipSlot, invId: string | null): Promise<RpgProfileView | string>;
  shop(): Promise<{ listings: RpgShopListing[]; balance: number; rank: RpgRank; faction?: RpgFactionState } | string>;
  buy(listingId: string): Promise<{ balance: number; item: RpgItemDef; paid?: number } | string>;
  /** サーバー側の消耗品を使う（2Dフィールド・戦闘） */
  useConsumable?(invId: string, opts?: { inBattle?: boolean; isBoss?: boolean }): Promise<{ item: RpgItemDef; effect: RpgConsumableEffect; remaining: number } | string>;
  /** 戦闘に勝ったときの素材（何が落ちるかはサーバーが決める） */
  drop?(enemies: string[]): Promise<{ items: { item_id: string; qty: number; name: string }[] } | string>;
  /** マップの採集ポイントで採る */
  gather?(pointId: string): Promise<{ item_id: string; qty: number; name: string } | string>;
  /** 工房のレシピ・自分の素材の数 */
  recipes?(): Promise<{ recipes: RpgRecipe[]; items: Record<string, RpgItemDef>; have: Record<string, number>; rank: RpgRank; balance: number } | string>;
  craft?(recipeId: string): Promise<{ item: RpgItemDef; qty: number; balance: number | null } | string>;
  /** 魔導書を使って魔法を覚える */
  learn?(invId: string): Promise<{ spell: RpgLearnedSpell; profile: RpgProfileView } | string>;
  /** 闘技場: 戦績・挑める相手・ランキング */
  pvp?(): Promise<PvpOverview | string>;
  /** 闘技場: 「挑戦を受けない」を切りかえる */
  pvpOptOut?(value: boolean): Promise<true | string>;
  /** 闘技場: 挑む */
  pvpStart?(opponentId: string, mode?: PvpMode): Promise<PvpView | string>;
  pvpRespond?(matchId: string, action: 'accept' | 'decline' | 'cancel'): Promise<PvpView | string>;
  pvpMatch?(matchId: string): Promise<PvpView | string>;
  /** 闘技場: 1ターン進める（勝敗はサーバーが計算） */
  pvpAct?(matchId: string, move: PvpMove): Promise<{ events: PvpEvent[]; view: PvpView } | string>;
  /** 無限迷宮: 現在状態の取得 */
  labyrinth?(): Promise<LabyrinthView | string>;
  /** 無限迷宮: アクション送信 */
  labyrinthAct?(body: Record<string, unknown>): Promise<LabyrinthActionResult | string>;
  /** 秘境探索 */
  expedition?(): Promise<ExpeditionView | string>;
  expeditionAct?(body: Record<string, unknown>): Promise<{ view: ExpeditionView; message: string } | string>;
  /** 討伐戦レイド */
  raid?(): Promise<RaidView | string>;
  raidAct?(body: Record<string, unknown>): Promise<{ view: RaidView; message?: string } | string>;
  /** コロシアム（手動対決） */
  colosseum?(): Promise<ColosseumView | string>;
  colosseumAct?(body: Record<string, unknown>): Promise<{ view: ColosseumView; match?: ColosseumMatchResult; promoted?: boolean; finished?: boolean; message: string } | string>;
  /** 精錬所（伝説武具） */
  legendary?(): Promise<LegendaryView | string>;
  legendaryAct?(body: Record<string, unknown>): Promise<{ view: LegendaryView; message: string; forged?: ForgedLegendaryResult } | string>;
  /** 装備レベルアップ */
  gearLevelUp?(
    invId: string,
    materials: Record<string, number>
  ): Promise<
    | {
        gear_lv: number;
        gear_exp: number;
        gear_asc: number;
        cap: number;
        prev_lv: number;
        gained_levels: number;
        added_exp: number;
        balance: number;
        profile: RpgProfileView;
        items: RpgOwnedItem[];
      }
    | string
  >;
  /** 装備限界突破 */
  gearAscend?(
    invId: string
  ): Promise<
    | {
        gear_lv: number;
        gear_exp: number;
        gear_asc: number;
        cap: number;
        prev_cap: number;
        balance: number;
        profile: RpgProfileView;
        items: RpgOwnedItem[];
      }
    | string
  >;
}

/** 手に入れた品物の使い道 */
function whereText(it: RpgItemDef): string {
  if (it.type === 'material') return '持ち物に入れました。購買の「工房」や強化工房で使えます。';
  if (it.type === 'tome') return '購買の「工房」の「魔導書を読む」で覚えられます。';
  if (it.type === 'consumable') return 'メニューや戦闘の「どうぐ」で使えます。';
  return 'メニューの「そうび」で装備できます。';
}

/** 定義が見つからない魔法（使えないようにする） */
const UNKNOWN_SPELL: SpellDef = { name: '？？？', mp: 999, kind: 'heal', target: 'self', power: 0, desc: '', color: '#888888' };

/** 品物の上乗せを短く（例「攻+6 防+4」） */
function statText(it: RpgItemDef): string {
  if (it.type === 'consumable' && it.effect) return consumableSummary(it.effect);
  const parts: [string, number][] = [
    ['体', it.stats.hp],
    ['攻', it.stats.atk],
    ['魔', it.stats.mag],
    ['防', it.stats.def],
    ['速', it.spd ?? 0],
  ];
  return parts
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}${v > 0 ? '+' : ''}${v}`)
    .join(' ');
}

function formatGearTag(g: { gear_lv?: number; gear_asc?: number; enhance_lv?: number; type?: RpgItemDef['type'] }): string {
  if (g.type && !isGearType(g.type)) return '';
  const gl = resolveGearLevelState(g);
  const stars = gl.gear_asc > 0 ? `★${gl.gear_asc}` : '';
  return ` Lv.${gl.gear_lv}/${gearLevelCap(gl.gear_asc)}${stars}`;
}

// ───────────────────────── 描画の小物 ─────────────────────────

function font(size: number, bold = false) {
  return `${bold ? 'bold ' : ''}${size}px ${FONT}`;
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of Array.from(para)) {
      if (ctx.measureText(line + ch).width > maxW && line) {
        // 句読点は行頭に来ないよう前の行に入れる
        if ('、。！？」』）'.includes(ch)) {
          out.push(line + ch);
          line = '';
          continue;
        }
        out.push(line);
        line = ch;
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

function drawWindow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 0.93) {
  ctx.fillStyle = `rgba(14, 10, 38, ${alpha})`;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.fillStyle = '#c9a227';
  ctx.fillRect(x + 4, y, w - 8, 2);
  ctx.fillRect(x + 4, y + h - 2, w - 8, 2);
  ctx.fillRect(x, y + 4, 2, h - 8);
  ctx.fillRect(x + w - 2, y + 4, 2, h - 8);
  ctx.fillRect(x + 2, y + 2, 2, 2);
  ctx.fillRect(x + w - 4, y + 2, 2, 2);
  ctx.fillRect(x + 2, y + h - 4, 2, 2);
  ctx.fillRect(x + w - 4, y + h - 4, 2, 2);
  ctx.fillStyle = 'rgba(240, 208, 96, 0.35)';
  ctx.fillRect(x + 6, y + 4, w - 12, 1);
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color = '#f4f0ff', size = 20, align: CanvasTextAlign = 'left') {
  ctx.font = font(size);
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(s, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ratio: number, color: string) {
  ctx.fillStyle = '#1a1230';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, Math.max(0, Math.round((w - 2) * Math.max(0, Math.min(1, ratio)))), h - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x + 1, y + 1, Math.max(0, Math.round((w - 2) * Math.max(0, Math.min(1, ratio)))), 2);
}

const fmtTime = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}`;
};

// ───────────────────────── 入力 ─────────────────────────

class Input {
  held = new Set<Key>();
  private pressed = new Set<Key>();
  private repeatAt = new Map<Key, number>();

  down(k: Key) {
    if (!this.held.has(k)) {
      this.pressed.add(k);
      this.repeatAt.set(k, performance.now() + 240);
    }
    this.held.add(k);
  }
  up(k: Key) {
    this.held.delete(k);
    this.repeatAt.delete(k);
  }
  clearAll() {
    this.held.clear();
    this.pressed.clear();
    this.repeatAt.clear();
  }
  /** 押された瞬間（1フレームに1回だけ true） */
  hit(k: Key) {
    if (this.pressed.has(k)) {
      this.pressed.delete(k);
      return true;
    }
    return false;
  }
  /** 押された瞬間 + 押しっぱなしの連続入力（メニューのカーソル用） */
  rep(k: Key) {
    if (this.hit(k)) return true;
    const at = this.repeatAt.get(k);
    if (this.held.has(k) && at !== undefined && performance.now() >= at) {
      this.repeatAt.set(k, performance.now() + 70);
      return true;
    }
    return false;
  }
  endFrame() {
    this.pressed.clear();
  }
}

// ───────────────────────── ウィンドウ（モーダル） ─────────────────────────

interface Modal {
  done: boolean;
  update(g: Game, dt: number): void;
  render(g: Game, ctx: CanvasRenderingContext2D): void;
}

class DialogModal implements Modal {
  done = false;
  private page = 0;
  private shown = 0;
  private lines: string[][] = [];
  constructor(
    private pages: string[],
    private speaker: string | undefined,
    private resolve: () => void
  ) {}
  update(g: Game, dt: number) {
    if (!this.lines.length) {
      g.ctx.font = font(21);
      this.lines = this.pages.map((p) => wrapText(g.ctx, p, W - 88));
    }
    const total = this.lines[this.page].join('').length;
    this.shown = Math.min(total, this.shown + dt * 0.095);
    if (g.input.hit('a') || g.input.hit('b')) {
      if (this.shown < total) this.shown = total;
      else if (this.page < this.pages.length - 1) {
        this.page++;
        this.shown = 0;
      } else {
        this.done = true;
        this.resolve();
      }
    }
  }
  render(g: Game, ctx: CanvasRenderingContext2D) {
    if (!this.lines.length) return;
    const y = H - 150;
    drawWindow(ctx, 16, y, W - 32, 136);
    const face = this.speaker ? g.talkSprite : null;
    if (face) {
      // 顔（下向きの頭を拡大）
      drawWindow(ctx, 16, y - 118, 112, 112);
      const grad = ctx.createLinearGradient(0, y - 112, 0, y - 12);
      grad.addColorStop(0, '#3a2a6a');
      grad.addColorStop(1, '#1a1238');
      ctx.fillStyle = grad;
      ctx.fillRect(22, y - 112, 100, 100);
      ctx.save();
      ctx.beginPath();
      ctx.rect(22, y - 112, 100, 100);
      ctx.clip();
      if (face.portrait) {
        ctx.imageSmoothingEnabled = face.portrait.width > 96;
        ctx.drawImage(face.portrait, 24, y - 110, 96, 96);
        ctx.imageSmoothingEnabled = false;
      }
      ctx.restore();
    }
    if (this.speaker) {
      ctx.font = font(18);
      const w = ctx.measureText(this.speaker).width + 28;
      const nx = face ? 136 : 28;
      drawWindow(ctx, nx, y - 30, w, 34);
      text(ctx, this.speaker, nx + 14, y - 23, '#f0d060', 18);
    }
    let left = Math.floor(this.shown);
    const lines = this.lines[this.page];
    // 4行を超える分は下の行を見せる
    const start = Math.max(0, lines.length - 4);
    lines.forEach((ln, i) => {
      const part = ln.slice(0, Math.max(0, left));
      left -= ln.length;
      if (i >= start) text(ctx, part, 40, y + 18 + (i - start) * 28, '#f4f0ff', 21);
    });
    if (this.shown >= lines.join('').length && Math.floor(g.time / 300) % 2 === 0) {
      text(ctx, '▼', W - 52, y + 106, '#f0d060', 16);
    }
  }
}

export interface ListItem {
  label: string;
  right?: string;
  disabled?: boolean;
  color?: string;
}

interface ListOpts {
  items: ListItem[];
  x: number;
  y: number;
  w: number;
  rows?: number;
  title?: string;
  cancel?: boolean;
  start?: number;
  /** 選んでいる項目の説明（下に出す） */
  desc?: (i: number) => string;
  /** その上に出す文（質問） */
  prompt?: string;
  /** 質問の枠の位置（省略すると画面の下） */
  promptRect?: { x: number; y: number; w: number; h: number };
  /** カーソルが動いたとき */
  onMove?: (i: number) => void;
  /** 左側に出すプレビュー画像（レイドボスなど） */
  previewImage?: HTMLImageElement | null;
  previewBox?: { x: number; y: number; size: number };
}

class ListModal implements Modal {
  done = false;
  idx: number;
  private top = 0;
  private promptCache: { text: string; maxW: number; lines: string[] } | null = null;
  private descCache: { text: string; lines: string[] } | null = null;
  constructor(
    public o: ListOpts,
    private resolve: (i: number) => void
  ) {
    this.idx = Math.max(0, Math.min(o.items.length - 1, o.start ?? 0));
  }
  get rows() {
    return Math.min(this.o.rows ?? this.o.items.length, this.o.items.length);
  }
  update(g: Game) {
    const n = this.o.items.length;
    const prev = this.idx;
    if (g.input.rep('up')) this.idx = (this.idx - 1 + n) % n;
    if (g.input.rep('down')) this.idx = (this.idx + 1) % n;
    if (this.idx !== prev) {
      g.sfx('cursor');
      this.o.onMove?.(this.idx);
    }
    if (this.idx < this.top) this.top = this.idx;
    if (this.idx >= this.top + this.rows) this.top = this.idx - this.rows + 1;
    if (g.input.hit('a')) {
      if (this.o.items[this.idx]?.disabled) g.sfx('buzz');
      else {
        g.sfx('ok');
        this.done = true;
        this.resolve(this.idx);
      }
    } else if (this.o.cancel !== false && g.input.hit('b')) {
      g.sfx('cancel');
      this.done = true;
      this.resolve(-1);
    }
  }
  render(g: Game, ctx: CanvasRenderingContext2D) {
    const { x, y, w, title, prompt, desc, previewImage, previewBox } = this.o;
    if (previewImage && previewBox && previewImage.naturalWidth > 0) {
      const { x: px, y: py, size } = previewBox;
      drawWindow(ctx, px, py, size, size);
      const pad = 10;
      const box = size - pad * 2;
      const sc = Math.min(box / previewImage.naturalWidth, box / previewImage.naturalHeight);
      const dw = Math.round(previewImage.naturalWidth * sc);
      const dh = Math.round(previewImage.naturalHeight * sc);
      ctx.imageSmoothingEnabled = sc < 1;
      ctx.drawImage(previewImage, px + pad + Math.round((box - dw) / 2), py + pad + Math.round((box - dh) / 2), dw, dh);
      ctx.imageSmoothingEnabled = false;
    }
    if (prompt) {
      const r = this.o.promptRect ?? { x: 16, y: H - 150, w: W - 32, h: 136 };
      drawWindow(ctx, r.x, r.y, r.w, r.h);
      const maxW = r.w - 56;
      if (!this.promptCache || this.promptCache.text !== prompt || this.promptCache.maxW !== maxW) {
        ctx.font = font(21);
        this.promptCache = { text: prompt, maxW, lines: wrapText(ctx, prompt, maxW) };
      }
      this.promptCache.lines
        .slice(0, Math.floor((r.h - 20) / 28))
        .forEach((ln, i) => text(ctx, ln, r.x + 24, r.y + 18 + i * 28, '#f4f0ff', 21));
    }
    const head = title ? 34 : 0;
    const h = head + this.rows * 32 + 20;
    drawWindow(ctx, x, y, w, h);
    if (title) text(ctx, title, x + 18, y + 12, '#f0d060', 18);
    for (let r = 0; r < this.rows; r++) {
      const i = this.top + r;
      const it = this.o.items[i];
      if (!it) continue;
      const iy = y + head + 12 + r * 32;
      const col = it.disabled ? '#7a7090' : (it.color ?? '#f4f0ff');
      if (i === this.idx) {
        ctx.fillStyle = 'rgba(240, 208, 96, 0.16)';
        ctx.fillRect(x + 8, iy - 3, w - 16, 30);
        text(ctx, '▶', x + 12, iy + 2, '#f0d060', 18);
      }
      text(ctx, it.label, x + 36, iy, col, 20);
      if (it.right) text(ctx, it.right, x + w - 18, iy, col, 20, 'right');
    }
    if (this.top > 0) text(ctx, '▲', x + w / 2, y + head + 0, '#f0d060', 12, 'center');
    if (this.top + this.rows < this.o.items.length) text(ctx, '▼', x + w / 2, y + h - 16, '#f0d060', 12, 'center');
    if (desc && !prompt) {
      const d = desc(this.idx);
      if (d) {
        drawWindow(ctx, 16, H - 92, W - 32, 78);
        if (!this.descCache || this.descCache.text !== d) {
          ctx.font = font(18);
          this.descCache = { text: d, lines: wrapText(ctx, d, W - 80).slice(0, 2) };
        }
        this.descCache.lines.forEach((ln, i) => text(ctx, ln, 36, H - 76 + i * 26, '#dcd6f0', 18));
      }
    }
  }
}

/** A/B を押すまで何かを表示する（ステータス画面など） */
class ViewModal implements Modal {
  done = false;
  constructor(
    private draw: (g: Game, ctx: CanvasRenderingContext2D) => void,
    private resolve: () => void
  ) {}
  update(g: Game) {
    if (g.input.hit('a') || g.input.hit('b')) {
      g.sfx('cancel');
      this.done = true;
      this.resolve();
    }
  }
  render(g: Game, ctx: CanvasRenderingContext2D) {
    this.draw(g, ctx);
  }
}

/** 戦闘中のメッセージ（少し待つか A/B で次へ） */
class BattleMsgModal implements Modal {
  done = false;
  private t = 0;
  private ms: number;
  private lines: string[] | null = null;
  constructor(
    private msg: string,
    ms: number,
    private resolve: () => void
  ) {
    this.ms = Math.max(280, Math.round(ms * 0.72));
  }
  update(g: Game, dt: number) {
    this.t += dt;
    if (this.t > this.ms || (this.t > 60 && (g.input.hit('a') || g.input.hit('b')))) {
      this.done = true;
      this.resolve();
    }
  }
  render(g: Game, ctx: CanvasRenderingContext2D) {
    drawWindow(ctx, 16, H - 124, W - 32, 110);
    if (!this.lines) {
      ctx.font = font(21);
      this.lines = wrapText(ctx, this.msg, W - 88).slice(0, 3);
    }
    this.lines.forEach((ln, i) => text(ctx, ln, 40, H - 104 + i * 28, '#f4f0ff', 21));
  }
}

/** 精錬所のタイミングゲーム（3打制・0〜300点で初期レベルが決まる） */
class ForgeTimingModal implements Modal {
  done = false;
  private round = 0;
  private pos = 0;
  private dir = 1;
  private scores: number[] = [];
  private judge = '';
  private judgeColor = '#ffe58f';
  private flash = 0;
  private hold = 0;
  private finishedAt = 0;
  private sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
  constructor(
    private targetName: string,
    private resolve: (totalScore: number) => void
  ) {}
  private speed() {
    return 0.00105 + this.round * 0.00028;
  }
  update(g: Game, dt: number) {
    this.flash = Math.max(0, this.flash - dt / 250);
    for (const sp of this.sparks) {
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 0.0008 * dt;
      sp.life -= dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.finishedAt > 0) {
      this.finishedAt += dt;
      if (this.finishedAt >= 900 || (this.finishedAt > 250 && (g.input.hit('a') || g.input.hit('b')))) {
        this.done = true;
        this.resolve(this.scores.reduce((a, b) => a + b, 0));
      }
      return;
    }
    if (this.hold > 0) {
      this.hold -= dt;
      return;
    }
    this.pos += this.dir * this.speed() * dt;
    if (this.pos >= 1) {
      this.pos = 1;
      this.dir = -1;
    } else if (this.pos <= 0) {
      this.pos = 0;
      this.dir = 1;
    }
    if (g.input.hit('a')) {
      const dist = Math.abs(this.pos - 0.5);
      let pts = 10;
      if (dist <= 0.07) {
        pts = 100;
        this.judge = '神業！ PERFECT +100';
        this.judgeColor = '#fde047';
        g.sfx('level');
      } else if (dist <= 0.16) {
        pts = 70;
        this.judge = '会心！ GREAT +70';
        this.judgeColor = '#7dd3fc';
        g.sfx('win');
      } else if (dist <= 0.28) {
        pts = 40;
        this.judge = '良し！ GOOD +40';
        this.judgeColor = '#86efac';
        g.sfx('ok');
      } else {
        this.judge = 'ズレた… MISS +10';
        this.judgeColor = '#fca5a5';
        g.sfx('buzz');
      }
      this.scores.push(pts);
      this.flash = pts >= 70 ? 1 : 0.45;
      const sx = 80 + this.pos * (W - 160);
      for (let i = 0; i < (pts >= 70 ? 22 : 10); i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.08 + Math.random() * 0.26;
        this.sparks.push({
          x: sx,
          y: 238,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.12,
          life: 450 + Math.random() * 350,
          color: i % 2 === 0 ? this.judgeColor : '#ffffff',
        });
      }
      this.round += 1;
      if (this.round >= 3) {
        this.finishedAt = 1;
      } else {
        this.hold = 380;
      }
    }
  }
  render(_g: Game, ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = 'rgba(8, 4, 18, 0.72)';
    ctx.fillRect(0, 0, W, H);
    drawWindow(ctx, 44, 66, W - 88, H - 132);
    text(ctx, `精錬の槌 — ${this.targetName}`, W / 2, 92, '#fde047', 22, 'center');
    text(ctx, 'A / Enter / Space で中央の光に合わせて打て！（全3打）', W / 2, 130, '#e2e8f0', 16, 'center');
    const bx = 80;
    const bw = W - 160;
    const by = 216;
    const bh = 44;
    ctx.fillStyle = '#1e1b2e';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);
    // 判定ゾーン
    ctx.fillStyle = 'rgba(134,239,172,0.35)';
    ctx.fillRect(bx + bw * 0.22, by + 2, bw * 0.56, bh - 4);
    ctx.fillStyle = 'rgba(56,189,248,0.45)';
    ctx.fillRect(bx + bw * 0.34, by + 2, bw * 0.32, bh - 4);
    ctx.fillStyle = 'rgba(250,204,21,0.75)';
    ctx.fillRect(bx + bw * 0.43, by + 2, bw * 0.14, bh - 4);
    // 移動バー
    const px = bx + this.pos * bw;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(px - 4), by - 8, 8, bh + 16);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(Math.round(px - 2), by - 4, 4, bh + 8);
    // 火花
    for (const sp of this.sparks) {
      ctx.globalAlpha = Math.max(0, sp.life / 800);
      ctx.fillStyle = sp.color;
      ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 5, 5);
    }
    ctx.globalAlpha = 1;
    // 打数・合計
    const total = this.scores.reduce((a, b) => a + b, 0);
    text(ctx, `打数: ${Math.min(3, this.round)} / 3　　スコア: ${total} / 300`, W / 2, 290, '#c4b5fd', 20, 'center');
    if (this.judge) text(ctx, this.judge, W / 2, 330, this.judgeColor, 24, 'center');
    const grade = total >= 250 ? '神業精錬（初期Lv.20）' : total >= 180 ? '大成功（初期Lv.12）' : total >= 100 ? '成功（初期Lv.6）' : '完成（初期Lv.1）';
    text(ctx, `予想出来栄え: ${grade}`, W / 2, 370, '#fde68a', 17, 'center');
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,245,200,${this.flash * 0.35})`;
      ctx.fillRect(44, 66, W - 88, H - 132);
    }
  }
}

/** 装備レベルアップ／限界突破の演出アニメーション */
class GearUpgradeAnimModal implements Modal {
  done = false;
  private t = 0;
  private burstDone = false;
  private sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
  constructor(
    private opts: {
      mode: 'levelup' | 'ascend';
      name: string;
      beforeLabel: string;
      afterLabel: string;
      subLabel?: string;
    },
    private resolve: () => void
  ) {}
  update(g: Game, dt: number) {
    this.t += dt;
    if (this.t >= 950 && !this.burstDone) {
      this.burstDone = true;
      g.sfx(this.opts.mode === 'ascend' ? 'win' : 'level');
      for (let i = 0; i < 36; i++) {
        const ang = (Math.PI * 2 * i) / 36 + Math.random() * 0.2;
        const spd = 0.08 + Math.random() * 0.25;
        this.sparks.push({
          x: W / 2,
          y: H / 2 - 22,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 650 + Math.random() * 450,
          color: this.opts.mode === 'ascend' ? (i % 2 ? '#fde047' : '#f472b6') : i % 2 ? '#7dd3fc' : '#fde047',
        });
      }
    }
    for (const sp of this.sparks) {
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.985;
      sp.vy *= 0.985;
      sp.life -= dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.t >= 2300 || (this.t >= 1100 && (g.input.hit('a') || g.input.hit('b')))) {
      this.done = true;
      this.resolve();
    }
  }
  render(_g: Game, ctx: CanvasRenderingContext2D) {
    const cx = W / 2;
    const cy = H / 2 - 22;
    ctx.fillStyle = 'rgba(6, 4, 18, 0.78)';
    ctx.fillRect(0, 0, W, H);
    drawWindow(ctx, 84, 72, W - 168, H - 144);
    const isAsc = this.opts.mode === 'ascend';
    const ringCol = isAsc ? '#facc15' : '#38bdf8';

    // 回転魔法陣
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.t * 0.0022);
    ctx.strokeStyle = ringCol;
    ctx.globalAlpha = Math.min(0.85, this.t / 500);
    ctx.lineWidth = 2;
    const rad = this.t < 950 ? 64 + Math.sin(this.t / 90) * 6 : 86;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 吸収される素材オーブ
    if (this.t < 950) {
      const p = this.t / 950;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + p * 3.2;
        const dist = (1 - p) * 118;
        const ox = cx + Math.cos(a) * dist;
        const oy = cy + Math.sin(a) * dist;
        ctx.fillStyle = i % 2 ? '#fde047' : '#7dd3fc';
        ctx.beginPath();
        ctx.arc(ox, oy, 6 + (1 - p) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 中央コア
    const glow = Math.min(1, this.t / 950);
    ctx.fillStyle = isAsc ? `rgba(250,204,21,${0.3 + glow * 0.5})` : `rgba(56,189,248,${0.3 + glow * 0.5})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 28 + (this.t >= 950 ? 12 : glow * 10), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();

    // バースト火花
    for (const sp of this.sparks) {
      ctx.globalAlpha = Math.max(0, sp.life / 1000);
      ctx.fillStyle = sp.color;
      ctx.fillRect(Math.round(sp.x - 3), Math.round(sp.y - 3), 6, 6);
    }
    ctx.globalAlpha = 1;

    // フラッシュ
    if (this.t >= 950 && this.t < 1250) {
      const fa = 1 - (this.t - 950) / 300;
      ctx.fillStyle = `rgba(255,255,240,${fa * 0.55})`;
      ctx.fillRect(84, 72, W - 168, H - 144);
    }

    text(ctx, this.opts.name, cx, 102, '#ffffff', 20, 'center');
    if (this.t >= 950) {
      text(ctx, isAsc ? 'LIMIT BREAK!' : 'LEVEL UP!', cx, 294, isAsc ? '#fde047' : '#7dd3fc', 30, 'center');
      text(ctx, `${this.opts.beforeLabel}  →  ${this.opts.afterLabel}`, cx, 338, '#ffffff', 22, 'center');
      if (this.opts.subLabel) text(ctx, this.opts.subLabel, cx, 372, '#fde68a', 16, 'center');
    } else {
      text(ctx, '魔力を収束中……', cx, 326, '#c4b5fd', 19, 'center');
    }
  }
}

// ───────────────────────── 戦闘の状態 ─────────────────────────

interface BEnemy {
  key: string;
  def: EnemyDef;
  name: string;
  hp: number;
  maxhp: number;
  atk: number;
  df: number;
  mag: number;
  spd: number;
  flash: number;
  dying: number;
  alive: boolean;
  /** 魔物の絵の代わりに出す絵（闘技場の相手） */
  img?: HTMLCanvasElement;
  /** 弱体デバフ残りターン */
  debuffTurns?: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  t: number;
}

interface BattleState {
  enemies: BEnemy[];
  bg: MapDef['bg'];
  popups: Popup[];
  shake: number;
  burst: { color: string; t: number; x: number; y: number; all: boolean } | null;
  usedFriends: Set<string>;
  target: number | null;
  boss: boolean;
  /** 闘技場の対戦中の自分（ストーリーの HP・MP の代わりに上に出す） */
  pvp?: PvpFighterState;
  /** 左下サブテキスト上書き（例: 無限迷宮 B3F） */
  hudLabel?: string;
  /** 攻魔バフ残りターン */
  pAtkBuff?: number;
  /** 防御バフ残りターン */
  pDefBuff?: number;
  /** 素早さバフ残りターン */
  pSpdBuff?: number;
  /** 消耗品で離脱したか */
  escapedByItem?: boolean;
  /** 土の不動の加護を使ったか */
  endureUsed?: boolean;
}

// ───────────────────────── フィールドのキャラ ─────────────────────────

interface Actor {
  x: number;
  y: number;
  dir: Dir;
  /** 移動中なら 0→1 */
  moving: number;
  fromX: number;
  fromY: number;
  frame: number;
  sprite: Sprite | null;
  npc?: NpcDef;
  monster?: string;
  wanderT?: number;
}

type Mode = 'loading' | 'title' | 'create' | 'field' | 'battle' | 'ending' | 'labyrinth';

// ───────────────────────── 本体 ─────────────────────────

/** 難易度とダッシュボードの敵の強さ倍率（%）を合わせた係数 */
function calcEnemyRate(settings: Pick<RpgSettings, 'difficulty' | 'enemy_rate'>): number {
  const custom = Number.isFinite(settings.enemy_rate) ? settings.enemy_rate : 100;
  return DIFFICULTY_RATE[settings.difficulty] * (Math.min(300, Math.max(30, custom)) / 100);
}

export class Game {
  ctx: CanvasRenderingContext2D;
  input = new Input();
  time = 0;
  mode: Mode = 'loading';
  save!: RpgSave;
  settings: RpgSettings;
  map!: MapDef;
  player!: Actor;
  npcs: Actor[] = [];

  private tiles!: TileAtlas;
  private monsters: Record<string, HTMLCanvasElement> | null = null;
  private staticMonstersStarted = false;
  private staticNpcs = new Map<string, StaticNpcAssets>();
  private staticNpcPending = new Map<string, Promise<void>>();
  private objects!: Record<string, HTMLCanvasElement>;
  private spriteCache = new Map<string, Sprite>();
  /** 会話中の相手（会話ウィンドウに顔を出す） */
  talkSprite: Sprite | null = null;
  private renderedMaps = new Map<string, RenderedMap>();
  private battleBgs = new Map<string, HTMLCanvasElement>();
  private nightCastle: HTMLCanvasElement | null = null;
  private rendered: RenderedMap | null = null;
  private darkCanvas: HTMLCanvasElement | null = null;
  private lightMaskCanvas: HTMLCanvasElement | null = null;
  private coloredLightCache = new Map<string, HTMLCanvasElement>();
  private fireflySprite: HTMLCanvasElement | null = null;
  private vignetteCache = new Map<boolean, HTMLCanvasElement>();
  private cachedSkyGrad: CanvasGradient | null = null;
  private cachedTintGrads = new Map<string, CanvasGradient>();
  private endingWrapCache: { len: number; lines: string[][] } = { len: -1, lines: [] };
  private netBusy = 0;
  private netBusySince = 0;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  private modals: Modal[] = [];
  private timers: { at: number; resolve: () => void }[] = [];
  private busy = false;
  private fade = 0;
  private fadeTarget = 0;
  private fadeResolve: (() => void) | null = null;
  private mapBanner = 0;
  private stepsSinceBattle = 0;
  private battle: BattleState | null = null;
  private ending: { lines: string[]; t: number } | null = null;
  private stars: { x: number; y: number; s: number; p: number }[] = [];
  private raf = 0;
  private last = 0;
  private destroyed = false;
  private audio: AudioContext | null = null;
  muted = false;
  private createSel = 0;
  private labScene: {
    floor: number;
    phase: 'choose' | 'floor_clear';
    statusText: string;
    hpText: string;
    rewardText: string;
    lastLog: string;
    spots: {
      x: number;
      label: string;
      badge?: string;
      danger?: boolean;
      kind: 'route' | 'next_floor' | 'retreat' | 'light_heal' | 'thunder_extra' | 'pause';
    }[];
    targetIdx: number;
    actorX: number;
    actorY: number;
    dir: Dir;
    walking: boolean;
    walkInto: number;
  } | null = null;
  private toastMsg: { text: string; t: number } | null = null;
  private autoSaveTimer = 0;
  private autoSaving = false;
  private lastAutoSaveAt = 0;
  private debugBuildings = false;

  constructor(public o: GameOptions) {
    this.ctx = o.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.settings = o.settings;
    if (typeof window !== 'undefined') {
      try {
        this.debugBuildings =
          new URLSearchParams(window.location.search).get('rpg_debug') === '1' ||
          window.localStorage.getItem('elysia_debug') === '1';
      } catch {}
    }
    const r = rng(42);
    for (let i = 0; i < 90; i++) this.stars.push({ x: r() * W, y: r() * H * 0.75, s: r() < 0.15 ? 2 : 1, p: r() * 6 });
  }

  private getMonsters(): Record<string, HTMLCanvasElement> {
    if (!this.monsters) this.monsters = { ...buildMonsters() };
    return this.monsters;
  }

  /** dashboard/public/rpg/monsters/*.png を非同期読み込みし、あれば差し替える */
  private loadStaticMonsters() {
    if (this.staticMonstersStarted || typeof window === 'undefined' || typeof Image === 'undefined') return;
    this.staticMonstersStarted = true;
    const monsters = this.getMonsters();
    Object.keys(monsters).forEach((key) => {
      void loadImage(`/rpg/monsters/${key}.png`).then((img) => {
        if (!img || this.destroyed || !this.monsters || img.naturalWidth <= 0) return;
        const cv = makeCanvas(img.naturalWidth, img.naturalHeight);
        cv.getContext('2d')!.drawImage(img, 0, 0);
        this.monsters[key] = cv;
      });
    });
  }

  private async net<T>(fn: () => Promise<T>): Promise<T> {
    if (this.netBusy === 0) this.netBusySince = performance.now();
    this.netBusy++;
    try {
      return await fn();
    } finally {
      this.netBusy = Math.max(0, this.netBusy - 1);
    }
  }

  // ───── ライフサイクル ─────

  start() {
    this.tiles = buildTiles();
    this.objects = buildObjects();
    this.loadStaticMonsters();
    ['rio', 'mina', 'seira', 'examiner', 'headmaster'].forEach((k) => void this.ensureStaticNpc(k));
    this.warmTimer = setTimeout(() => {
      if (!this.destroyed) this.getMonsters();
    }, 50);
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.destroyed) return;
      const dt = Math.min(50, now - this.last);
      this.last = now;
      this.update(dt);
      this.render();
      this.input.endFrame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.main().catch((e) => console.error('rpg main failed', e));
  }

  destroy() {
    this.destroyed = true;
    if (this.warmTimer !== null) {
      clearTimeout(this.warmTimer);
      this.warmTimer = null;
    }
    cancelAnimationFrame(this.raf);
    this.audio?.close().catch(() => {});
  }

  press(k: Key) {
    this.unlockAudio();
    this.input.down(k);
  }
  release(k: Key) {
    this.input.up(k);
  }
  releaseAll() {
    this.input.clearAll();
  }

  // ───── 効果音（WebAudio の短い音） ─────

  private unlockAudio() {
    if (this.audio || typeof window === 'undefined') return;
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC) this.audio = new AC();
    } catch {}
  }

  sfx(kind: 'cursor' | 'ok' | 'cancel' | 'buzz' | 'hit' | 'magic' | 'heal' | 'level' | 'damage' | 'chest' | 'door' | 'win') {
    const a = this.audio;
    if (!a || this.muted) return;
    const now = a.currentTime;
    const tone = (f: number, t0: number, dur: number, type: OscillatorType = 'square', vol = 0.05, f2?: number) => {
      const o = a.createOscillator();
      const gn = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, now + t0);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + t0 + dur);
      gn.gain.setValueAtTime(vol, now + t0);
      gn.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
      o.connect(gn).connect(a.destination);
      o.start(now + t0);
      o.stop(now + t0 + dur + 0.02);
    };
    switch (kind) {
      case 'cursor':
        tone(880, 0, 0.04, 'square', 0.025);
        break;
      case 'ok':
        tone(988, 0, 0.05, 'square', 0.035);
        tone(1318, 0.05, 0.07, 'square', 0.035);
        break;
      case 'cancel':
        tone(660, 0, 0.06, 'square', 0.03);
        break;
      case 'buzz':
        tone(140, 0, 0.15, 'sawtooth', 0.04);
        break;
      case 'hit':
        tone(220, 0, 0.12, 'square', 0.06, 60);
        break;
      case 'damage':
        tone(160, 0, 0.2, 'sawtooth', 0.06, 50);
        break;
      case 'magic':
        tone(523, 0, 0.1, 'triangle', 0.06, 1046);
        tone(784, 0.08, 0.18, 'triangle', 0.05, 1568);
        break;
      case 'heal':
        [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.06, 0.12, 'triangle', 0.05));
        break;
      case 'level':
        [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, i * 0.09, 0.14, 'square', 0.04));
        break;
      case 'chest':
        [659, 784, 988, 1318].forEach((f, i) => tone(f, i * 0.07, 0.1, 'square', 0.035));
        break;
      case 'door':
        tone(330, 0, 0.08, 'triangle', 0.05);
        tone(247, 0.08, 0.12, 'triangle', 0.05);
        break;
      case 'win':
        [784, 784, 784, 1046].forEach((f, i) => tone(f, i * 0.12, i === 3 ? 0.4 : 0.1, 'square', 0.04));
        break;
    }
  }

  // ───── 非同期の道具（ストーリーから使う） ─────

  wait(ms: number) {
    return new Promise<void>((resolve) => this.timers.push({ at: this.time + ms, resolve }));
  }

  private push<T>(make: (resolve: (v: T) => void) => Modal): Promise<T> {
    return new Promise<T>((resolve) => this.modals.push(make(resolve)));
  }

  say(textOrPages: string | string[], speaker?: string) {
    const pages = Array.isArray(textOrPages) ? textOrPages : [textOrPages];
    return this.push<void>((r) => new DialogModal(pages, speaker, r));
  }

  choose(prompt: string, options: string[], cancel = false) {
    const w = 220;
    return this.push<number>(
      (r) => new ListModal({ items: options.map((label) => ({ label })), x: W - w - 16, y: H - 160 - (options.length * 32 + 20), w, prompt, cancel }, r)
    );
  }

  list(o: ListOpts) {
    return this.push<number>((r) => new ListModal(o, r));
  }

  view(draw: (g: Game, ctx: CanvasRenderingContext2D) => void) {
    return this.push<void>((r) => new ViewModal(draw, r));
  }

  toast(msg: string) {
    this.toastMsg = { text: msg, t: 2600 };
  }

  private fadeTo(v: number) {
    this.fadeTarget = v;
    return new Promise<void>((resolve) => {
      this.fadeResolve = resolve;
    });
  }

  hasFlag(f: string) {
    return this.save.flags.includes(f);
  }
  setFlag(f: string) {
    if (!this.save.flags.includes(f)) this.save.flags.push(f);
  }

  get name() {
    return this.save.name;
  }

  // ───── 能力値 ─────

  /** VC ポイントの上乗せ前の能力（レベルとストーリーの装備だけ） */
  baseStats() {
    const s = statsAt(this.save.attr, this.save.lv);
    const w = EQUIPS[this.save.weapon];
    const a = EQUIPS[this.save.armor];
    return {
      maxhp: s.hp,
      maxmp: s.mp,
      atk: s.atk + (w?.atk ?? 0) + (a?.atk ?? 0),
      def: s.def + (w?.def ?? 0) + (a?.def ?? 0),
      mag: s.mag + (w?.mag ?? 0) + (a?.mag ?? 0),
      spd: s.spd,
    };
  }

  /** VC ポイントの上乗せ */
  /** VC ポイントとサーバー装備の上乗せの合計 */
  get bonus(): RpgAlloc {
    const v = this.o.profile?.bonus ?? { hp: 0, atk: 0, mag: 0, def: 0 };
    const g = this.o.profile?.gear_bonus ?? { hp: 0, atk: 0, mag: 0, def: 0 };
    return { hp: v.hp + g.hp, atk: v.atk + g.atk, mag: v.mag + g.mag, def: v.def + g.def };
  }

  stats() {
    const s = this.baseStats();
    const b = this.bonus;
    const f = this.o.profile?.faction_bonus ?? { hp: 0, atk: 0, mag: 0, def: 0, spd: 0 };
    return {
      ...s,
      maxhp: s.maxhp + b.hp + f.hp,
      atk: s.atk + b.atk + f.atk,
      mag: s.mag + b.mag + f.mag,
      def: s.def + b.def + f.def,
      spd: s.spd + f.spd + (this.o.profile?.gear_spd ?? 0),
    };
  }

  /** 敵の強さの倍率（難易度設定 × 強さに合わせる × 挑戦度） */
  private enemyScale = { hp: 1, atk: 1 };

  fullHeal() {
    const st = this.stats();
    this.save.hp = st.maxhp;
    this.save.mp = st.maxmp;
  }

  /** 使える魔法の id（ストーリーで覚えたもの＋魔導書で覚えたもの＋派閥固有スキル） */
  spells() {
    const list = knownSpells(this.save.attr, this.save.lv, this.save.extra_spells);
    for (const sp of this.o.profile?.spells ?? []) if (!list.includes(sp.id)) list.push(sp.id);
    const fs = this.o.profile?.faction_skill;
    if (fs && !list.includes(fs.id)) list.push(fs.id);
    for (const sp of this.o.profile?.faction_spells ?? []) if (!list.includes(sp.id)) list.push(sp.id);
    return list;
  }

  /** 魔法の中身。魔導書の魔法（srv_）や派閥固有スキル（fac_）はサーバーの profile から */
  spellDef(id: string): SpellDef & Partial<Omit<FactionSkillSpec, 'target'>> {
    const fs = this.o.profile?.faction_skill;
    if (fs && fs.id === id) return fs;
    const fsp = this.o.profile?.faction_spells?.find((s) => s.id === id);
    if (fsp) return fsp;
    return SPELLS[id] ?? this.o.profile?.spells?.find((s) => s.id === id) ?? UNKNOWN_SPELL;
  }

  addItem(id: string, n = 1) {
    this.save.items[id] = Math.min(99, (this.save.items[id] ?? 0) + n);
  }

  // ───── セーブ・報酬 ─────

  private syncPosition() {
    if (!this.player) return;
    this.save.map = this.map.id;
    this.save.x = this.player.x;
    this.save.y = this.player.y;
    this.save.dir = this.player.dir;
  }

  async saveGame(): Promise<boolean> {
    this.syncPosition();
    try {
      return await this.net(() => this.o.onSave(JSON.parse(JSON.stringify(this.save))));
    } catch {
      return false;
    }
  }

  autoSaveLocal() {
    if (!this.player || this.mode === 'title' || this.mode === 'loading') return;
    this.syncPosition();
    try {
      this.o.onAutoSaveLocal?.(JSON.parse(JSON.stringify(this.save)));
    } catch {}
  }

  async autoSave(force = false): Promise<boolean> {
    if (!this.player || this.mode === 'title' || this.mode === 'loading') return false;
    if (this.autoSaving) return false;
    const now = Date.now();
    if (!force && now - this.lastAutoSaveAt < 8000) return false;
    this.autoSaving = true;
    this.autoSaveTimer = 0;
    this.syncPosition();
    try {
      const snapshot = JSON.parse(JSON.stringify(this.save));
      this.o.onAutoSaveLocal?.(snapshot);
      const ok = await this.o.onSave(snapshot);
      if (ok) {
        this.lastAutoSaveAt = Date.now();
        this.toast('オートセーブしました');
      }
      return ok;
    } catch {
      return false;
    } finally {
      this.autoSaving = false;
    }
  }

  async milestone(key: RpgMilestone) {
    this.syncPosition();
    try {
      const msg = await this.o.onMilestone(key, JSON.parse(JSON.stringify(this.save)));
      if (msg) {
        this.sfx('chest');
        await this.say(msg);
      }
    } catch {}
  }

  // ───── マップ ─────

  /** dashboard/public/rpg/npcs・portraits/{key}.png を読み込み、キャッシュと画面上のNPCを差し替える */
  private ensureStaticNpc(key: string): Promise<void> {
    if (typeof window === 'undefined' || typeof Image === 'undefined' || !/^[a-z0-9_]+$/i.test(key)) {
      return Promise.resolve();
    }
    if (this.staticNpcs.has(key)) return Promise.resolve();
    const pending = this.staticNpcPending.get(key);
    if (pending) return pending;
    const custom = this.o.npcs?.[key];
    if (custom?.sprite || custom?.look) return Promise.resolve();
    const p = loadStaticNpc(key)
      .then((res) => {
        this.staticNpcs.set(key, res);
        if (this.destroyed || (!res.sprite && !res.portrait)) return;
        const merged = mergeStaticNpc(this.o.npcs?.[key], res);
        if (!merged) return;
        const base = LOOKS[key] ?? LOOKS.student_a;
        const prev = this.spriteCache.get(key);
        const built = buildCustomSprite(merged, base);
        this.spriteCache.set(key, built);
        this.npcs.forEach((a) => {
          if (!a.monster && a.npc?.look === key) {
            a.sprite = built;
          }
        });
        if (prev && this.talkSprite === prev) this.talkSprite = built;
      })
      .finally(() => {
        this.staticNpcPending.delete(key);
      });
    this.staticNpcPending.set(key, p);
    return p;
  }

  private sprite(look: NpcDef['look']): Sprite {
    const key = typeof look === 'string' ? look : JSON.stringify(look);
    let s = this.spriteCache.get(key);
    if (!s) {
      const custom = typeof look === 'string' ? this.o.npcs?.[look] : undefined;
      const staticNpc = typeof look === 'string' ? this.staticNpcs.get(look) : undefined;
      const merged = typeof look === 'string' ? mergeStaticNpc(custom, staticNpc) : null;
      const base = typeof look === 'string' ? (LOOKS[look] ?? LOOKS.student_a) : look;
      s = merged ? buildCustomSprite(merged, base) : buildPerson(base);
      this.spriteCache.set(key, s);
      if (typeof look === 'string' && !staticNpc && !custom?.sprite && !custom?.look) {
        void this.ensureStaticNpc(look);
      }
    }
    return s;
  }

  /** 自分のキャラ（プロフィールで設定した見た目・画像があればそれ） */
  private playerSprite(attr: RpgSave['attr']): Sprite {
    const key = `player:${attr}`;
    let s = this.spriteCache.get(key);
    if (!s) {
      s = this.o.avatar ? buildCustomSprite(this.o.avatar, ATTRS[attr].look) : buildPerson(ATTRS[attr].look);
      this.spriteCache.set(key, s);
    }
    return s;
  }

  /** ダッシュボードで名前を変えた NPC の名前 */
  npcName(key: string, fallback: string): string {
    return this.o.npcs?.[key]?.name || fallback;
  }

  friendName(f: RpgFriend): string {
    return this.npcName(f, FRIENDS[f].name);
  }

  private loadMap(id: string, x: number, y: number, dir: Dir) {
    this.map = MAPS[id] ?? MAPS.gate;
    preloadBuildingSprites(this.map.id);
    let r = this.renderedMaps.get(this.map.id);
    if (!r) {
      r = renderMap(this.map, this.tiles);
      this.renderedMaps.set(this.map.id, r);
    }
    this.rendered = r;
    this.player = { x, y, dir, moving: 0, fromX: x, fromY: y, frame: 0, sprite: this.playerSprite(this.save.attr) };
    this.refreshNpcs();
    this.mapBanner = 2200;
    this.stepsSinceBattle = 0;
  }

  /** フラグが変わったときなど、出てくる NPC を選び直す */
  refreshNpcs() {
    const keep = new Map(this.npcs.map((a) => [a.npc?.id, a]));
    this.npcs = this.map.npcs
      .filter((n) => !n.cond || n.cond(this.save))
      .map((n) => {
        const prev = keep.get(n.id);
        if (prev && prev.npc === n) return prev;
        return {
          x: n.x,
          y: n.y,
          dir: n.dir ?? 0,
          moving: 0,
          fromX: n.x,
          fromY: n.y,
          frame: 0,
          sprite: n.monster ? null : this.sprite(n.look),
          npc: n,
          monster: n.monster,
          wanderT: 1000 + Math.random() * 2500,
        };
      });
  }

  async warp(id: string, x: number, y: number, dir: Dir) {
    this.sfx('door');
    await this.fadeTo(1);
    this.loadMap(id, x, y, dir);
    await this.wait(30);
    await this.fadeTo(0);
    if (this.mode === 'field') void this.autoSave();
  }

  tileAt(x: number, y: number) {
    const row = this.map.tiles[y];
    if (!row || x < 0 || x >= row.length) return ' ';
    return row[x];
  }

  private chestAt(x: number, y: number) {
    return this.map.chests.find((c) => c.x === x && c.y === y);
  }

  private blocked(x: number, y: number, self?: Actor) {
    const info = TILE_INFO[this.tileAt(x, y)] ?? TILE_INFO[' '];
    if (info.solid) return true;
    if (this.chestAt(x, y)) return true;
    if (self !== this.player && this.player.x === x && this.player.y === y) return true;
    if (self !== this.player && this.player.moving > 0 && this.player.fromX === x && this.player.fromY === y) return true;
    return this.npcs.some((n) => n !== self && ((n.x === x && n.y === y) || (n.moving > 0 && n.fromX === x && n.fromY === y)));
  }

  // ───── メインの流れ ─────

  private async main() {
    // フォントの読み込みを少し待つ（無くても動く）
    try {
      await Promise.race([document.fonts.load(`20px ${FONT}`), new Promise((r) => setTimeout(r, 300))]);
    } catch {}
    this.mode = 'title';
    await this.fadeTo(0);
    for (;;) {
      const hasSave = !!this.o.save;
      const items: string[] = [];
      if (hasSave) items.push('つづきから');
      if (!hasSave || this.settings.allow_restart) items.push('はじめから');
      await this.waitTitleStart();
      const i = await this.list({ items: items.map((label) => ({ label })), x: W / 2 - 110, y: 330, w: 220, cancel: true });
      if (i < 0) continue;
      const choice = items[i];
      if (choice === 'つづきから' && this.o.save) {
        this.save = this.o.save;
        await this.fadeTo(1);
        this.mode = 'field';
        this.loadMap(this.save.map, this.save.x, this.save.y, this.save.dir);
        // 地形が変わっていて埋まっていたら安全な場所へ
        if (TILE_INFO[this.tileAt(this.save.x, this.save.y)]?.solid) {
          const p = respawnPoint(this.save);
          this.loadMap(p.map, p.x, p.y, p.dir);
        }
        await this.fadeTo(0);
        await this.resetNotice();
        await this.eventRewards();
        return;
      }
      if (choice === 'はじめから') {
        if (hasSave) {
          const c = await this.choose('今までの記録を消して、最初からはじめますか？\n（受け取った報酬は、もう一度は受け取れません）', [
            'やめる',
            '最初からはじめる',
          ]);
          if (c !== 1) continue;
          const ok = await this.o.onRestart();
          if (!ok) {
            await this.say('最初からやり直すことはできませんでした。');
            continue;
          }
          this.o.save = null;
        }
        await this.newGame();
        await this.resetNotice();
        await this.eventRewards();
        return;
      }
    }
  }

  private titlePressed = false;
  private waitTitleStart() {
    return new Promise<void>((resolve) => {
      const check = () => {
        if (this.titlePressed) {
          resolve();
          return;
        }
        this.timers.push({ at: this.time + 30, resolve: check });
      };
      check();
    });
  }

  private async newGame() {
    await this.fadeTo(1);
    // 導入文
    this.mode = 'ending';
    const lines = this.settings.intro_text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    this.ending = { lines: [], t: 0 };
    await this.fadeTo(0);
    for (const ln of lines) {
      await this.say(ln);
      this.ending.lines.push(ln);
    }
    await this.fadeTo(1);
    // キャラクター作成
    this.mode = 'create';
    this.ending = null;
    await this.fadeTo(0);
    const attrs = SELECTABLE_RPG_ATTRS;
    let attr: RpgAttr = attrs[0];
    for (;;) {
      const i = await this.list({
        title: 'あなたの魔力の属性は？',
        items: attrs.map((a) => ({ label: `${ATTRS[a].name}の属性`, color: ATTRS[a].color })),
        x: 16,
        y: 16,
        w: 250,
        rows: 9,
        cancel: false,
        start: this.createSel,
        onMove: (i) => (this.createSel = i),
        desc: (i) => ATTRS[attrs[i]].desc,
      });
      attr = attrs[i];
      this.createSel = i;
      const c = await this.choose(`${ATTRS[attr].name}の属性でよろしいですか？`, ['はい', 'えらびなおす']);
      if (c === 0) break;
    }
    let name = (this.o.displayName || '新入生').slice(0, 12);
    try {
      name = ((await this.o.requestName(name)) || name).trim().slice(0, 12) || name;
    } catch {}
    this.input.clearAll();
    const base = statsAt(attr, 1);
    this.save = {
      v: 1,
      name,
      attr,
      lv: 1,
      exp: 0,
      hp: base.hp,
      mp: base.mp,
      gold: 50,
      items: { potion: 3 },
      weapon: 'wand_novice',
      armor: 'uniform',
      extra_spells: [],
      map: 'gate',
      x: 11,
      y: 15,
      dir: 3,
      chapter: 0,
      flags: [],
      bonds: { rio: 0, mina: 0, seira: 0 },
      play_seconds: 0,
      challenge: 0,
      streak: 0,
    };
    this.fullHeal();
    await this.fadeTo(1);
    this.mode = 'field';
    this.loadMap('gate', 11, 15, 3);
    await this.fadeTo(0);
    this.busy = true;
    try {
      await runOpening(this);
    } finally {
      this.busy = false;
    }
    await this.saveGame();
  }

  // ───── 更新 ─────

  private update(dt: number) {
    this.time += dt;
    // タイマー
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.time);
      if (due.length) {
        this.timers = this.timers.filter((t) => t.at > this.time);
        due.forEach((t) => t.resolve());
      }
    }
    // フェード
    if (this.fade !== this.fadeTarget) {
      const step = dt / 180;
      this.fade = this.fade < this.fadeTarget ? Math.min(this.fadeTarget, this.fade + step) : Math.max(this.fadeTarget, this.fade - step);
    } else if (this.fadeResolve) {
      const r = this.fadeResolve;
      this.fadeResolve = null;
      r();
    }
    if (this.toastMsg) {
      this.toastMsg.t -= dt;
      if (this.toastMsg.t <= 0) this.toastMsg = null;
    }
    if (this.mode === 'field' || this.mode === 'battle') this.save.play_seconds += dt / 1000;
    if (this.mode === 'field' && !this.busy && this.fade === 0 && !this.modals.length) {
      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 60000) {
        this.autoSaveTimer = 0;
        void this.autoSave();
      }
    }
    if (this.battle) this.updateBattleFx(dt);
    if (this.mode === 'labyrinth' && this.labScene) this.updateLabScene(dt);
    if (this.mapBanner > 0) this.mapBanner -= dt;

    // ウィンドウがあれば一番上だけ操作する
    const top = this.modals[this.modals.length - 1];
    if (top) {
      top.update(this, dt);
      if (top.done) this.modals.splice(this.modals.indexOf(top), 1);
      if (this.mode === 'field') this.updateActors(dt, false);
      return;
    }
    if (this.mode === 'title') {
      if (this.input.hit('a')) {
        this.sfx('ok');
        this.titlePressed = true;
      }
      return;
    }
    if (this.mode === 'field') this.updateActors(dt, !this.busy && this.fade === 0);
  }

  private tryWalkHeld(p: Actor) {
    const dirKey: [Key, Dir][] = [
      ['down', 0],
      ['left', 1],
      ['right', 2],
      ['up', 3],
    ];
    const held = dirKey.find(([k]) => this.input.held.has(k));
    if (!held) return;
    const d = held[1];
    p.dir = d;
    const [dx, dy] = DIRS[d];
    const nx = p.x + dx;
    const ny = p.y + dy;
    const warp = this.map.warps.find((w) => w.x === nx && w.y === ny);
    const why = warp?.block?.(this.save) ?? null;
    if (why) {
      this.runScript(() => this.say(why));
    } else if (!this.blocked(nx, ny, p) || (warp && !this.npcs.some((n) => n.x === nx && n.y === ny))) {
      p.fromX = p.x;
      p.fromY = p.y;
      p.x = nx;
      p.y = ny;
      p.moving = 0.0001;
    }
  }

  private updateActors(dt: number, control: boolean) {
    const p = this.player;
    if (!p) return;
    // プレイヤーの移動
    if (p.moving > 0) {
      p.moving = Math.min(1, p.moving + dt / WALK_MS);
      if (p.moving >= 1) {
        p.moving = 0;
        p.frame ^= 1;
        this.onStep();
        if (control && !this.busy && this.fade === 0 && !this.modals.length) {
          this.tryWalkHeld(p);
        }
      }
    } else if (control) {
      if (this.input.hit('a')) {
        this.interact();
      } else if (this.input.hit('b')) {
        this.runScript(() => this.fieldMenu());
      } else {
        this.tryWalkHeld(p);
      }
    }
    // NPC がうろうろする
    for (const n of this.npcs) {
      if (n.moving > 0) {
        n.moving = Math.min(1, n.moving + dt / (WALK_MS * 1.6));
        if (n.moving >= 1) {
          n.moving = 0;
          n.frame ^= 1;
        }
        continue;
      }
      if (!n.npc?.wander || this.busy || this.modals.length) continue;
      n.wanderT = (n.wanderT ?? 0) - dt;
      if (n.wanderT > 0) continue;
      n.wanderT = 1200 + Math.random() * 2600;
      const d = Math.floor(Math.random() * 4) as Dir;
      n.dir = d;
      const nx = n.x + DIRS[d][0];
      const ny = n.y + DIRS[d][1];
      if (Math.abs(nx - n.npc.x) > 2 || Math.abs(ny - n.npc.y) > 2) continue;
      if (this.blocked(nx, ny, n) || this.map.warps.some((w) => w.x === nx && w.y === ny)) continue;
      n.fromX = n.x;
      n.fromY = n.y;
      n.x = nx;
      n.y = ny;
      n.moving = 0.0001;
    }
  }

  private runScript(fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    fn()
      .catch((e) => console.error('rpg script failed', e))
      .finally(() => {
        this.busy = false;
        this.input.clearAll();
      });
  }

  private onStep() {
    const p = this.player;
    const warp = this.map.warps.find((w) => w.x === p.x && w.y === p.y);
    if (warp) {
      this.runScript(() => this.warp(warp.to, warp.tx, warp.ty, warp.dir));
      return;
    }
    const enc = this.map.encounter;
    if (enc && TILE_INFO[this.tileAt(p.x, p.y)]?.wild) {
      this.stepsSinceBattle++;
      if (this.stepsSinceBattle > 5 && Math.random() < enc.rate) {
        this.stepsSinceBattle = 0;
        const group = enc.groups[Math.floor(Math.random() * enc.groups.length)];
        this.runScript(async () => {
          await this.fight(group, enc.scale ? { scale: enc.scale } : {});
        });
      }
    }
  }

  private interact() {
    const p = this.player;
    const [dx, dy] = DIRS[p.dir];
    let tx = p.x + dx;
    let ty = p.y + dy;
    let npc = this.npcs.find((n) => n.x === tx && n.y === ty && n.moving === 0);
    // カウンター・机ごしに話す
    if (!npc && ['C', 't'].includes(this.tileAt(tx, ty))) {
      npc = this.npcs.find((n) => n.x === tx + dx && n.y === ty + dy);
      if (npc) {
        tx += dx;
        ty += dy;
      }
    }
    if (npc) {
      const n = npc;
      if (!n.monster) n.dir = (p.dir === 0 ? 3 : p.dir === 3 ? 0 : p.dir === 1 ? 2 : 1) as Dir;
      this.runScript(async () => {
        this.talkSprite = n.monster ? null : n.sprite;
        try {
          await runNpc(this, n.npc!.id);
        } finally {
          this.talkSprite = null;
        }
        this.refreshNpcs();
      });
      return;
    }
    const gp = GATHER_POINTS.find((g) => g.map === this.map.id && ((g.x === tx && g.y === ty) || (g.x === p.x && g.y === p.y)));
    if (gp && this.o.server?.gather) {
      const srv = this.o.server;
      this.runScript(async () => {
        const r = await this.net(() => srv.gather!(gp.id));
        if (typeof r === 'string') {
          await this.say(`${gp.label}。\n……${r}`);
          return;
        }
        this.sfx('chest');
        await this.say(`${gp.label}。\n${r.name}を ${r.qty} つ採った！（サーバーの持ち物）`);
      });
      return;
    }
    const chest = this.chestAt(tx, ty);
    if (chest) {
      this.runScript(async () => {
        const flag = `chest_${chest.id}`;
        if (this.hasFlag(flag)) {
          await this.say('宝箱は空っぽだ。');
          return;
        }
        this.setFlag(flag);
        this.sfx('chest');
        if (chest.item) {
          this.addItem(chest.item);
          await this.say(`宝箱を開けた！\n${ITEMS[chest.item].name}を手に入れた！`);
        } else if (chest.gold) {
          this.save.gold += chest.gold;
          await this.say(`宝箱を開けた！\n${chest.gold} G を手に入れた！`);
        } else if (chest.equip) {
          const e = EQUIPS[chest.equip];
          const cur = EQUIPS[e.slot === 'weapon' ? this.save.weapon : this.save.armor];
          const better = (e.atk ?? 0) + (e.mag ?? 0) + (e.def ?? 0) > (cur?.atk ?? 0) + (cur?.mag ?? 0) + (cur?.def ?? 0);
          if (better) {
            if (e.slot === 'weapon') this.save.weapon = chest.equip;
            else this.save.armor = chest.equip;
            await this.say(`宝箱を開けた！\n${e.name}を手に入れて、装備した！`);
          } else {
            this.save.gold += Math.floor(e.price / 2);
            await this.say(`宝箱を開けた！\n${e.name}が入っていたが、今の装備のほうが良いので売った。（${Math.floor(e.price / 2)} G）`);
          }
        }
      });
      return;
    }
    const sign = this.map.signs.find((s) => s.x === tx && s.y === ty);
    if (sign) {
      this.runScript(() => runSign(this, sign.id));
      return;
    }
    const tile = this.tileAt(tx, ty);
    if (tile === 'b') {
      this.runScript(() => this.rest());
    } else if (tile === 'B') {
      this.runScript(() => this.say('本棚には難しそうな魔導書がぎっしり並んでいる。'));
    } else if (tile === 'F') {
      this.runScript(async () => {
        this.fullHeal();
        this.sfx('heal');
        await this.say('澄んだ泉の水を飲んだ。\n体の奥から魔力があふれてくる……！\n（HPとMPが全回復した）');
      });
    }
  }

  async rest() {
    const c = await this.choose('ベッドで休みますか？（HP・MP回復とセーブ）', ['休む', 'やめる']);
    if (c !== 0) return;
    await this.fadeTo(1);
    this.fullHeal();
    const savePromise = this.saveGame();
    await this.wait(350);
    await this.fadeTo(0);
    this.sfx('heal');
    const ok = await savePromise;
    await this.say(ok ? 'ぐっすり眠って元気になった！\n（記録しました）' : 'ぐっすり眠って元気になった！\n（記録に失敗しました。通信を確かめてください）');
  }

  // ───── フィールドのメニュー ─────

  private async fieldMenu() {
    this.syncPosition();
    let sel = 0;
    for (;;) {
      const items = ['ステータス', 'のうりょく', 'そうび', 'まほう', 'どうぐ', 'きずな', 'セーブ', 'とじる'];
      const i = await this.list({ items: items.map((label) => ({ label })), x: W - 196, y: 16, w: 180, start: sel });
      if (i < 0 || items[i] === 'とじる') return;
      sel = i;
      switch (items[i]) {
        case 'ステータス':
          await this.view((g, ctx) => g.drawStatus(ctx));
          break;
        case 'のうりょく':
          await this.allocMenu();
          break;
        case 'そうび':
          await this.gearMenu();
          break;
        case 'まほう':
          await this.spellMenu(false);
          break;
        case 'どうぐ':
          await this.itemMenu(false);
          break;
        case 'きずな':
          await this.view((g, ctx) => g.drawBonds(ctx));
          break;
        case 'セーブ': {
          const ok = await this.saveGame();
          this.sfx(ok ? 'ok' : 'buzz');
          await this.say(ok ? '冒険の記録を残しました。' : '記録に失敗しました。通信を確かめてから、もう一度試してください。');
          break;
        }
      }
    }
  }

  /** VC ポイントの振り分け（ゲームの中では足すだけ。振り直しはメンバー画面で） */
  private async allocMenu() {
    const p = this.o.profile;
    if (!p || !this.o.onAllocate) {
      await this.say('今は能力ポイントを振り分けられません。');
      return;
    }
    const gain = this.settings.stat_gain;
    const draft = { ...p.alloc };
    let sel = 0;
    for (;;) {
      const left = p.available - allocTotal(draft);
      const changed = allocTotal(draft) !== allocTotal(p.alloc);
      if (left <= 0 && !changed) {
        await this.say(
          p.available > 0
            ? 'ポイントはすべて振り分けました。\nVC（通話）でレベルが上がると、また増えます。\n（振り直しはメンバー画面の「RPG」からできます）'
            : 'VC（通話）でレベルを上げると、能力ポイントがもらえます。\nポイントは 体力・攻撃力・魔力・防御力 に振り分けられます。'
        );
        return;
      }
      const items = [
        ...RPG_STAT_KEYS.map((k) => ({ label: `${RPG_STAT_LABELS[k]}　${draft[k]} pt（+${draft[k] * gain[k]}）` })),
        { label: changed ? '決定する' : '（＋して決定）' },
        { label: 'やめる' },
      ];
      const i = await this.list({
        title: `のうりょく　VC Lv ${p.vc_level}　残り ${left} pt`,
        items,
        x: 120,
        y: 70,
        w: 400,
        start: sel,
        cancel: true,
        desc: (j) => (j < 4 ? `1ポイントで${RPG_STAT_LABELS[RPG_STAT_KEYS[j]]}が +${gain[RPG_STAT_KEYS[j]]}` : ''),
      });
      if (i < 0 || i === 5) return;
      sel = i;
      if (i < 4) {
        if (left <= 0) {
          this.sfx('buzz');
          continue;
        }
        draft[RPG_STAT_KEYS[i]]++;
        this.sfx('cursor');
        continue;
      }
      if (!changed) continue;
      const r = await this.net(() => this.o.onAllocate!(draft));
      if (typeof r === 'string') {
        this.sfx('buzz');
        await this.say(r);
        return;
      }
      this.o.profile = r;
      this.sfx('level');
      await this.say('能力ポイントを振り分けました！');
      return;
    }
  }

  /** 届いているイベント報酬を見せて受け取る（開始時に1回） */
  private async eventRewards() {
    const list = this.o.pendingRewards;
    if (!list?.length || !this.o.onClaimRewards) return;
    this.o.pendingRewards = [];
    const cur = this.o.currencyName;
    await this.say([
      '🎁 イベント報酬が届いています！',
      ...list.map((r) => `「${r.name}」\n${[...r.item_labels, ...(r.rewards.currency > 0 ? [`${r.rewards.currency} ${cur}`] : [])].join('、')}`),
    ]);
    const r = await this.o.onClaimRewards();
    if (typeof r === 'string') {
      this.sfx('buzz');
      await this.say(r);
      return;
    }
    if (r.profile) this.o.profile = r.profile;
    this.sfx('chest');
    await this.say(r.text);
  }

  /** 装備のレベル表記ヘルパー */
  private formatGearTag(g: { gear_lv?: number; gear_asc?: number; enhance_lv?: number; type?: RpgItemDef['type'] }): string {
    if (g.type && !isGearType(g.type)) return '';
    const gl = resolveGearLevelState(g);
    const stars = gl.gear_asc > 0 ? `★${gl.gear_asc}` : '';
    return ` Lv.${gl.gear_lv}/${gearLevelCap(gl.gear_asc)}${stars}`;
  }

  /** 装備のレベルアップ・限界突破メニュー（持ち物から実行可能） */
  private async upgradeGearMenu(target: RpgOwnedItem, allInv: RpgOwnedItem[]): Promise<void> {
    const srv = this.o.server;
    if (!srv?.gearLevelUp || !srv.gearAscend) {
      await this.say('装備の強化・限界突破機能に接続できません。');
      return;
    }
    let current = target;
    let inv = allInv;
    const matDefs = Object.keys(GEAR_EXP_MATERIALS).map((id) => ({
      id,
      spec: GEAR_EXP_MATERIALS[id],
      name: BASE_ITEM_DEFS.find((d) => d.id === id)?.name ?? id,
    }));
    const matCount = (id: string) => inv.filter((i) => i.item.id === id).reduce((s, i) => s + i.qty, 0);

    for (;;) {
      const gl = resolveGearLevelState(current);
      const cap = gearLevelCap(gl.gear_asc);
      const needExp = gl.gear_lv >= cap ? 0 : gearExpToNext(gl.gear_lv) - gl.gear_exp;
      const atCap = gl.gear_lv >= cap;
      const canAsc = atCap && gl.gear_asc < MAX_GEAR_ASC;
      const stars = gl.gear_asc > 0 ? '★'.repeat(gl.gear_asc) : 'なし';

      const menuItems: ListItem[] = [];
      const actions: ('levelup' | 'ascend' | 'back')[] = [];
      if (!atCap) {
        menuItems.push({ label: '素材を使ってレベルアップ', right: `次まで ${needExp} EXP` });
        actions.push('levelup');
      }
      if (canAsc) {
        const sp = GEAR_ASCENSION_SPECS[gl.gear_asc];
        menuItems.push({ label: `限界突破（Lv.${sp.from_cap}→${sp.to_cap}）`, right: `${sp.cost} ${this.o.currencyName}` });
        actions.push('ascend');
      }
      menuItems.push({ label: 'もどる' });
      actions.push('back');

      const pick = await this.list({
        title: `${current.item.name}　Lv.${gl.gear_lv}/${cap}`,
        items: menuItems,
        x: 72,
        y: 66,
        w: 496,
        cancel: true,
        prompt: `突破段階: ${stars}（${gl.gear_asc}/${MAX_GEAR_ASC}）　EXP: ${gl.gear_lv >= cap ? 'MAX' : `${gl.gear_exp}/${gearExpToNext(gl.gear_lv)}`}\n${atCap ? (canAsc ? '上限に達しています。素材で限界突破しましょう！' : '最大レベルに到達しています。') : '強化素材を消費してレベルを上げられます。'}`,
        promptRect: { x: 40, y: H - 124, w: W - 80, h: 108 },
      });
      if (pick < 0 || actions[pick] === 'back') return;

      if (actions[pick] === 'levelup') {
        const draft: Record<string, number> = { enhance_shard: 0, enhance_crystal: 0, magic_crystal: 0 };
        let sel = 0;
        for (;;) {
          const totalExp = matDefs.reduce((s, m) => s + (draft[m.id] ?? 0) * m.spec.exp, 0);
          const totalCost = matDefs.reduce((s, m) => s + (draft[m.id] ?? 0) * m.spec.cost, 0);
          const sim = simulateGearLevelUp(gl.gear_lv, gl.gear_exp, gl.gear_asc, totalExp);
          const listItems: ListItem[] = [
            ...matDefs.map((m) => ({
              label: `${m.name}（+${m.spec.exp} EXP）`,
              right: `${draft[m.id] ?? 0} / 所持${matCount(m.id)}`,
              disabled: matCount(m.id) <= 0,
            })),
            { label: '選択をリセット' },
            { label: '強化を実行する！', right: `${totalCost} ${this.o.currencyName}`, disabled: totalExp <= 0 },
            { label: 'やめる' },
          ];
          const k = await this.list({
            title: `強化素材を選ぶ　予想: Lv.${gl.gear_lv}→${sim.lv}`,
            items: listItems,
            x: 56,
            y: 44,
            w: 528,
            start: sel,
            cancel: true,
            prompt: `投入EXP: +${totalExp}　費用: ${totalCost} ${this.o.currencyName}\n（決定で+1個追加・上限を超えない分だけ調整してください）`,
            promptRect: { x: 40, y: H - 118, w: W - 80, h: 102 },
          });
          if (k < 0 || k === matDefs.length + 2) break;
          sel = k;
          if (k < matDefs.length) {
            const m = matDefs[k];
            const have = matCount(m.id);
            if ((draft[m.id] ?? 0) < have) {
              draft[m.id] = (draft[m.id] ?? 0) + 1;
              this.sfx('cursor');
            } else {
              this.sfx('buzz');
            }
            continue;
          }
          if (k === matDefs.length) {
            matDefs.forEach((m) => {
              draft[m.id] = 0;
            });
            continue;
          }
          const sendMats: Record<string, number> = {};
          for (const [id, q] of Object.entries(draft)) if (q > 0) sendMats[id] = q;
          const res = await this.net(() => srv.gearLevelUp!(current.inv_id, sendMats));
          if (typeof res === 'string') {
            this.sfx('buzz');
            await this.say(res);
            continue;
          }
          this.o.profile = res.profile;
          inv = res.items;
          const updated = inv.find((x) => x.inv_id === current.inv_id);
          if (updated) current = updated;
          await this.push<void>(
            (r) =>
              new GearUpgradeAnimModal(
                {
                  mode: 'levelup',
                  name: current.item.name,
                  beforeLabel: `Lv.${res.prev_lv}`,
                  afterLabel: `Lv.${res.gear_lv}`,
                  subLabel: `+${res.added_exp} EXP（残高 ${res.balance.toLocaleString('ja-JP')} ${this.o.currencyName}）`,
                },
                r
              )
          );
          break;
        }
      } else if (actions[pick] === 'ascend') {
        const sp = GEAR_ASCENSION_SPECS[gl.gear_asc];
        const matLines = sp.materials
          .map((m) => {
            const nm = BASE_ITEM_DEFS.find((d) => d.id === m.item_id)?.name ?? m.item_id;
            return `${nm} ${matCount(m.item_id)}/${m.qty}`;
          })
          .join('・');
        const ok = await this.choose(
          `${current.item.name}を限界突破しますか？（上限 Lv.${sp.from_cap}→${sp.to_cap}）\n必要素材: ${matLines}\n費用: ${sp.cost} ${this.o.currencyName}`,
          ['限界突破する！', 'やめる'],
          true
        );
        if (ok !== 0) continue;
        const res = await this.net(() => srv.gearAscend!(current.inv_id));
        if (typeof res === 'string') {
          this.sfx('buzz');
          await this.say(res);
          continue;
        }
        this.o.profile = res.profile;
        inv = res.items;
        const updated = inv.find((x) => x.inv_id === current.inv_id);
        if (updated) current = updated;
        await this.push<void>(
          (r) =>
            new GearUpgradeAnimModal(
              {
                mode: 'ascend',
                name: current.item.name,
                beforeLabel: `上限 Lv.${res.prev_cap}`,
                afterLabel: `上限 Lv.${res.cap}`,
                subLabel: `突破段階 ★${res.gear_asc}（残高 ${res.balance.toLocaleString('ja-JP')} ${this.o.currencyName}）`,
              },
              r
            )
        );
      }
    }
  }

  /** サーバーの品物を装備する（武器・防具・魔装具・称号）・持ち物からレベルアップ＆限界突破 */
  private async gearMenu() {
    const srv = this.o.server;
    if (!srv) {
      await this.say('今はサーバーの装備を使えません。');
      return;
    }
    const slots: [EquipSlot, string][] = [
      ['weapon', '武器'],
      ['armor', '防具'],
      ['accessory', '魔装具'],
      ['title', '称号'],
    ];
    let sel = 0;
    for (;;) {
      const eq = this.o.profile?.equipment;
      const i = await this.list({
        title: 'そうび（装備変更・レベルアップ）',
        items: slots.map(([k, l]) => {
          const g = eq?.[k];
          return { label: l, right: g ? `${g.name}${this.formatGearTag(g)}` : 'なし' };
        }),
        x: 96,
        y: 70,
        w: 448,
        start: sel,
        cancel: true,
        desc: () => '選んだ装備の装着や、素材を使ったレベルアップ／限界突破ができます',
      });
      if (i < 0) return;
      sel = i;
      const [slot, label] = slots[i];
      const inv = await this.net(() => srv.inventory());
      if (typeof inv === 'string') {
        await this.say(inv);
        return;
      }
      const owned = inv.filter((o) => o.item.type === slot);
      if (!owned.length) {
        await this.say(`${label}を持っていません。\n購買の「サーバーショップ」やイベント報酬で手に入ります。`);
        continue;
      }
      const j = await this.list({
        title: `${label}を選ぶ`,
        items: [
          { label: 'はずす' },
          ...owned.map((o) => ({
            label: `${o.item.name}${this.formatGearTag({ ...o, type: o.item.type })}`,
            right: o.equipped ? '装備中' : statText(o.item),
          })),
        ],
        x: 64,
        y: 56,
        w: 512,
        rows: 7,
        cancel: true,
        desc: (k) => {
          if (k === 0) return '';
          const it = owned[k - 1].item;
          return `${it.desc}${it.min_rank !== 'none' ? `（${RPG_RANK_LABELS[it.min_rank]}以上）` : ''}`;
        },
      });
      if (j < 0) continue;
      if (j === 0) {
        const r = await this.net(() => srv.equip(slot, null));
        if (typeof r === 'string') {
          this.sfx('buzz');
          await this.say(r);
          continue;
        }
        this.o.profile = r;
        this.sfx('ok');
        continue;
      }
      const target = owned[j - 1];
      if (isGearType(target.item.type) && srv.gearLevelUp && srv.gearAscend) {
        const act = await this.choose(
          `${target.item.name}${this.formatGearTag({ ...target, type: target.item.type })}\n何をしますか？`,
          [target.equipped ? '装備をはずす' : '装備する', 'レベルアップ / 限界突破', 'やめる'],
          true
        );
        if (act === 0) {
          const r = await this.net(() => srv.equip(slot, target.equipped ? null : target.inv_id));
          if (typeof r === 'string') {
            this.sfx('buzz');
            await this.say(r);
            continue;
          }
          this.o.profile = r;
          this.sfx('ok');
        } else if (act === 1) {
          await this.upgradeGearMenu(target, inv);
        }
      } else {
        const r = await this.net(() => srv.equip(slot, target.inv_id));
        if (typeof r === 'string') {
          this.sfx('buzz');
          await this.say(r);
          continue;
        }
        this.o.profile = r;
        this.sfx('ok');
      }
    }
  }

  /** 購買の「サーバーショップ」（専門店別・派閥割引対応） */
  private async serverShop() {
    const srv = this.o.server;
    if (!srv) return;
    const data = await this.net(() => srv.shop());
    if (typeof data === 'string') {
      await this.say(data);
      return;
    }
    const cur = this.o.currencyName;
    if (!data.listings.length) {
      await this.say('サーバーショップには、まだ何も並んでいないよ。', '購買のおばちゃん');
      return;
    }
    const faction: RpgFactionState = data.faction ?? this.o.profile?.faction ?? 'none';
    let balance = data.balance;
    let shopSel = 0;
    for (;;) {
      const shopIdx = await this.list({
        title: `専門店を選ぶ　${balance} ${cur}`,
        items: PURCHASE_SHOP_IDS.map((sid) => {
          const cnt = data.listings.filter((l) => l.shop_id === sid).length;
          return { label: SHOP_DEFS[sid].name, right: `${cnt}件`, disabled: cnt === 0 };
        }),
        x: 70,
        y: 44,
        w: 500,
        rows: 8,
        start: shopSel,
        cancel: true,
        desc: (k) => SHOP_DEFS[PURCHASE_SHOP_IDS[k]].desc,
      });
      if (shopIdx < 0) return;
      shopSel = shopIdx;
      const sid = PURCHASE_SHOP_IDS[shopIdx];
      const ls = data.listings.filter((l) => l.shop_id === sid);
      let start = 0;
      for (;;) {
        const i = await this.list({
          title: `${SHOP_DEFS[sid].name}　${balance} ${cur}`,
          items: ls.map((l) => {
            const sold = l.stock !== null && l.stock <= 0;
            const rankOk = rankAtLeast(data.rank, l.min_rank);
            const facOk = !l.faction_only || faction === l.faction_only;
            const pay = l.discounted_price ?? l.price;
            const tag = l.discount_pct ? `(${l.discount_pct}%OFF) ` : '';
            const right = sold
              ? '売り切れ'
              : !facOk
                ? `${FACTION_DEFS[l.faction_only!].shortName}限定`
                : !rankOk
                  ? `${RPG_RANK_LABELS[l.min_rank]}以上`
                  : `${tag}${pay} ${cur}`;
            return {
              label: l.item.name,
              right,
              disabled: sold || !facOk || !rankOk || balance < pay,
            };
          }),
          x: 60,
          y: 50,
          w: 520,
          rows: 7,
          start,
          cancel: true,
          desc: (k) => `${ls[k].item.desc} ${statText(ls[k].item)}`.trim(),
        });
        if (i < 0) break;
        start = i;
        const l = ls[i];
        const pay = l.discounted_price ?? l.price;
        const disc = l.discount_pct ? `（派閥${l.discount_pct}%割引）` : '';
        const c = await this.choose(`${l.item.name}を ${pay} ${cur} ${disc}で買いますか？\n（サーバーの通貨で払います）`, ['買う', 'やめる'], true);
        if (c !== 0) continue;
        const r = await this.net(() => srv.buy(l.id));
        if (typeof r === 'string') {
          this.sfx('buzz');
          await this.say(r);
          continue;
        }
        balance = r.balance;
        if (l.stock !== null) l.stock--;
        this.sfx('chest');
        const where = whereText(r.item);
        await this.say(`${r.item.name}を手に入れた！\n${where}`);
      }
    }
  }

  /** 工房: 素材とレシピで作る・魔導書を読む */
  private async workshop() {
    const srv = this.o.server;
    if (!srv?.recipes || !srv.craft) return;
    for (;;) {
      const c = await this.choose('工房だよ。素材を持ってきたら、レシピで作ってあげる。', ['つくる', '魔導書を読む', 'やめる'], true);
      if (c === 0) await this.craftMenu();
      else if (c === 1) await this.readTomes();
      else return;
    }
  }

  private async craftMenu() {
    const srv = this.o.server!;
    const data = await this.net(() => srv.recipes!());
    if (typeof data === 'string') {
      await this.say(data);
      return;
    }
    if (!data.recipes.length) {
      await this.say('今は作れるレシピが無いみたい。', '工房');
      return;
    }
    const cur = this.o.currencyName;
    const name = (id: string) => data.items[id]?.name ?? id;
    let start = 0;
    for (;;) {
      const rs = data.recipes;
      const enough = (r: RpgRecipe) => r.inputs.every((i) => (data.have[i.item_id] ?? 0) >= i.qty);
      const i = await this.list({
        title: `工房　${data.balance} ${cur}`,
        items: rs.map((r) => {
          const rankOk = rankAtLeast(data.rank, r.min_rank);
          return {
            label: `${name(r.output.item_id)}${r.output.qty > 1 ? ` ×${r.output.qty}` : ''}`,
            right: !rankOk ? `${RPG_RANK_LABELS[r.min_rank]}以上` : !enough(r) ? '素材不足' : r.cost > 0 ? `${r.cost} ${cur}` : 'つくれる',
            disabled: !rankOk || !enough(r) || data.balance < r.cost,
          };
        }),
        x: 60,
        y: 40,
        w: 520,
        rows: 7,
        start,
        cancel: true,
        desc: (k) =>
          rs[k].inputs.map((x) => `${name(x.item_id)} ${data.have[x.item_id] ?? 0}/${x.qty}`).join('・') + (rs[k].cost > 0 ? `・${rs[k].cost} ${cur}` : ''),
      });
      if (i < 0) return;
      start = i;
      const r = rs[i];
      const ok = await this.choose(`${name(r.output.item_id)}を作りますか？\n（素材を使います）`, ['つくる', 'やめる'], true);
      if (ok !== 0) continue;
      const res = await this.net(() => srv.craft!(r.id));
      if (typeof res === 'string') {
        this.sfx('buzz');
        await this.say(res);
        continue;
      }
      for (const x of r.inputs) data.have[x.item_id] = Math.max(0, (data.have[x.item_id] ?? 0) - x.qty);
      if (res.balance !== null) data.balance = res.balance;
      this.sfx('chest');
      if (res.item.type === 'tome') {
        await this.say(`${res.item.name}ができた！`);
        const read = await this.choose('今すぐ読んで、魔法を覚えますか？', ['覚える', 'あとで'], true);
        if (read === 0) await this.readTomes(res.item.id);
      } else {
        await this.say(`${res.item.name}ができた！\n${whereText(res.item)}`);
      }
    }
  }

  /** 持っている魔導書を読む（onlyId を渡すとその魔導書を1冊だけ） */
  private async readTomes(onlyId?: string) {
    const srv = this.o.server!;
    if (!srv.learn) return;
    const inv = await this.net(() => srv.inventory());
    if (typeof inv === 'string') {
      await this.say(inv);
      return;
    }
    const tomes = inv.filter((o) => o.item.type === 'tome' && (!onlyId || o.item.id === onlyId));
    if (!tomes.length) {
      await this.say('魔導書を持っていない。');
      return;
    }
    let pick = tomes[0];
    if (!onlyId) {
      const i = await this.list({
        title: '魔導書を読む',
        items: tomes.map((o) => ({ label: o.item.name, right: o.item.spell ? `MP${o.item.spell.mp}` : '' })),
        x: 120,
        y: 40,
        w: 400,
        rows: 6,
        cancel: true,
        desc: (k) => tomes[k].item.spell?.desc ?? tomes[k].item.desc,
      });
      if (i < 0) return;
      pick = tomes[i];
    }
    const r = await this.net(() => srv.learn!(pick.inv_id));
    if (typeof r === 'string') {
      this.sfx('buzz');
      await this.say(r);
      return;
    }
    this.o.profile = r.profile;
    this.sfx('level');
    await this.say(`${pick.item.name}を読んだ！\n魔法「${r.spell.name}」を覚えた！`);
  }

  /** VC レベルが下がって振り分けが白紙に戻ったときのお知らせ（1回だけ） */
  private async resetNotice() {
    if (!this.o.profile?.reset_notice) return;
    this.o.profile = { ...this.o.profile, reset_notice: false };
    await this.say('VCレベルが変わったため、能力ポイントを白紙に戻しました。\nメニューの「のうりょく」から振り直してください。');
  }

  /** 戦闘中なら選んだ魔法の id を返す（使うのは呼んだ側） */
  async spellMenu(inBattle: boolean): Promise<string | null> {
    const ids = this.spells();
    if (!ids.length) {
      await (inBattle ? this.bmsg('まだ魔法を覚えていない。') : this.say('まだ魔法を覚えていない。'));
      return null;
    }
    for (;;) {
      const i = await this.list({
        title: `まほう　MP ${this.save.mp}/${this.stats().maxmp}`,
        items: ids.map((id) => {
          const sp = this.spellDef(id);
          const usable = this.save.mp >= sp.mp && (inBattle || sp.kind === 'heal');
          return { label: sp.name, right: `${sp.mp}`, disabled: !usable };
        }),
        x: inBattle ? 16 : 120,
        y: inBattle ? 96 : 40,
        w: 360,
        rows: 6,
        desc: (i) => this.spellDef(ids[i]).desc,
      });
      if (i < 0) return null;
      const id = ids[i];
      if (inBattle) return id;
      const sp = this.spellDef(id);
      const st = this.stats();
      this.save.mp -= sp.mp;
      const before = this.save.hp;
      this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round((sp.power + st.mag * 0.8) * (this.o.profile?.heal_rate ?? 1)));
      this.sfx('heal');
      await this.say(`${this.name}は${sp.name}を唱えた！\nHPが ${this.save.hp - before} 回復した。`);
    }
  }

  private async loadServerConsumables(): Promise<RpgOwnedItem[]> {
    const srv = this.o.server;
    if (!srv?.useConsumable) return [];
    const inv = await this.net(() => srv.inventory());
    if (typeof inv === 'string') return [];
    return inv.filter((o) => o.item.type === 'consumable' && o.qty > 0 && o.item.effect);
  }

  async itemMenu(inBattle: boolean): Promise<boolean> {
    const ids = Object.keys(this.save.items).filter((k) => ITEMS[k] && this.save.items[k] > 0);
    const srvItems = !inBattle ? await this.loadServerConsumables() : [];
    const entries: ({ kind: 'story'; id: string } | { kind: 'srv'; owned: RpgOwnedItem })[] = [
      ...ids.map((id) => ({ kind: 'story' as const, id })),
      ...srvItems.map((owned) => ({ kind: 'srv' as const, owned })),
    ];
    if (!entries.length) {
      await (inBattle ? this.bmsg('道具を持っていない。') : this.say('道具を持っていない。'));
      return false;
    }
    const i = await this.list({
      title: 'どうぐ',
      items: entries.map((e) => {
        if (e.kind === 'story') return { label: ITEMS[e.id].name, right: `×${this.save.items[e.id]}` };
        const battleOnly = isBattleOnlyEffect(e.owned.item.effect);
        return {
          label: e.owned.item.name,
          right: battleOnly ? `戦闘のみ ×${e.owned.qty}` : `×${e.owned.qty}`,
          disabled: battleOnly,
        };
      }),
      x: inBattle ? 16 : 100,
      y: inBattle ? 96 : 40,
      w: 440,
      rows: 7,
      desc: (idx) => {
        const e = entries[idx];
        if (e.kind === 'story') return ITEMS[e.id].desc;
        return `${e.owned.item.desc} ${statText(e.owned.item)}`.trim();
      },
    });
    if (i < 0) return false;
    const picked = entries[i];
    const st = this.stats();
    if (picked.kind === 'story') {
      const it = ITEMS[picked.id];
      this.save.items[picked.id]--;
      if (this.save.items[picked.id] <= 0) delete this.save.items[picked.id];
      const hp0 = this.save.hp;
      const mp0 = this.save.mp;
      if (it.hp) this.save.hp = Math.min(st.maxhp, this.save.hp + it.hp);
      if (it.mp) this.save.mp = Math.min(st.maxmp, this.save.mp + it.mp);
      this.sfx('heal');
      const parts = [];
      if (this.save.hp > hp0) parts.push(`HPが ${this.save.hp - hp0}`);
      if (this.save.mp > mp0) parts.push(`MPが ${this.save.mp - mp0}`);
      const msg = `${this.name}は${it.name}を使った！\n${parts.length ? parts.join('、') + ' 回復した。' : 'しかし何も起こらなかった。'}`;
      if (inBattle) await this.bmsg(msg, 1100);
      else await this.say(msg);
      return true;
    }
    const r = await this.net(() => this.o.server!.useConsumable!(picked.owned.inv_id, { inBattle: false, isBoss: false }));
    if (typeof r === 'string') {
      this.sfx('buzz');
      await this.say(r);
      return false;
    }
    const hp0 = this.save.hp;
    const mp0 = this.save.mp;
    if (r.effect.hp) this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round(r.effect.hp * (this.o.profile?.heal_rate ?? 1)));
    if (r.effect.mp) this.save.mp = Math.min(st.maxmp, this.save.mp + r.effect.mp);
    this.sfx('heal');
    const parts = [];
    if (this.save.hp > hp0) parts.push(`HPが ${this.save.hp - hp0}`);
    if (this.save.mp > mp0) parts.push(`MPが ${this.save.mp - mp0}`);
    if (r.effect.cure) parts.push('状態が整った');
    await this.say(`${this.name}は${r.item.name}を使った！\n${parts.length ? parts.join('、') + (r.effect.cure && parts.length === 1 ? '。' : ' 回復した。') : 'しかし何も起こらなかった。'}`);
    return true;
  }

  // ───────────────────────── 闘技場（PvP） ─────────────────────────

  /** 闘技場の受付 */
  async arena() {
    const srv = this.o.server;
    const clerk = this.npcName('arena_clerk', '闘技場の受付');
    if (!srv?.pvp || !srv.pvpStart || !srv.pvpAct || !srv.pvpOptOut) {
      await this.say('ここは闘技場。……今日はお休みです。', clerk);
      return;
    }
    for (;;) {
      const o = await this.net(() => srv.pvp!());
      if (typeof o === 'string') {
        await this.say(o, clerk);
        return;
      }
      if (o.active) {
        await this.say(
          o.active.status === 'waiting'
            ? '応答待ちのリアルタイム対戦があります。状況を確認します！'
            : '前の対戦がまだ終わっていません。続きから戦いましょう！',
          clerk
        );
        await this.pvpFight(o.active);
        continue;
      }
      if (o.incoming && o.incoming.length > 0 && srv.pvpRespond) {
        const inc = o.incoming[0];
        const ans = await this.choose(
          `${inc.name}（Lv.${inc.lv}・${ATTRS[inc.attr].name}属性・強さ${inc.power}）から\nリアルタイム対戦の申し込みが届いています！`,
          ['受ける', '断る', 'あとにする'],
          true
        );
        if (ans === 0) {
          const v = await this.net(() => srv.pvpRespond!(inc.match_id, 'accept'));
          if (typeof v === 'string') {
            await this.say(v, clerk);
          } else {
            await this.pvpFight(v);
          }
          continue;
        }
        if (ans === 1) {
          const r = await this.net(() => srv.pvpRespond!(inc.match_id, 'decline'));
          await this.say(typeof r === 'string' ? r : '対戦の申し込みを断りました。', clerk);
          continue;
        }
      }
      const opts = ['挑む', '戦績とランキング', o.opt_out ? '挑戦を受ける' : '挑戦を受けない', 'やめる'];
      const c = await this.choose(
        `闘技場へようこそ！\n（あなたの戦績 ${o.record.wins}勝 ${o.record.losses}敗）\n今は、ほかの人からの挑戦を${o.opt_out ? '受けない設定です。' : '受けています。'}`,
        opts,
        true
      );
      if (c < 0 || c === 3) {
        await this.say('またのお越しを！', clerk);
        return;
      }
      if (c === 1) {
        const lines = o.ranking.map((r, i) => `${i + 1}. ${r.name}　${r.wins}勝${r.losses}敗（${r.rate}%）`);
        const pages = [`あなたの戦績は ${o.record.wins}勝 ${o.record.losses}敗${o.record.draws ? ` ${o.record.draws}分` : ''} です。`];
        if (!lines.length) pages.push('ランキングには、まだ誰も載っていません。');
        for (let i = 0; i < lines.length; i += 3) pages.push(`【ランキング】\n${lines.slice(i, i + 3).join('\n')}`);
        await this.say(pages, clerk);
        continue;
      }
      if (c === 2) {
        const r = await this.net(() => srv.pvpOptOut!(!o.opt_out));
        await this.say(
          typeof r === 'string'
            ? r
            : o.opt_out
              ? 'これで、ほかの人から挑まれるようになりました。'
              : 'これで、ほかの人から挑まれなくなりました。（オンの間は、あなたからも挑めません）',
          clerk
        );
        continue;
      }
      if (o.opt_out) {
        await this.say('「挑戦を受けない」がオンのままでは挑めません。先にオフにしてください。', clerk);
        continue;
      }
      if (!o.opponents.length) {
        await this.say('今は挑める相手がいません。', clerk);
        continue;
      }
      const i = await this.list({
        title: `だれに挑む？（同じ相手は1日${o.daily_limit}回まで）`,
        items: o.opponents.map((p) => ({
          label: `${p.name} (Lv.${p.lv})`,
          right: `強さ${p.power} / ${p.wins}勝${p.losses}敗`,
          disabled: p.left_today <= 0,
        })),
        x: 16,
        y: 40,
        w: 560,
        rows: 8,
        desc: (k) => {
          const op = o.opponents[k];
          return `${ATTRS[op.attr].name}属性 Lv.${op.lv} HP:${op.stats.hp} 攻:${op.stats.atk} 魔:${op.stats.mag} 防:${op.stats.def} 速:${op.stats.spd} 残り${op.left_today}回`;
        },
      });
      if (i < 0) continue;
      const target = o.opponents[i];
      const modePick = await this.choose(
        `${target.name}（Lv.${target.lv}・強さ${target.power}）との対戦方法を選んでください。`,
        ['AI対戦（すぐ戦う）', 'リアルタイム対戦（相手を待つ）', 'やめる'],
        true
      );
      if (modePick < 0 || modePick === 2) continue;
      const mode: PvpMode = modePick === 1 ? 'realtime' : 'ai';
      const v = await this.net(() => srv.pvpStart!(target.user_id, mode));
      if (typeof v === 'string') {
        await this.say(v, clerk);
        continue;
      }
      await this.say(
        mode === 'realtime'
          ? [
              `${v.foe.name}さん（Lv.${v.foe.lv ?? target.lv}）にリアルタイム対戦を申し込みました！`,
              '相手が承諾すると戦闘が始まります。',
            ]
          : [
              `${v.foe.name}さん（Lv.${v.foe.lv ?? target.lv}）とのAI対戦です。相手のレベル・強さが反映されます。`,
              '回復薬は使えません。……はじめ！',
            ],
        clerk
      );
      await this.pvpFight(v);
    }
  }

  /** 闘技場の対戦。勝敗はサーバーが計算し、ここは結果を見せるだけ（ストーリーの HP・MP は変えない） */
  private async pvpFight(start: PvpView) {
    const srv = this.o.server!;
    let v = start;
    const foe: BEnemy = {
      key: 'pvp',
      def: ENEMIES.dummy,
      name: v.foe.name,
      hp: v.foe.hp,
      maxhp: v.foe.maxhp,
      atk: v.foe.atk,
      df: v.foe.def,
      mag: v.foe.mag,
      spd: v.foe.spd,
      flash: 0,
      dying: 0,
      alive: v.foe.hp > 0,
      img: buildPerson(ATTRS[v.foe.attr].look)[0][0],
    };
    this.sfx('buzz');
    await this.fadeTo(1);
    this.battle = { enemies: [foe], bg: 'hall', popups: [], shake: 0, burst: null, usedFriends: new Set(), target: null, boss: true, pvp: { ...v.me } };
    this.mode = 'battle';
    await this.fadeTo(0);
    const b = this.battle;
    const mySide: PvpSide = v.my_side ?? 'a';
    // リアルタイム対戦: 相手の承諾待ち
    if (v.mode === 'realtime' && v.status === 'waiting') {
      await this.bmsg(`${v.foe.name}さんの応答を待っています…（最大10分・戻るでキャンセル確認）`, 600);
      let cancelledByUser = false;
      for (;;) {
        if (this.destroyed) return;
        for (let k = 0; k < 10; k++) {
          if (this.destroyed) return;
          if (this.input.hit('b')) {
            const ok = await this.choose('リアルタイム対戦の申し込みを取り消しますか？', ['取り消す', '待ち続ける'], true);
            if (ok === 0) {
              if (srv.pvpRespond) await this.net(() => srv.pvpRespond!(v.match_id, 'cancel'));
              cancelledByUser = true;
              break;
            }
          }
          await this.wait(150);
        }
        if (cancelledByUser) break;
        if (!srv.pvpMatch) break;
        const polled = await srv.pvpMatch(v.match_id);
        if (typeof polled === 'string') continue;
        v = polled;
        b.pvp = { ...v.me };
        foe.hp = v.foe.hp;
        if (v.status !== 'waiting') break;
      }
      if (cancelledByUser || v.status === 'cancelled') {
        await this.bmsg('リアルタイム対戦はキャンセルされました。', 1200);
        await this.fadeTo(1);
        this.battle = null;
        this.mode = 'field';
        await this.fadeTo(0);
        return;
      }
    }
    await this.bmsg(`${v.foe.name}（Lv.${v.foe.lv ?? PVP_BASE_LEVEL}・${ATTRS[v.foe.attr].name}属性）が 立ちはだかった！`, 1000);
    while (!v.over && v.status !== 'cancelled') {
      if (this.destroyed) return;
      if (v.mode === 'realtime' && v.waiting_for === 'foe_move') {
        await this.bmsg(`${v.foe.name}さんの行動を待っています…`, 300);
        const startTurn = v.turn;
        let pollFailed = false;
        for (;;) {
          if (this.destroyed) return;
          await this.wait(1500);
          if (this.destroyed) return;
          if (!srv.pvpMatch) {
            pollFailed = true;
            break;
          }
          const polled = await srv.pvpMatch(v.match_id);
          if (typeof polled === 'string') continue;
          if (polled.status === 'cancelled') {
            v = polled;
            break;
          }
          if (polled.turn > startTurn || polled.over) {
            if (polled.last_events?.length) {
              await this.pvpShow(b, foe, polled.last_events, mySide);
            }
            v = polled;
            b.pvp = { ...v.me };
            foe.hp = v.foe.hp;
            foe.alive = v.foe.hp > 0;
            break;
          }
        }
        if (pollFailed) break;
        continue;
      }
      const move = await this.pvpCommand(b.pvp!);
      if (!move) continue;
      const r = await this.net(() => srv.pvpAct!(v.match_id, move));
      if (typeof r === 'string') {
        await this.bmsg(`${r}\n（闘技場の受付で、続きから戦えます）`, 1800);
        break;
      }
      if (r.events.length) {
        await this.pvpShow(b, foe, r.events, mySide);
      }
      v = r.view;
      b.pvp = { ...v.me };
      foe.hp = v.foe.hp;
      foe.alive = v.foe.hp > 0;
    }
    if (v.status === 'cancelled') {
      await this.bmsg('対戦はキャンセルされました。', 1200);
    }
    if (v.over) {
      if (v.result === 'win') {
        this.sfx('win');
        await this.bmsg(`${v.foe.name}に 勝った！`, 1400);
      } else if (v.result === 'lose') await this.bmsg(`${v.foe.name}に 負けてしまった……`, 1400);
      else await this.bmsg('引き分けだった！', 1400);
    }
    await this.fadeTo(1);
    this.battle = null;
    this.mode = 'field';
    await this.fadeTo(0);
  }

  private async pvpCommand(me: PvpFighterState): Promise<PvpMove | null> {
    const c = await this.list({
      items: [{ label: 'こうげき' }, { label: 'まほう', disabled: !me.spells.length }, { label: 'ぼうぎょ' }, { label: 'こうさん' }],
      x: 16,
      y: H - 196,
      w: 170,
      cancel: false,
      prompt: `${me.name}は どうする？\n（ぼうぎょ: 受けるダメージ半分・MPが少し回復）`,
      promptRect: { x: 192, y: H - 196, w: W - 208, h: 180 },
    });
    if (c === 0) return { kind: 'attack' };
    if (c === 1) {
      const i = await this.list({
        title: `まほう　MP ${me.mp}/${me.maxmp}`,
        items: me.spells.map((sp) => ({ label: sp.name, right: `MP ${sp.mp}`, disabled: sp.mp > me.mp })),
        x: 16,
        y: 96,
        w: 360,
        rows: 6,
        desc: (k) => (me.spells[k].kind === 'heal' ? `HPを回復（威力 ${me.spells[k].power}）` : `相手を攻撃（威力 ${me.spells[k].power}）`),
      });
      return i < 0 ? null : { kind: 'spell', spell_id: me.spells[i].id };
    }
    if (c === 2) return { kind: 'guard' };
    const ok = await this.choose('本当に降参しますか？（負けになります）', ['降参する', 'やめる'], true);
    return ok === 0 ? { kind: 'surrender' } : null;
  }

  /** サーバーから返ってきた出来事を順に見せる */
  private async pvpShow(b: BattleState, foe: BEnemy, events: PvpEvent[], mySide: PvpSide = 'a') {
    const me = b.pvp!;
    const isMe = (by: 'a' | 'b') => by === mySide;
    const otherSide = (by: 'a' | 'b'): 'a' | 'b' => (by === 'a' ? 'b' : 'a');
    const who = (by: 'a' | 'b') => (isMe(by) ? me.name : foe.name);
    const hitMe = async (dmg: number) => {
      me.hp = Math.max(0, me.hp - dmg);
      b.shake = 300;
      this.sfx('damage');
      await this.bmsg(`${me.name}は ${dmg} のダメージを受けた！`, 800);
    };
    const hitFoe = async (dmg: number, color?: string) => {
      this.hitEnemy(b, foe, dmg, color);
      this.sfx('hit');
      await this.bmsg(`${foe.name}に ${dmg} のダメージ！`, 800);
    };
    const clampEndure = (by: 'a' | 'b') => {
      if (isMe(by)) foe.hp = Math.max(1, foe.hp);
      else me.hp = Math.max(1, me.hp);
    };
    for (const e of events) {
      if (e.t === 'guard') {
        if (isMe(e.by)) me.mp += e.mp;
        await this.bmsg(`${who(e.by)}は 身を守っている。${e.mp ? `（MPが ${e.mp} 回復）` : ''}`, 800);
      } else if (e.t === 'surrender') {
        await this.bmsg(`${who(e.by)}は 降参した。`, 900);
      } else if (e.t === 'miss') {
        await this.bmsg(`${who(e.by)}の こうげき！`, 450);
        await this.bmsg(`${who(otherSide(e.by))}は ひらりと身をかわした！`, 700);
      } else if (e.t === 'attack') {
        await this.bmsg(`${who(e.by)}の こうげき！${e.crit ? '　会心の一撃！' : ''}`, 500);
        if (isMe(e.by)) await hitFoe(e.dmg);
        else await hitMe(e.dmg);
        if (e.endured) {
          clampEndure(e.by);
          await this.bmsg(`${who(otherSide(e.by))}は 不動の加護で HP1 で踏みとどまった！`, 900);
        }
      } else if (e.t === 'spell') {
        if (isMe(e.by)) me.mp = Math.max(0, me.mp - (me.spells.find((x) => x.id === e.spell_id)?.mp ?? 0));
        await this.bmsg(`${who(e.by)}は ${e.name}を唱えた！`, 600);
        if (e.heal !== undefined) {
          if (isMe(e.by)) me.hp = Math.min(me.maxhp, me.hp + e.heal);
          else foe.hp = Math.min(foe.maxhp, foe.hp + e.heal);
          this.sfx('heal');
          await this.bmsg(`${who(e.by)}の HPが ${e.heal} 回復した！`, 900);
        } else if (e.dmg !== undefined) {
          this.sfx('magic');
          b.burst = { color: e.color, t: 500, x: isMe(e.by) ? this.enemyX(0, 1) : W / 2, y: isMe(e.by) ? FLOOR - 80 : 60, all: false };
          await this.wait(350);
          if (isMe(e.by)) await hitFoe(e.dmg, e.color);
          else await hitMe(e.dmg);
          if (e.endured) {
            clampEndure(e.by);
            await this.bmsg(`${who(otherSide(e.by))}は 不動の加護で HP1 で踏みとどまった！`, 900);
          }
        }
        if (e.self_heal) {
          if (isMe(e.by)) me.hp = Math.min(me.maxhp, me.hp + e.self_heal);
          else foe.hp = Math.min(foe.maxhp, foe.hp + e.self_heal);
          this.sfx('heal');
          await this.bmsg(`${who(e.by)}の HPが ${e.self_heal} 回復した！`, 800);
        }
        if (e.buff === 'atk') await this.bmsg(`${who(e.by)}の 攻魔が上がった！`, 700);
        else if (e.buff === 'def') await this.bmsg(`${who(e.by)}の 防御が上がった！`, 700);
        if (e.debuff) await this.bmsg(`${who(otherSide(e.by))}は 弱体化した！`, 700);
      } else if (e.t === 'timeout') {
        await this.bmsg('時間切れ！ 残りの HP の多さで勝負が決まる。', 1100);
      }
      if (foe.hp <= 0 && foe.alive) {
        foe.alive = false;
        foe.dying = 500;
      }
    }
  }

  /** 無限迷宮のアイテムIDを日本語名へ変換する */
  private labyrinthItemName(itemId: string): string {
    return BASE_ITEM_DEFS.find((d) => d.id === itemId)?.name ?? itemId;
  }

  /** 無限迷宮の敵名から既存のドット絵定義を選ぶ */
  private labyrinthEnemyDef(name: string, boss: boolean): EnemyDef {
    const baseName = name.replace(/\s*\(B\d+F\)$/, '');
    const map: Record<string, EnemyDef> = {
      迷宮の影兵: ENEMIES.shadow,
      毒霧の魔花: ENEMIES.mushroom,
      封魔の石像: ENEMIES.gargoyle,
      虚脱の亡霊: ENEMIES.wisp,
      '迷宮の角獣・ミノタウロス': ENEMIES.guardian,
      '深紅の双頭蛇・ヒドラ': ENEMIES.gargoyle,
      '封鎖の騎士・センチネル': ENEMIES.golem,
      '迷宮の番人・アークゴーレム': ENEMIES.golem,
      '深層の呪術王・ヴェノム': ENEMIES.guardian,
      星封の魔導騎士: ENEMIES.nox,
    };
    return map[baseName] ?? (boss ? ENEMIES.golem : ENEMIES.shadow);
  }

  /** 無限迷宮の状態異常テキスト */
  private labyrinthStatusText(status: Partial<Record<EndgameStatusType, number>> | undefined): string {
    if (!status) return '';
    const parts = (Object.keys(STATUS_LABELS) as EndgameStatusType[])
      .filter((k) => (status[k] ?? 0) > 0)
      .map((k) => `${STATUS_LABELS[k]}(${status[k]})`);
    return parts.join('・');
  }

  /** 無限迷宮の報酬サマリー文 */
  private labyrinthRewardText(
    currency: number,
    items: { item_id: string; qty: number }[],
    defeated: boolean
  ): string {
    const itemText = items.length
      ? items.map((x) => `${this.labyrinthItemName(x.item_id)}×${x.qty}`).join('、')
      : 'なし';
    const head = defeated
      ? '力尽きて迷宮から帰還した……（獲得報酬の50%を持ち帰り）'
      : '無事に帰還し、すべての報酬を持ち帰った！';
    return `${head}\n通貨: +${currency} ${this.o.currencyName}\nアイテム: ${itemText}`;
  }

  /** 第3章セーブ同期前のエラーを自動で1回救済する */
  private async syncEndgameCall<T>(fn: () => Promise<T | string>): Promise<T | string> {
    let r = await this.net(fn);
    if (typeof r === 'string' && this.save.chapter >= 3 && r.includes('第3章')) {
      await this.saveGame();
      r = await this.net(fn);
    }
    return r;
  }

  /** ログ配列の12行上限を考慮して新規追加分を抽出する */
  private diffLogs(prev: string[], next: string[]): string[] {
    if (!next.length) return [];
    const lastPrev = prev[prev.length - 1];
    const idx = lastPrev ? next.lastIndexOf(lastPrev) : -1;
    if (idx >= 0) return next.slice(idx + 1);
    return next.slice(Math.max(0, next.length - 2));
  }

  /** 無限迷宮のハブ（古の迷宮最奥の門番から呼ばれる） */
  async labyrinth() {
    const keeper = '迷宮の門番';
    const srv = this.o.server;
    if (!srv?.labyrinth || !srv.labyrinthAct) {
      await this.say('サーバーに接続できないため、今は無限迷宮に入れないようだ。', keeper);
      return;
    }
    const view = await this.syncEndgameCall(() => srv.labyrinth!());
    if (typeof view === 'string') {
      await this.say(view, keeper);
      return;
    }
    let cur: LabyrinthView = view;
    for (;;) {
      if (this.destroyed) return;
      const limitLabel = cur.daily_limit === 0 ? '無制限' : `残り ${cur.left_today}/${cur.daily_limit} 回`;
      const run = cur.run;
      const canContinue = !run && !!(cur.resume_floor && cur.resume_floor > 1);
      const actions: ('resume' | 'continue' | 'fresh' | 'ranking' | 'exit')[] = [];
      const items: ListItem[] = [];

      if (run) {
        items.push({ label: `探索を再開する（第${run.floor}階層）` });
        actions.push('resume');
      } else if (canContinue) {
        items.push({ label: `続きから挑む（B${cur.resume_floor}Fから）`, right: limitLabel, disabled: cur.left_today <= 0 });
        actions.push('continue');
        items.push({ label: '初めから挑む（B1Fから）', right: limitLabel, disabled: cur.left_today <= 0 });
        actions.push('fresh');
      } else {
        items.push({ label: '無限迷宮に挑戦する', right: limitLabel, disabled: cur.left_today <= 0 });
        actions.push('fresh');
      }
      items.push({ label: 'ランキングを見る' });
      actions.push('ranking');
      items.push({ label: run ? '今は戻る' : 'やめる' });
      actions.push('exit');

      const bestText = cur.best_floor > 0 ? `最高記録：第${cur.best_floor}階層` : '最高記録：未挑戦';
      const c = await this.list({
        title: `無限迷宮　${bestText}`,
        items,
        x: 84,
        y: 72,
        w: 472,
        prompt: run
          ? `中断中の探索（第${run.floor}階層・HP ${run.hp}/${run.maxhp}）があります。\n続きから挑むことができます。`
          : canContinue
            ? `前回の安全帰還記録（B${cur.resume_floor}Fから再開可能）があります。\n続きから挑むか、B1Fから挑むかを選んでください。\n本日の挑戦：${limitLabel}　所持鍵束：${cur.key_count}個`
            : `古の迷宮のさらに奥へ広がる深淵。\n本日の挑戦：${limitLabel}　所持鍵束：${cur.key_count}個`,
        promptRect: { x: 40, y: H - 128, w: W - 80, h: 112 },
      });
      if (c < 0 || actions[c] === 'exit') return;
      const act = actions[c];
      if (act === 'ranking') {
        if (!cur.ranking.length) {
          await this.say('まだ踏破記録がないようだ。最初の挑戦者になろう。', keeper);
          continue;
        }
        await this.list({
          title: '無限迷宮 ランキング（上位10名）',
          items: cur.ranking.map((r, idx) => ({
            label: `${idx + 1}位 ${r.name}`,
            right: `B${r.best_floor}F`,
          })),
          x: 110,
          y: 56,
          w: 420,
          rows: 8,
        });
        continue;
      }
      if (act === 'resume') {
        const next = await this.labyrinthExplore(cur);
        if (!next) return;
        cur = next;
        continue;
      }
      const mode = act === 'continue' ? 'continue' : 'fresh';
      const res = await this.net(() => srv.labyrinthAct!({ action: 'start', mode }));
      if (typeof res === 'string') {
        await this.say(res, keeper);
        continue;
      }
      this.sfx('heal');
      await this.say(res.message || '無限迷宮の探索を開始した！', keeper);
      const next = await this.labyrinthExplore(res.view);
      if (!next) return;
      cur = next;
    }
  }

  /** 無限迷宮の階層探索ループ（ルート選択・階層クリア・戦闘遷移） */
  private async labyrinthExplore(initial: LabyrinthView): Promise<LabyrinthView | null> {
    const srv = this.o.server!;
    let view = initial;
    const prevMode = this.mode;
    this.mode = 'labyrinth';
    try {
      while (view.run && !this.destroyed) {
      const run = view.run;
      if (run.phase === 'battle' && run.enemy) {
        this.labScene = null;
        const bRes = await this.labyrinthBattle(view);
        if (!bRes) return null;
        view = bRes.view;
        if (bRes.paused) return view;
        if (bRes.finished) {
          await this.say(this.labyrinthRewardText(bRes.finished.currency, bRes.finished.items, bRes.finished.defeated));
          return view;
        }
        continue;
      }

      const statusText = this.labyrinthStatusText(run.status);
      const pendingItemsText = Object.entries(run.pending_items)
        .filter(([, qty]) => qty > 0)
        .map(([id, qty]) => `${this.labyrinthItemName(id)}×${qty}`)
        .join('・');
      const lastLog = run.logs[run.logs.length - 1] ?? '';

      const canLight = view.faction === 'light' && !run.light_heal_used;
      const canThunder = view.faction === 'thunder' && run.thunder_extra_left > 0 && run.phase === 'floor_clear';

      type LabChoice =
        | { kind: 'route'; id: string; kind_hint: string | null; label: string }
        | { kind: 'next_floor' }
        | { kind: 'light_heal' }
        | { kind: 'thunder_extra' }
        | { kind: 'retreat' }
        | { kind: 'pause' };

      const choices: { label: string; right?: string; desc?: string; data: LabChoice }[] = [];
      if (run.phase === 'choose') {
        for (const rt of run.routes) {
          const badge = rt.danger_hint ? '危険' : rt.kind_hint === 'spring' ? '回復' : rt.kind_hint === 'locked_chest' ? '鍵' : undefined;
          choices.push({
            label: rt.label,
            right: badge,
            desc: rt.detail_hint ?? '進んでみないと中身は分からない分岐。',
            data: { kind: 'route', id: rt.id, kind_hint: rt.kind_hint, label: rt.label },
          });
        }
      } else if (run.phase === 'floor_clear') {
        choices.push({
          label: `第${run.floor + 1}階層へ進む`,
          desc: (run.floor + 1) % 5 === 0 ? '次の階層には守護ボスが待ち受けている！' : 'さらに深い階層へ踏み入る。',
          data: { kind: 'next_floor' },
        });
      }
      if (canLight) {
        choices.push({
          label: '光の特権：導きの祈り',
          right: 'HP+40%',
          desc: '1回の挑戦につき1度だけHPを40%回復する。',
          data: { kind: 'light_heal' },
        });
      }
      if (canThunder) {
        choices.push({
          label: '雷の特権：閃光ステップ',
          right: `残${run.thunder_extra_left}`,
          desc: 'HP/MPを15%回復し、追加の通貨・素材を獲得する。',
          data: { kind: 'thunder_extra' },
        });
      }
      if (run.phase === 'floor_clear') {
        choices.push({
          label: '安全に帰還する',
          right: '報酬100%',
          desc: `報酬を持ち帰って終えます（次回 B${run.floor + 1}F から続きに挑めます）。`,
          data: { kind: 'retreat' },
        });
      }
      choices.push({
        label: '一時中断して戻る',
        desc: '進行状況はサーバーに保存され、いつでも続きから再開できる。',
        data: { kind: 'pause' },
      });

      const spotCount = choices.length;
      const stageLeft = 96;
      const stageRight = W - 96;
      const spotX = (i: number) =>
        spotCount <= 1 ? W / 2 : Math.round(stageLeft + ((stageRight - stageLeft) * i) / (spotCount - 1));
      const initialIdx = this.labScene && this.labScene.floor === run.floor && this.labScene.phase === run.phase
        ? Math.min(this.labScene.targetIdx, spotCount - 1)
        : 0;
      const startActorX = this.labScene ? this.labScene.actorX : spotX(initialIdx);
      this.labScene = {
        floor: run.floor,
        phase: run.phase === 'floor_clear' ? 'floor_clear' : 'choose',
        statusText,
        hpText: `HP ${run.hp}/${run.maxhp}  MP ${run.mp}/${run.maxmp}`,
        rewardText: `獲得予定: ${run.pending_currency} ${this.o.currencyName}${pendingItemsText ? ` / ${pendingItemsText}` : ''}`,
        lastLog,
        spots: choices.map((x, i) => ({
          x: spotX(i),
          label: x.label,
          badge: x.right,
          danger: x.data.kind === 'route' && x.right === '危険',
          kind: x.data.kind,
        })),
        targetIdx: initialIdx,
        actorX: startActorX,
        actorY: 224,
        dir: 3,
        walking: false,
        walkInto: 0,
      };
      this.mode = 'labyrinth';

      const idx = await this.list({
        title: `無限迷宮 B${run.floor}F`,
        items: choices.map((x) => ({ label: x.label, right: x.right })),
        x: 24,
        y: 222,
        w: W - 48,
        rows: 3,
        start: initialIdx,
        desc: (k) => choices[k].desc ?? '',
        onMove: (k) => {
          if (this.labScene) this.labScene.targetIdx = k;
        },
      });
      if (idx < 0 || choices[idx].data.kind === 'pause') return view;

      const pick = choices[idx].data;
      if (this.labScene && (pick.kind === 'route' || pick.kind === 'next_floor' || pick.kind === 'retreat')) {
        this.labScene.targetIdx = idx;
        this.labScene.walkInto = 1;
        await this.wait(240);
      }
      const prevLogs = [...run.logs];
      if (pick.kind === 'route') {
        let useKey = false;
        if (view.key_count > 0 && (pick.kind_hint === 'locked_chest' || pick.kind_hint === null)) {
          const k = await this.choose(
            `もし施錠された宝物庫だった場合、「解錠の鍵束」（残${view.key_count}個）を使いますか？\n（宝物庫以外のルートでは消費されません）`,
            ['鍵束を使う', '使わない'],
            true
          );
          if (k < 0) continue;
          useKey = k === 0;
        }
        const res = await this.net(() => srv.labyrinthAct!({ action: 'choose_route', route_id: pick.id, use_key: useKey }));
        if (typeof res === 'string') {
          await this.say(res);
          continue;
        }
        view = res.view;
        if (res.finished) {
          await this.say(this.labyrinthRewardText(res.finished.currency, res.finished.items, res.finished.defeated));
          return view;
        }
        if (view.run) {
          const added = this.diffLogs(prevLogs, view.run.logs);
          if (view.run.phase === 'battle') {
            const eventLines = added.length > 1 ? added.slice(0, -1) : [];
            if (eventLines.length) await this.say(eventLines.join('\n'));
          } else {
            const msg = added.length ? added[added.length - 1] : view.run.logs[view.run.logs.length - 1];
            if (msg) await this.say(msg);
          }
        }
      } else if (pick.kind === 'next_floor') {
        const res = await this.net(() => srv.labyrinthAct!({ action: 'next_floor' }));
        if (typeof res === 'string') {
          await this.say(res);
          continue;
        }
        view = res.view;
      } else if (pick.kind === 'light_heal' || pick.kind === 'thunder_extra') {
        const res = await this.net(() => srv.labyrinthAct!({ action: pick.kind }));
        if (typeof res === 'string') {
          await this.say(res);
          continue;
        }
        this.sfx('heal');
        view = res.view;
        const msg = res.message || view.run?.logs[view.run.logs.length - 1];
        if (msg) await this.say(msg);
      } else if (pick.kind === 'retreat') {
        const ok = await this.choose(`探索を終了し、獲得報酬を100%持ち帰りますか？\n（次回は B${run.floor + 1}F から続きに挑めます）`, ['帰還する', '続ける'], true);
        if (ok !== 0) continue;
        const res = await this.net(() => srv.labyrinthAct!({ action: 'retreat' }));
        if (typeof res === 'string') {
          await this.say(res);
          continue;
        }
        this.sfx('win');
        view = res.view;
        if (res.finished) {
          await this.say(this.labyrinthRewardText(res.finished.currency, res.finished.items, false));
        }
        return view;
      }
      }
      return view;
    } finally {
      this.labScene = null;
      this.mode = prevMode === 'labyrinth' ? 'field' : prevMode;
    }
  }

  private updateLabScene(dt: number) {
    const sc = this.labScene;
    if (!sc) return;
    if (sc.walkInto > 0) {
      sc.walkInto = Math.min(2, sc.walkInto + dt / 220);
      sc.dir = 3;
      sc.walking = true;
      sc.actorY = 224 - (sc.walkInto - 1) * 44;
      return;
    }
    const target = sc.spots[sc.targetIdx];
    if (!target) return;
    const dx = target.x - sc.actorX;
    const speed = 0.34 * dt;
    if (Math.abs(dx) <= speed) {
      sc.actorX = target.x;
      sc.walking = false;
      sc.dir = 3;
    } else {
      sc.actorX += Math.sign(dx) * speed;
      sc.walking = true;
      sc.dir = dx < 0 ? 1 : 2;
    }
    sc.actorY = 224;
  }

  private drawLabyrinthScene(ctx: CanvasRenderingContext2D) {
    const sc = this.labScene;
    // 奥行きのある石造り迷宮の背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#090714');
    bg.addColorStop(0.55, '#19142b');
    bg.addColorStop(1, '#0c0a16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (!sc) return;

    // 通路の壁と床タイル
    const wallTop = 58;
    const floorTop = 186;
    ctx.fillStyle = '#241e38';
    ctx.fillRect(0, wallTop, W, floorTop - wallTop);
    ctx.fillStyle = '#181428';
    for (let y = wallTop; y < floorTop; y += 16) {
      ctx.fillRect(0, y, W, 2);
      const offset = ((y / 16) % 2) * 16;
      for (let x = offset; x < W; x += 32) {
        ctx.fillRect(x, y, 2, 16);
      }
    }
    // 石床
    ctx.fillStyle = '#2f2944';
    ctx.fillRect(0, floorTop, W, 74);
    ctx.fillStyle = '#1f1a30';
    for (let x = 0; x < W; x += 48) ctx.fillRect(x, floorTop, 2, 74);
    ctx.fillRect(0, floorTop + 36, W, 2);
    ctx.fillRect(0, floorTop, W, 3);

    // たいまつの柔らかな光
    const torchXs = [52, W - 52];
    for (const tx of torchXs) {
      const fl = 0.88 + 0.12 * Math.sin(this.time / 110 + tx);
      const gr = ctx.createRadialGradient(tx, 128, 4, tx, 128, 72 * fl);
      gr.addColorStop(0, 'rgba(255,190,100,0.22)');
      gr.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(tx - 80, 48, 160, 160);
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(tx - 3, 134, 6, 18);
      ctx.fillStyle = '#ffbe44';
      ctx.fillRect(tx - 4, 124, 8, 10);
      ctx.fillStyle = '#fff5b0';
      ctx.fillRect(tx - 2, 126, 4, 6);
    }

    // 上部ステータスバー
    drawWindow(ctx, 16, 10, W - 32, 40, 0.9);
    const titleLeft = `B${sc.floor}F  ${sc.hpText}${sc.statusText ? `  [${sc.statusText}]` : ''}`;
    text(ctx, titleLeft, 30, 21, '#f4f0ff', 15);
    text(ctx, sc.rewardText, W - 30, 21, '#f0d060', 14, 'right');

    // 各選択肢に対応する扉／階段／魔法陣
    const t = this.time;
    sc.spots.forEach((sp, i) => {
      const selected = i === sc.targetIdx;
      const sx = sp.x;
      // 選択中の足元マーカー
      if (selected) {
        const pulse = 0.5 + 0.25 * Math.sin(t / 220);
        ctx.fillStyle = sp.danger ? `rgba(255,90,110,${pulse * 0.45})` : `rgba(240,208,96,${pulse * 0.45})`;
        ctx.beginPath();
        ctx.ellipse(sx, 224, 28, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (sp.kind === 'next_floor') {
        // 下り階段
        ctx.fillStyle = selected ? '#4f4674' : '#352e52';
        ctx.fillRect(sx - 28, 118, 56, 68);
        ctx.fillStyle = '#0e0a1a';
        ctx.fillRect(sx - 22, 124, 44, 62);
        for (let st = 0; st < 5; st++) {
          ctx.fillStyle = st % 2 === 0 ? '#6e6490' : '#4f4670';
          ctx.fillRect(sx - 20 + st * 2, 138 + st * 9, 40 - st * 4, 7);
        }
      } else if (sp.kind === 'retreat') {
        // 帰還の魔法陣
        const pulse = 0.65 + 0.25 * Math.sin(t / 280);
        ctx.strokeStyle = selected ? `rgba(120,235,255,${pulse})` : 'rgba(90,180,220,0.6)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(sx, 178, 28, 11, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(110,220,255,${selected ? 0.22 : 0.1})`;
        ctx.beginPath();
        ctx.ellipse(sx, 178, 24, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (sp.kind === 'light_heal' || sp.kind === 'thunder_extra') {
        // 派閥特権の祭壇
        ctx.fillStyle = '#4a4068';
        ctx.fillRect(sx - 18, 146, 36, 40);
        ctx.fillStyle = sp.kind === 'light_heal' ? '#ffe07a' : '#7ae8ff';
        ctx.fillRect(sx - 6, 130, 12, 14);
      } else {
        // 分岐のアーチ扉 / 一時中断
        const archColor = sp.kind === 'pause' ? '#363244' : sp.danger ? '#5b2436' : selected ? '#4f4478' : '#362e54';
        ctx.fillStyle = archColor;
        ctx.fillRect(sx - 26, 116, 52, 70);
        ctx.fillStyle = sp.kind === 'pause' ? '#1c1828' : '#090612';
        ctx.fillRect(sx - 20, 124, 40, 62);
        if (sp.danger) {
          ctx.fillStyle = 'rgba(255,80,100,0.3)';
          ctx.fillRect(sx - 20, 124, 40, 62);
        }
      }
      // ラベル（見やすく小さく）
      const shortLabel = sp.label.length > 7 ? `${sp.label.slice(0, 7)}…` : sp.label;
      text(ctx, shortLabel, sx, 94, selected ? '#f0d060' : '#c8c0e0', 12, 'center');
      if (sp.badge) {
        text(ctx, `[${sp.badge}]`, sx, 78, sp.danger ? '#ff8899' : '#9ee8ff', 11, 'center');
      }
    });

    // 自分のキャラ（歩いて選択位置へ向かう）
    const spr = this.playerSprite(this.save.attr);
    const frame = sc.walking ? [1, 0, 2, 0][Math.floor(t / 130) % 4] : 0;
    const row = [0, 1, 3, 2][sc.dir];
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(sc.actorX, sc.actorY, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    const actorImg = spr[row][frame];
    const actorScale = Math.min(72 / actorImg.width, 72 / actorImg.height);
    const aw = Math.round(actorImg.width * actorScale);
    const ah = Math.round(actorImg.height * actorScale);
    ctx.drawImage(actorImg, Math.round(sc.actorX - aw / 2), Math.round(sc.actorY - ah + 4), aw, ah);

    // 最新の出来事ログ（1行）
    if (sc.lastLog) {
      drawWindow(ctx, 24, 232, W - 48, 28, 0.85);
      text(ctx, sc.lastLog, W / 2, 239, '#e0d8ff', 13, 'center');
    }
  }

  /** 無限迷宮の1戦闘（雑魚→階層ボス連戦対応）を既存のドット絵バトル画面上で進行する */
  private async labyrinthBattle(
    initial: LabyrinthView
  ): Promise<{ view: LabyrinthView; paused?: boolean; finished?: LabyrinthActionResult['finished'] } | null> {
    const srv = this.o.server!;
    let view = initial;
    const startRun = view.run!;
    const startEnemy = startRun.enemy!;
    let curEnemyName = startEnemy.name;
    let curEnemyBoss = startEnemy.boss;
    const foe: BEnemy = {
      key: 'labyrinth',
      def: this.labyrinthEnemyDef(startEnemy.name, startEnemy.boss),
      name: startEnemy.name,
      hp: startEnemy.hp,
      maxhp: startEnemy.maxhp,
      atk: startEnemy.atk,
      df: startEnemy.def,
      mag: startEnemy.mag,
      spd: startEnemy.spd,
      flash: 0,
      dying: 0,
      alive: startEnemy.hp > 0,
    };
    const makeHudFighter = (r: NonNullable<LabyrinthView['run']>): PvpFighterState => ({
      user_id: 'self',
      name: this.save.name,
      attr: this.save.attr,
      lv: this.save.lv,
      maxhp: r.maxhp,
      maxmp: r.maxmp,
      hp: r.hp,
      mp: r.mp,
      atk: 1,
      def: 0,
      mag: 1,
      spd: 1,
      spells: [],
      guard: false,
    });
    this.sfx('buzz');
    await this.fadeTo(1);
    this.battle = {
      enemies: [foe],
      bg: 'dungeon',
      popups: [],
      shake: 0,
      burst: null,
      usedFriends: new Set(),
      target: null,
      boss: startEnemy.boss,
      pvp: makeHudFighter(startRun),
      hudLabel: `無限迷宮 B${startRun.floor}F ${startEnemy.boss ? 'ボス' : '雑魚戦'}`,
    };
    this.mode = 'battle';
    await this.fadeTo(0);
    const b = this.battle;
    let paused = false;
    let finished: LabyrinthActionResult['finished'] | undefined;

    await this.bmsg(`${curEnemyName}が あらわれた！`, 900);
    while (view.run && view.run.phase === 'battle' && view.run.enemy && !this.destroyed) {
      const run = view.run;
      const sealed = (run.status.seal ?? 0) > 0;
      const statusText = this.labyrinthStatusText(run.status);
      const c = await this.list({
        items: [
          { label: 'こうげき' },
          { label: 'まほう', disabled: !view.spells.length || sealed },
          { label: 'どうぐ', disabled: !view.consumables.length },
          { label: 'ぼうぎょ' },
          { label: 'ちゅうだん' },
        ],
        x: 16,
        y: H - 224,
        w: 170,
        cancel: false,
        prompt: `${this.save.name}は どうする？${statusText ? `\n状態: ${statusText}` : ''}\n${sealed ? '（封印中のため魔法が使えません）' : curEnemyBoss ? '（階層ボス戦！ 撃破で階層クリア）' : '（雑魚戦：撃破すると階層ボスが出現）'}`,
        promptRect: { x: 192, y: H - 224, w: W - 208, h: 208 },
      });

      let payload: Record<string, unknown> | null = null;
      if (c === 0) payload = { action: 'battle_move', move_kind: 'attack' };
      else if (c === 1) {
        const spIdx = await this.list({
          title: `まほう　MP ${run.mp}/${run.maxmp}`,
          items: view.spells.map((sp) => ({
            label: sp.name,
            right: `MP ${sp.mp}`,
            disabled: sp.mp > run.mp,
          })),
          x: 16,
          y: 96,
          w: 380,
          rows: 7,
          desc: (k) => (view.spells[k].kind === 'heal' ? '自分のHPを回復する魔法' : '敵を攻撃する魔法'),
        });
        if (spIdx < 0) continue;
        payload = { action: 'battle_move', move_kind: 'spell', spell_id: view.spells[spIdx].id };
      } else if (c === 2) {
        const itIdx = await this.list({
          title: 'どうぐ（サーバーの持ち物）',
          items: view.consumables.map((it) => ({
            label: it.name,
            right: `×${it.qty}${it.boss_only ? ' ボス' : ''}`,
            disabled: it.boss_only && !run.enemy?.boss,
          })),
          x: 16,
          y: 96,
          w: 400,
          rows: 7,
          desc: (k) => {
            const it = view.consumables[k];
            return it.boss_only && !run.enemy?.boss ? 'ボス戦専用のアイテムです。' : it.cure ? '状態異常も回復します。' : '戦闘中に使用します。';
          },
        });
        if (itIdx < 0) continue;
        payload = { action: 'battle_move', move_kind: 'item', item_id: view.consumables[itIdx].item_id };
      } else if (c === 3) {
        payload = { action: 'battle_move', move_kind: 'guard' };
      } else if (c === 4) {
        paused = true;
        break;
      }

      if (!payload) continue;
      const prevHp = run.hp;
      const prevEnemyHp = run.enemy!.hp;
      const prevLogs = [...run.logs];
      const res = await this.net(() => srv.labyrinthAct!(payload!));
      if (typeof res === 'string') {
        await this.bmsg(res, 1100);
        continue;
      }
      view = res.view;
      finished = res.finished;
      if (view.run) {
        b.pvp = makeHudFighter(view.run);
        const added = this.diffLogs(prevLogs, view.run.logs);
        const nextEnemy = view.run.enemy;
        // 雑魚撃破→同階層ボス出現のシームレス遷移
        if (view.run.phase === 'battle' && nextEnemy && nextEnemy.name !== curEnemyName) {
          this.hitEnemy(b, foe, Math.max(1, prevEnemyHp), payload.move_kind === 'spell' ? '#b794f4' : undefined);
          this.sfx(payload.move_kind === 'spell' ? 'magic' : 'hit');
          foe.hp = 0;
          foe.alive = false;
          foe.dying = 500;
          const defeatLogs = added.length > 1 ? added.slice(0, -1) : added;
          for (const line of defeatLogs) await this.bmsg(line, 700);
          this.sfx('win');
          await this.bmsg(`${curEnemyName}を たおした！`, 850);

          foe.def = this.labyrinthEnemyDef(nextEnemy.name, nextEnemy.boss);
          foe.name = nextEnemy.name;
          foe.hp = nextEnemy.hp;
          foe.maxhp = nextEnemy.maxhp;
          foe.atk = nextEnemy.atk;
          foe.df = nextEnemy.def;
          foe.mag = nextEnemy.mag;
          foe.spd = nextEnemy.spd;
          foe.alive = true;
          foe.dying = 0;
          foe.flash = 0;
          b.boss = nextEnemy.boss;
          b.hudLabel = `無限迷宮 B${view.run.floor}F ボス`;
          curEnemyName = nextEnemy.name;
          curEnemyBoss = nextEnemy.boss;
          this.sfx('buzz');
          await this.bmsg(`階層ボス ${nextEnemy.name}が あらわれた！`, 1000);
          continue;
        }

        const nextEnemyHp = nextEnemy ? nextEnemy.hp : 0;
        const dmgToEnemy = Math.max(0, prevEnemyHp - nextEnemyHp);
        const dmgToMe = Math.max(0, prevHp - view.run.hp);
        const healToMe = Math.max(0, view.run.hp - prevHp);
        if (dmgToEnemy > 0) {
          this.hitEnemy(b, foe, dmgToEnemy, payload.move_kind === 'spell' ? '#b794f4' : undefined);
          this.sfx(payload.move_kind === 'spell' ? 'magic' : 'hit');
        }
        if (healToMe > 0 && payload.move_kind !== 'attack') {
          this.sfx('heal');
        }
        if (dmgToMe > 0) {
          b.shake = 260;
          this.sfx('damage');
        }
        foe.hp = nextEnemyHp;
        foe.alive = nextEnemyHp > 0;
        if (!foe.alive && foe.dying <= 0) foe.dying = 500;
        const lines = added.length ? added : view.run.logs.slice(-2);
        for (const line of lines) await this.bmsg(line, 750);
        if (!foe.alive) {
          this.sfx('win');
          await this.bmsg(`${curEnemyName}を たおした！`, 1000);
        }
      } else if (res.finished?.defeated) {
        b.shake = 360;
        this.sfx('damage');
        await this.bmsg(`${this.save.name}は 力尽きてしまった……`, 1200);
      }
    }

    await this.fadeTo(1);
    this.battle = null;
    this.mode = 'field';
    await this.fadeTo(0);
    return { view, paused, finished };
  }

  /** 門前町の冒険者ギルド受付（レイド・コロシアム・秘境探索） */
  async openGuildCounter() {
    const clerk = 'ギルド受付嬢';
    const srv = this.o.server;
    if (!srv) {
      await this.say('今はサーバーに接続できないため、受付を閉じているよ。', clerk);
      return;
    }
    for (;;) {
      if (this.destroyed) return;
      const items: ListItem[] = [
        { label: '討伐戦レイド', right: '週次ボス' },
        { label: 'コロシアム（手動対決）', right: 'ランク戦' },
      ];
      const actions: ('raid' | 'colosseum' | 'expedition' | 'exit')[] = ['raid', 'colosseum'];
      if (this.settings.endgame_labyrinth_enabled && srv.expedition) {
        items.push({ label: '秘境探索（放置派遣）', right: '2〜8時間' });
        actions.push('expedition');
      }
      items.push({ label: 'やめる' });
      actions.push('exit');

      const i = await this.list({
        title: '冒険者ギルド 受付カウンター',
        items,
        x: 92,
        y: 80,
        w: 456,
        cancel: true,
        prompt: 'どの依頼に参加する？',
        promptRect: { x: 40, y: H - 116, w: W - 80, h: 98 },
      });
      if (i < 0 || actions[i] === 'exit') return;
      if (actions[i] === 'raid') await this.openRaid();
      else if (actions[i] === 'colosseum') await this.openColosseum();
      else if (actions[i] === 'expedition') await this.openExpedition();
    }
  }

  /** 秘境探索（放置型サーバー時間管理） */
  async openExpedition() {
    const speaker = '探索受付';
    const srv = this.o.server;
    if (!srv?.expedition || !srv.expeditionAct) {
      await this.say('秘境探索の受付は現在準備中だ。', speaker);
      return;
    }
    const view = await this.syncEndgameCall(() => srv.expedition!());
    if (typeof view === 'string') {
      await this.say(view, speaker);
      return;
    }
    let cur: ExpeditionView = view;
    for (;;) {
      if (this.destroyed) return;
      if (cur.active) {
        const ends = new Date(cur.active.ends_at).toLocaleString('ja-JP');
        const c = await this.list({
          title: '秘境探索（派遣中）',
          items: [
            { label: cur.active.ready ? '帰還して報酬を受け取る' : 'まだ探索中（時間経過を待つ）', disabled: !cur.active.ready },
            { label: 'やめる' },
          ],
          x: 72,
          y: 84,
          w: 496,
          cancel: true,
          prompt: `エリア: ${cur.active.area_name}（${cur.active.duration_hours}時間）\n帰還予定: ${ends}\n※画面を閉じたりゲームを抜けても、裏で探索は進みます！`,
          promptRect: { x: 40, y: H - 128, w: W - 80, h: 110 },
        });
        if (c !== 0 || !cur.active.ready) return;
        const res = await this.net(() => srv.expeditionAct!({ action: 'claim' }));
        if (typeof res === 'string') {
          await this.say(res, speaker);
          return;
        }
        this.sfx('chest');
        cur = res.view;
        await this.say(res.message, speaker);
        continue;
      }

      const areaIdx = await this.list({
        title: `秘境探索　完了累計: ${cur.completed_count}回`,
        items: [...cur.areas.map((a) => ({ label: a.name, right: '選択' })), { label: 'やめる' }],
        x: 68,
        y: 62,
        w: 504,
        cancel: true,
        desc: (k) => (k < cur.areas.length ? cur.areas[k].desc : '出発後に画面を閉じても、サーバー時間で自動進行します。'),
      });
      if (areaIdx < 0 || areaIdx >= cur.areas.length) return;
      const area = cur.areas[areaIdx];

      const durIdx = await this.list({
        title: `${area.name} — 探索時間を選ぶ`,
        items: [
          ...cur.durations.map((d) => ({ label: `${d}時間コース`, right: `秘境の証×${d === 8 ? 3 : d === 4 ? 2 : 1}` })),
          { label: 'もどる' },
        ],
        x: 96,
        y: 80,
        w: 448,
        cancel: true,
      });
      if (durIdx < 0 || durIdx >= cur.durations.length) continue;
      const duration_hours: ExpeditionDuration = cur.durations[durIdx];

      const strats: { id: ExpeditionStrategy; label: string; desc: string }[] = [
        { id: 'safe', label: '安全重視', desc: '安定した通貨と素材を持ち帰ります。' },
        { id: 'material', label: '素材重視', desc: '強化素材や属性石を多めに集めます。' },
        { id: 'rare', label: '希少狙い', desc: '希少素材のドロップ率が高まります。' },
      ];
      const stIdx = await this.list({
        title: `${area.name} — 方針を選ぶ`,
        items: [...strats.map((s) => ({ label: s.label })), { label: 'もどる' }],
        x: 96,
        y: 80,
        w: 448,
        cancel: true,
        desc: (k) => (k < strats.length ? strats[k].desc : ''),
      });
      if (stIdx < 0 || stIdx >= strats.length) continue;
      const res = await this.net(() =>
        srv.expeditionAct!({
          action: 'start',
          area_id: area.id,
          duration_hours,
          strategy: strats[stIdx].id,
        })
      );
      if (typeof res === 'string') {
        await this.say(res, speaker);
        continue;
      }
      this.sfx('ok');
      cur = res.view;
      await this.say(`${res.message}\nゲームを閉じても自動で進行します。`, speaker);
    }
  }

  /** 討伐戦レイド（週次ボス・ギルド受付から参加） */
  async openRaid() {
    const clerk = 'ギルド受付嬢';
    const srv = this.o.server;
    if (!srv?.raid || !srv.raidAct) {
      await this.say('討伐戦レイドの受付は現在準備中だよ。', clerk);
      return;
    }
    const view = await this.syncEndgameCall(() => srv.raid!());
    if (typeof view === 'string') {
      await this.say(view, clerk);
      return;
    }
    let cur: RaidView = view;
    const raidImg = cur.boss.image ? await loadImage(cur.boss.image) : null;
    for (;;) {
      if (this.destroyed) return;
      const items: ListItem[] = [];
      const actions: ('attack' | 'claim' | 'ranking' | 'exit')[] = [];
      if (!cur.defeated) {
        items.push({ label: 'レイドに出撃する', right: `残${cur.left_today}/${cur.daily_limit}`, disabled: cur.left_today <= 0 });
        actions.push('attack');
      } else if (cur.can_claim_defeat) {
        items.push({ label: '討伐報酬を受け取る', right: '達成！' });
        actions.push('claim');
      }
      items.push({ label: 'ランキングを見る' });
      actions.push('ranking');
      items.push({ label: 'やめる' });
      actions.push('exit');

      const alliesText = cur.allies.map((a) => a.name).join('・');
      const i = await this.list({
        title: `討伐戦レイド — ${cur.boss.name}`,
        items,
        x: raidImg ? 220 : 64,
        y: 66,
        w: raidImg ? 392 : 512,
        previewImage: raidImg,
        previewBox: raidImg ? { x: 28, y: 66, size: 176 } : undefined,
        cancel: true,
        prompt: `HP: ${cur.cur_hp.toLocaleString('ja-JP')} / ${cur.max_hp.toLocaleString('ja-JP')}${cur.defeated ? '（討伐済み！）' : ''}\nあなたの累計与ダメ: ${cur.my_damage.toLocaleString('ja-JP')}　残り出撃: ${cur.left_today}/${cur.daily_limit}\n支援仲間: ${alliesText}`,
        promptRect: { x: 32, y: H - 128, w: W - 64, h: 112 },
      });
      if (i < 0 || actions[i] === 'exit') return;
      const act = actions[i];
      if (act === 'ranking') {
        if (!cur.ranking.length) {
          await this.say('まだ今週の参加記録がないよ。', clerk);
          continue;
        }
        await this.list({
          title: 'レイド 与ダメージランキング',
          items: cur.ranking.map((r, idx) => ({
            label: `${idx + 1}位 ${r.name}`,
            right: `${r.total_damage.toLocaleString('ja-JP')} dmg`,
          })),
          x: 84,
          y: 52,
          w: 472,
          rows: 8,
        });
        continue;
      }
      if (act === 'claim') {
        const res = await this.net(() => srv.raidAct!({ action: 'claim' }));
        if (typeof res === 'string') {
          await this.say(res, clerk);
          continue;
        }
        this.sfx('chest');
        cur = res.view;
        await this.say(res.message || '討伐報酬を受け取りました！', clerk);
        continue;
      }
      const stratChoices: { id: RaidStrategy; label: string }[] = [
        { id: 'offense', label: '全力攻撃' },
        { id: 'balanced', label: 'バランス' },
        { id: 'guard', label: '耐久支援' },
      ];
      const sIdx = await this.list({
        title: '作戦を選ぶ',
        items: [...stratChoices.map((s) => ({ label: s.label })), { label: 'もどる' }],
        x: 132,
        y: 88,
        w: 376,
        cancel: true,
      });
      if (sIdx < 0 || sIdx >= stratChoices.length) continue;

      let itemId: string | undefined;
      if (cur.consumables.length > 0) {
        const cIdx = await this.list({
          title: '持ち込み消耗品（任意）',
          items: [
            { label: '持ち込まない' },
            ...cur.consumables.map((it) => ({
              label: it.name,
              right: `×${it.qty}${it.boss_only ? ' ボス' : ''}`,
            })),
          ],
          x: 84,
          y: 66,
          w: 472,
          rows: 7,
          cancel: true,
        });
        if (cIdx < 0) continue;
        if (cIdx > 0) itemId = cur.consumables[cIdx - 1].item_id;
      }
      const res = await this.net(() =>
        srv.raidAct!({ action: 'attack', strategy: stratChoices[sIdx].id, item_id: itemId })
      );
      if (typeof res === 'string') {
        await this.say(res, clerk);
        continue;
      }
      cur = res.view;
      this.sfx(cur.defeated ? 'win' : 'hit');
      await this.say(res.message || 'レイドボスへ出撃しました！', clerk);
    }
  }

  /** コロシアム（手動コマンド対決・ギルド受付から参加） */
  async openColosseum() {
    const clerk = 'ギルド受付嬢';
    const srv = this.o.server;
    if (!srv?.colosseum || !srv.colosseumAct) {
      await this.say('コロシアムの受付は現在準備中だよ。', clerk);
      return;
    }
    const view = await this.syncEndgameCall(() => srv.colosseum!());
    if (typeof view === 'string') {
      await this.say(view, clerk);
      return;
    }
    let cur: ColosseumView = view;
    for (;;) {
      if (this.destroyed) return;
      if (cur.active_battle) {
        const ok = await this.choose(
          `進行中の試合（${COLOSSEUM_RANKS[cur.active_battle.rank_idx]?.name ?? ''}級「${cur.active_battle.champion_name}」）があります。\n再開しますか？`,
          ['試合を再開する', '今は戻る'],
          true
        );
        if (ok !== 0) return;
        const next = await this.colosseumBattle(cur);
        if (!next) return;
        cur = next;
        continue;
      }

      const rkName = cur.ranks[cur.rank_idx]?.name ?? 'ブロンズ';
      const unlockedRanks = cur.ranks.slice(0, cur.rank_idx + 1);
      const items: ListItem[] = [
        ...unlockedRanks.map((r) => ({
          label: `${r.name}級「${r.champion_name}」`,
          right: `推奨Lv${r.rec_lv}`,
          disabled: cur.left_today <= 0,
        })),
        { label: 'ランキングを見る' },
        { label: 'やめる' },
      ];
      const pick = await this.list({
        title: `コロシアム — ${rkName}級（${cur.streak}/${cur.wins_to_promote}勝）`,
        items,
        x: 52,
        y: 48,
        w: 536,
        rows: 8,
        cancel: true,
        prompt: `ポイント: ${cur.points} pt　本日残り挑戦: ${cur.left_today}/${cur.daily_limit}\nPvPと同じく自分のコマンド操作でチャンピオンに挑みます！`,
        promptRect: { x: 32, y: H - 116, w: W - 64, h: 100 },
      });
      if (pick < 0 || pick === unlockedRanks.length + 1) return;
      if (pick === unlockedRanks.length) {
        if (!cur.ranking.length) {
          await this.say('まだコロシアムの記録がないよ。', clerk);
          continue;
        }
        await this.list({
          title: 'コロシアム ランキング',
          items: cur.ranking.map((r, idx) => ({
            label: `${idx + 1}位 ${r.name}（${r.rank_name}）`,
            right: `${r.points} pt`,
          })),
          x: 84,
          y: 52,
          w: 472,
          rows: 8,
        });
        continue;
      }
      const res = await this.net(() => srv.colosseumAct!({ action: 'start', rank_idx: pick }));
      if (typeof res === 'string') {
        await this.say(res, clerk);
        continue;
      }
      const next = await this.colosseumBattle(res.view);
      if (!next) return;
      cur = next;
    }
  }

  /** コロシアム手動ターン制バトル（既存バトル描画・HUDを再利用） */
  private async colosseumBattle(initial: ColosseumView): Promise<ColosseumView | null> {
    const srv = this.o.server!;
    let view = initial;
    const ab = view.active_battle;
    if (!ab) return view;
    const rankDef = COLOSSEUM_RANKS[Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, ab.rank_idx))];
    const champLooks = ['student_d', 'student_c', 'instructor', 'seira', 'arena_clerk', 'headmaster'];
    const champLook = champLooks[Math.min(champLooks.length - 1, Math.max(0, ab.rank_idx))];
    await this.ensureStaticNpc(champLook);
    const foeImg = this.sprite(champLook)[0][0];
    const foe: BEnemy = {
      key: 'colosseum',
      def: ENEMIES.nox,
      name: rankDef.champion_name,
      hp: ab.f_hp,
      maxhp: ab.f_maxhp,
      atk: rankDef.atk,
      df: rankDef.def,
      mag: rankDef.mag,
      spd: rankDef.spd,
      flash: 0,
      dying: 0,
      alive: ab.f_hp > 0,
      img: foeImg,
    };
    const makeHud = (battleState: NonNullable<ColosseumView['active_battle']>): PvpFighterState => ({
      user_id: 'self',
      name: this.save.name,
      attr: this.save.attr,
      lv: this.save.lv,
      maxhp: battleState.p_maxhp,
      maxmp: battleState.p_maxmp,
      hp: battleState.p_hp,
      mp: battleState.p_mp,
      atk: 1,
      def: 0,
      mag: 1,
      spd: 1,
      spells: [],
      guard: false,
    });

    this.sfx('buzz');
    await this.fadeTo(1);
    this.battle = {
      enemies: [foe],
      bg: 'hall',
      popups: [],
      shake: 0,
      burst: null,
      usedFriends: new Set(),
      target: null,
      boss: true,
      pvp: makeHud(ab),
      hudLabel: `コロシアム ${rankDef.name}級`,
    };
    this.mode = 'battle';
    await this.fadeTo(0);
    const b = this.battle;
    await this.bmsg(`${rankDef.name}級「${rankDef.champion_name}」との対決！`, 950);

    while (view.active_battle && !this.destroyed) {
      const curB = view.active_battle;
      const c = await this.list({
        items: [
          { label: 'こうげき' },
          { label: 'まほう', disabled: !view.spells.length },
          { label: 'ぼうぎょ' },
          { label: 'こうさん' },
        ],
        x: 16,
        y: H - 224,
        w: 170,
        cancel: false,
        prompt: `T${curB.turn}：${this.save.name}は どうする？\n（手動PvP形式・ぼうぎょで被ダメ半減＆MP回復）`,
        promptRect: { x: 192, y: H - 224, w: W - 208, h: 208 },
      });

      let payload: Record<string, unknown> | null = null;
      if (c === 0) payload = { action: 'move', move_kind: 'attack' };
      else if (c === 1) {
        const spIdx = await this.list({
          title: `まほう　MP ${curB.p_mp}/${curB.p_maxmp}`,
          items: view.spells.map((sp) => ({
            label: sp.name,
            right: `MP ${sp.mp}`,
            disabled: sp.mp > curB.p_mp,
          })),
          x: 16,
          y: 96,
          w: 380,
          rows: 7,
          desc: (k) => (view.spells[k].kind === 'heal' ? '自分のHPを回復する魔法' : '敵を攻撃する魔法'),
        });
        if (spIdx < 0) continue;
        payload = { action: 'move', move_kind: 'spell', spell_id: view.spells[spIdx].id };
      } else if (c === 2) {
        payload = { action: 'move', move_kind: 'guard' };
      } else if (c === 3) {
        const ok = await this.choose('本当に試合をこうさんしますか？（連勝はリセットされます）', ['こうさんする', '続ける'], true);
        if (ok !== 0) continue;
        payload = { action: 'move', move_kind: 'surrender' };
      }

      if (!payload) continue;
      const prevPHp = curB.p_hp;
      const prevFHp = curB.f_hp;
      const res = await this.net(() => srv.colosseumAct!(payload!));
      if (typeof res === 'string') {
        await this.bmsg(res, 1000);
        continue;
      }
      view = res.view;

      if (res.finished && res.match) {
        const nextPHp = res.match.remaining_hp;
        const nextFHp = res.match.foe_remaining_hp;
        const dmgFoe = Math.max(0, prevFHp - nextFHp);
        const dmgMe = Math.max(0, prevPHp - nextPHp);
        if (dmgFoe > 0) {
          this.hitEnemy(b, foe, dmgFoe, payload.move_kind === 'spell' ? '#facc15' : undefined);
          this.sfx(payload.move_kind === 'spell' ? 'magic' : 'hit');
        }
        if (dmgMe > 0) {
          b.shake = 280;
          this.sfx('damage');
        }
        foe.hp = nextFHp;
        foe.alive = nextFHp > 0;
        if (!foe.alive) foe.dying = 500;
        if (b.pvp) b.pvp = { ...b.pvp, hp: nextPHp };
        const tailLogs = res.match.logs.slice(-3);
        for (const line of tailLogs) await this.bmsg(line, 750);
        this.sfx(res.match.win ? 'win' : 'damage');
        await this.bmsg(res.message, 1300);
        break;
      }

      if (view.active_battle) {
        const nb = view.active_battle;
        const dmgFoe = Math.max(0, prevFHp - nb.f_hp);
        const dmgMe = Math.max(0, prevPHp - nb.p_hp);
        const healMe = Math.max(0, nb.p_hp - prevPHp);
        if (dmgFoe > 0) {
          this.hitEnemy(b, foe, dmgFoe, payload.move_kind === 'spell' ? '#7dd3fc' : undefined);
          this.sfx(payload.move_kind === 'spell' ? 'magic' : 'hit');
        }
        if (healMe > 0 && payload.move_kind !== 'attack') this.sfx('heal');
        if (dmgMe > 0) {
          b.shake = 260;
          this.sfx('damage');
        }
        foe.hp = nb.f_hp;
        b.pvp = makeHud(nb);
        for (const ev of nb.last_events) await this.bmsg(ev.text, 760);
      }
    }

    await this.fadeTo(1);
    this.battle = null;
    this.mode = 'field';
    await this.fadeTo(0);
    return view;
  }

  /** 門前町の精錬所（伝説武具タイミング精錬・図鑑報酬・装備強化） */
  async openForge() {
    const master = '精錬職人';
    const srv = this.o.server;
    if (!srv?.legendary || !srv.legendaryAct) {
      await this.say('すまんが今は精錬所の準備中だ。', master);
      return;
    }
    const view = await this.syncEndgameCall(() => srv.legendary!());
    if (typeof view === 'string') {
      await this.say(view, master);
      return;
    }
    let cur: LegendaryView = view;
    for (;;) {
      if (this.destroyed) return;
      const i = await this.list({
        title: `精錬所 — 伝説武具（${cur.unlocked_ids.length}/${cur.recipes.length}種）`,
        items: [
          { label: '伝説武具を精錬する（タイミングゲーム）' },
          { label: '伝説武具図鑑・達成報酬' },
          { label: '持ち物の装備をレベルアップ・限界突破' },
          { label: 'やめる' },
        ],
        x: 68,
        y: 72,
        w: 504,
        cancel: true,
        prompt: 'おう！ 条件を満たした素材を持ってきたら、\nタイミングに合わせて槌を打ち込め。腕前次第で初期Lvが跳ね上がるぞ！',
        promptRect: { x: 40, y: H - 122, w: W - 80, h: 106 },
      });
      if (i < 0 || i === 3) return;
      if (i === 2) {
        await this.gearMenu();
        continue;
      }
      if (i === 1) {
        const msIdx = await this.list({
          title: `伝説武具図鑑　収集 ${cur.unlocked_ids.length}/${cur.recipes.length} 種`,
          items: [
            ...cur.milestones.map((m) => ({
              label: m.label,
              right: m.claimed ? '受取済' : m.reached ? '受取可能！' : `残${m.count - cur.unlocked_ids.length}種`,
              disabled: !m.reached || m.claimed,
            })),
            { label: 'もどる' },
          ],
          x: 56,
          y: 52,
          w: 528,
          rows: 7,
          cancel: true,
          desc: (k) => {
            if (k >= cur.milestones.length) return '';
            const m = cur.milestones[k];
            return `報酬: ${m.currency.toLocaleString('ja-JP')} ${this.o.currencyName}${m.item_labels.length ? ` / ${m.item_labels.join('・')}` : ''}`;
          },
        });
        if (msIdx < 0 || msIdx >= cur.milestones.length) continue;
        const ms = cur.milestones[msIdx];
        const res = await this.net(() => srv.legendaryAct!({ action: 'claim_milestone', count: ms.count }));
        if (typeof res === 'string') {
          await this.say(res, master);
          continue;
        }
        this.sfx('chest');
        cur = res.view;
        await this.say(res.message, master);
        continue;
      }

      if (!cur.recipes.length) {
        await this.say('今打てる伝説武具のレシピは設定されていないぞ。', master);
        continue;
      }
      const rIdx = await this.list({
        title: '精錬する伝説武具を選ぶ',
        items: [
          ...cur.recipes.map((r) => {
            const matOk = r.material_labels.every((m) => m.have >= m.need);
            const ok = matOk && r.required_item_have && !!r.def;
            return {
              label: `${r.def?.name ?? r.item_id}${r.unlocked ? ' ★' : ''}`,
              right: ok ? '精錬可' : !r.required_item_have ? '条件未達' : '素材不足',
              disabled: !ok,
            };
          }),
          { label: 'もどる' },
        ],
        x: 48,
        y: 44,
        w: 544,
        rows: 7,
        cancel: true,
        desc: (k) => {
          if (k >= cur.recipes.length) return '';
          const r = cur.recipes[k];
          const mats = r.material_labels.map((m) => `${m.name}${m.have}/${m.need}`).join('・');
          const req = r.required_item_name ? ` [要所持:${r.required_item_name}${r.required_item_have ? '○' : '×'}]` : '';
          const note = r.condition_note ? `（${r.condition_note}）` : '';
          return `${mats} / ${r.cost_currency.toLocaleString('ja-JP')}${this.o.currencyName}${req}${note}`;
        },
      });
      if (rIdx < 0 || rIdx >= cur.recipes.length) continue;
      const rec = cur.recipes[rIdx];
      const targetName = rec.def?.name ?? rec.item_id;
      const go = await this.choose(
        `「${targetName}」を精錬しますか？\nタイミングゲーム（全3打）の結果で初期Lv（1〜20）が決まります！`,
        ['精錬を始める！', 'やめる'],
        true
      );
      if (go !== 0) continue;

      const score = await this.push<number>((r) => new ForgeTimingModal(targetName, r));
      const res = await this.net(() => srv.legendaryAct!({ action: 'forge', item_id: rec.item_id, timing_score: score }));
      if (typeof res === 'string') {
        this.sfx('buzz');
        await this.say(res, master);
        continue;
      }
      cur = res.view;
      if (res.forged) {
        const fg = res.forged;
        await this.push<void>(
          (r) =>
            new GearUpgradeAnimModal(
              {
                mode: 'ascend',
                name: fg.name,
                beforeLabel: fg.grade,
                afterLabel: `Lv.${fg.initial_lv}`,
                subLabel: `精錬スコア ${fg.score} / 300`,
              },
              r
            )
        );
      }
      await this.say(res.message, master);
    }
  }

  async shop() {
    for (;;) {
      const srvShop = `サーバーショップ（${this.o.currencyName}）`;
      const opts = ['道具を買う', '装備を買う', ...(this.o.server ? [srvShop] : []), ...(this.o.server?.recipes ? ['工房でつくる'] : []), 'やめる'];
      const c = await this.choose(`いらっしゃい！ 何にする？\n（所持金 ${this.save.gold} G）`, opts, true);
      if (c < 0 || opts[c] === 'やめる') {
        await this.say('またおいで！', '購買のおばちゃん');
        return;
      }
      if (opts[c] === srvShop) {
        await this.serverShop();
        continue;
      }
      if (opts[c] === '工房でつくる') {
        await this.workshop();
        continue;
      }
      if (c === 0) {
        const ids = ['potion', 'hipotion', 'ether', 'elixir'];
        let start = 0;
        for (;;) {
          const i = await this.list({
            title: `道具　所持金 ${this.save.gold} G`,
            items: ids.map((id) => ({ label: ITEMS[id].name, right: `${ITEMS[id].price} G`, disabled: this.save.gold < ITEMS[id].price })),
            x: 120,
            y: 40,
            w: 400,
            start,
            desc: (i) => `${ITEMS[ids[i]].desc}（持っている数: ${this.save.items[ids[i]] ?? 0}）`,
          });
          if (i < 0) break;
          start = i;
          const it = ITEMS[ids[i]];
          if ((this.save.items[ids[i]] ?? 0) >= 99) {
            await this.say('これ以上は持てないよ！');
            continue;
          }
          this.save.gold -= it.price;
          this.addItem(ids[i]);
          this.sfx('chest');
          this.toast(`${it.name}を買った！`);
        }
      } else {
        const ids = Object.keys(EQUIPS).filter((k) => EQUIPS[k].price > 0 && EQUIPS[k].chapter <= Math.max(1, this.save.chapter));
        let start = 0;
        for (;;) {
          const i = await this.list({
            title: `装備　所持金 ${this.save.gold} G`,
            items: ids.map((id) => {
              const e = EQUIPS[id];
              const owned = this.save.weapon === id || this.save.armor === id;
              return { label: e.name, right: owned ? '装備中' : `${e.price} G`, disabled: owned || this.save.gold < e.price };
            }),
            x: 100,
            y: 40,
            w: 440,
            rows: 6,
            start,
            desc: (i) => {
              const e = EQUIPS[ids[i]];
              const cur = EQUIPS[e.slot === 'weapon' ? this.save.weapon : this.save.armor];
              const fmt = (k: 'atk' | 'mag' | 'def', label: string) => ((e[k] ?? 0) || (cur?.[k] ?? 0) ? `${label} ${cur?.[k] ?? 0}→${e[k] ?? 0}` : '');
              return [e.slot === 'weapon' ? '杖' : 'ローブ', fmt('atk', '攻撃'), fmt('mag', '魔力'), fmt('def', '防御')].filter(Boolean).join('　');
            },
          });
          if (i < 0) break;
          start = i;
          const e = EQUIPS[ids[i]];
          const ok = await this.choose(`${e.name}を ${e.price} G で買って装備しますか？\n（今の装備は手放します）`, ['買う', 'やめる']);
          if (ok !== 0) continue;
          this.save.gold -= e.price;
          if (e.slot === 'weapon') this.save.weapon = ids[i];
          else this.save.armor = ids[i];
          this.sfx('chest');
          await this.say(`${e.name}を装備した！`);
        }
      }
    }
  }

  learnSpell(id: string) {
    if (!this.save.extra_spells.includes(id)) this.save.extra_spells.push(id);
  }

  /** 絆を上げる（その章で上がる上限まで）。上がったら true */
  raiseBond(f: (typeof RPG_FRIENDS)[number], to: number) {
    if (this.save.bonds[f] >= to) return false;
    this.save.bonds[f] = to;
    return true;
  }

  // ───── 戦闘 ─────

  private bmsg(msg: string, ms = 900) {
    return this.push<void>((r) => new BattleMsgModal(msg, ms, r));
  }

  private enemyX(i: number, n: number) {
    const gap = n === 1 ? 0 : n === 2 ? 200 : 190;
    return W / 2 + (i - (n - 1) / 2) * gap;
  }

  /** 戦闘。'win' | 'lose' | 'escape' */
  async fight(group: string[], opts: { boss?: boolean; noEscape?: boolean; scale?: number; sparring?: boolean } = {}): Promise<'win' | 'lose' | 'escape'> {
    // 強さに合わせる（伸ばした能力に向き合う敵の能力だけ）× 挑戦度 × 高レベル向けのゆるやかな補正
    const isDummy = group.every((k) => k === 'dummy');
    const sc = enemyScales(this.baseStats(), this.bonus);
    const ch = challengeEnemyRate(this.save.challenge);
    const lvSc = isDummy ? { hp: 1, atk: 1, def: 1, reward: 1 } : levelEnemyScales(this.save.lv);
    this.enemyScale = { hp: sc.hp * ch * lvSc.hp, atk: sc.atk * ch * lvSc.atk };
    const rate = calcEnemyRate(this.settings) * (opts.scale ?? 1);
    const grow = (v: number) => v * (0.5 + rate * 0.5);
    const enemies: BEnemy[] = group.map((key) => {
      const d = ENEMIES[key];
      const hp = Math.round(d.hp * rate * this.enemyScale.hp);
      return {
        key,
        def: d,
        name: d.name,
        hp,
        maxhp: hp,
        atk: Math.round(grow(d.atk) * this.enemyScale.atk),
        df: Math.round(grow(d.def * ch * lvSc.def)),
        mag: Math.round(grow(d.mag) * this.enemyScale.atk),
        spd: d.spd,
        flash: 0,
        dying: 0,
        alive: true,
      };
    });
    // 同じ敵が複数なら A・B を付ける
    const counts: Record<string, number> = {};
    for (const e of enemies) counts[e.key] = (counts[e.key] ?? 0) + 1;
    const seen: Record<string, number> = {};
    for (const e of enemies) {
      if (counts[e.key] > 1) {
        seen[e.key] = (seen[e.key] ?? 0) + 1;
        e.name = `${e.def.name}${'ABC'[seen[e.key] - 1]}`;
      }
    }
    this.sfx('buzz');
    // 画面を白く光らせてから戦闘へ
    await this.fadeTo(1);
    this.battle = { enemies, bg: this.map.bg, popups: [], shake: 0, burst: null, usedFriends: new Set(), target: null, boss: !!opts.boss };
    this.mode = 'battle';
    await this.fadeTo(0);
    const b = this.battle;
    const names = Array.from(new Set(enemies.map((e) => e.def.name)));
    await this.bmsg(opts.boss ? `${names.join('と')}が 立ちはだかった！` : `${names.join('と')}が あらわれた！`, 1000);

    let result: 'win' | 'lose' | 'escape' = 'lose';
    let turns = 0;
    const hpAtStart = this.save.hp;
    for (;;) {
      const alive = b.enemies.filter((e) => e.alive);
      if (!alive.length) {
        result = 'win';
        break;
      }
      if (this.save.hp <= 0) {
        result = 'lose';
        break;
      }
      // コマンド
      const act = await this.chooseAction(b, !!(opts.boss || opts.noEscape));
      if (!act) continue;
      turns++;
      // ターン開始時に既存バフ・デバフの残りターンを1減算（行動順による非対称を防ぐ）
      b.pAtkBuff = Math.max(0, (b.pAtkBuff ?? 0) - 1);
      b.pDefBuff = Math.max(0, (b.pDefBuff ?? 0) - 1);
      b.pSpdBuff = Math.max(0, (b.pSpdBuff ?? 0) - 1);
      for (const e of b.enemies) e.debuffTurns = Math.max(0, (e.debuffTurns ?? 0) - 1);
      if (act.kind === 'escape') {
        const st = this.stats();
        const maxSpd = Math.max(...alive.map((e) => e.spd));
        const chance = 0.55 + (st.spd - maxSpd) * 0.04;
        await this.bmsg(`${this.name}は逃げ出した！`, 600);
        if (Math.random() < chance) {
          result = 'escape';
          break;
        }
        await this.bmsg('しかし、回り込まれてしまった！', 800);
        await this.enemiesTurn(b);
        continue;
      }
      // 素早さで先攻を決める（1ターン目は雷派閥の先制補正・素早さバフを加える）
      const st = this.stats();
      const firstStrike = turns === 1 ? 1 + (this.o.profile?.first_strike_bonus ?? 0) : 1;
      const spdBuffMult = (b.pSpdBuff ?? 0) > 0 ? 1.3 : 1;
      const mySpd = st.spd * firstStrike * spdBuffMult;
      const enemyFirst = alive.some((e) => e.spd * (0.8 + Math.random() * 0.4) > mySpd * (0.8 + Math.random() * 0.4) * 1.15);
      if (enemyFirst && act.kind !== 'item' && act.kind !== 'srv_item') {
        await this.enemiesTurn(b);
        if (this.save.hp <= 0) continue;
        await this.playerTurn(b, act);
        if (b.escapedByItem) {
          result = 'escape';
          break;
        }
      } else {
        await this.playerTurn(b, act);
        if (b.escapedByItem) {
          result = 'escape';
          break;
        }
        if (b.enemies.some((e) => e.alive)) await this.enemiesTurn(b);
      }
    }

    const bonusRate = challengeRewardRate(this.save.challenge) * lvSc.reward;
    if (result === 'win') {
      this.sfx('win');
      // 勝利メッセージや経験値表示の間に裏で素材ドロップ通信を進める
      const srv = this.o.server;
      const shouldDrop = !!srv?.drop && !opts.sparring && !opts.boss && !group.every((k) => k === 'dummy');
      const dropPromise = shouldDrop ? srv!.drop!(group).catch(() => '通信に失敗しました。') : null;
      const expRate = (this.settings.exp_rate / 100) * bonusRate;
      const goldRate = (this.settings.gold_rate / 100) * bonusRate;
      const exp = Math.round(b.enemies.reduce((a, e) => a + e.def.exp, 0) * expRate * (opts.sparring ? 0.8 : 1));
      const gold = Math.round(b.enemies.reduce((a, e) => a + e.def.gold, 0) * goldRate * (opts.sparring ? 0.5 : 1));
      await this.bmsg(`${opts.boss ? b.enemies[0].def.name : 'まものたち'}を やっつけた！`, 1000);
      if (exp > 0 || gold > 0) await this.bmsg(`${exp} の経験値と ${gold} G を手に入れた！`, 1300);
      this.save.gold += gold;
      // 戦利品
      for (const e of b.enemies) {
        if (e.def.drop && Math.random() < e.def.drop.rate * bonusRate) {
          this.addItem(e.def.drop.item);
          await this.bmsg(`${e.def.name}は ${ITEMS[e.def.drop.item].name}を落としていった！`, 1100);
        }
      }
      await this.gainExp(exp);
      // サーバーの素材（練習の戦いでは落とさない。失敗・上限は黙って進む）
      if (dropPromise) {
        const r = await this.net(() => dropPromise);
        if (typeof r !== 'string') {
          for (const it of r.items) {
            this.sfx('chest');
            await this.bmsg(`${it.name}を ${it.qty} つ手に入れた！（サーバーの持ち物）`, 1100);
          }
        }
      }
    } else if (result === 'lose') {
      await this.bmsg(`${this.name}は力尽きてしまった……`, 1500);
    }
    // 戦いぶりで挑戦度を変える（楽勝が続くと上がり、負けると下がる）
    const maxhp = Math.max(1, this.stats().maxhp);
    const before = this.save.challenge;
    // 練習（木人形・手合わせ）は数えない
    const practice = !!opts.sparring || group.every((k) => k === 'dummy');
    const next = practice
      ? { challenge: this.save.challenge, streak: this.save.streak }
      : nextChallenge(
          { challenge: this.save.challenge, streak: this.save.streak },
          { result, turns, hpLostRatio: Math.max(0, hpAtStart - this.save.hp) / maxhp }
        );
    this.save.challenge = next.challenge;
    this.save.streak = next.streak;
    if (next.challenge > before) await this.bmsg(`（楽勝が続いたので、難しさが ★${next.challenge + 1} に上がった！）`, 1300);
    else if (next.challenge < before) await this.bmsg(`（難しさが ★${next.challenge + 1} に下がった）`, 1100);

    await this.fadeTo(1);
    this.battle = null;
    this.mode = 'field';
    if (result === 'lose') {
      const p = respawnPoint(this.save);
      this.save.gold = Math.floor(this.save.gold / 2);
      this.fullHeal();
      this.loadMap(p.map, p.x, p.y, p.dir);
      await this.fadeTo(0);
      await this.say(
        this.save.chapter >= 1
          ? '……気がつくと、寮のベッドの上にいた。\n仲間が運んでくれたらしい。（所持金が半分になった）'
          : '……気がつくと、学院の門の前に倒れていた。\n試験官が助けてくれたらしい。（所持金が半分になった）'
      );
    } else {
      await this.fadeTo(0);
    }
    return result;
  }

  private async gainExp(exp: number) {
    this.save.exp += exp;
    while (this.save.lv < MAX_LEVEL && this.save.exp >= expToNext(this.save.lv)) {
      this.save.exp -= expToNext(this.save.lv);
      const before = statsAt(this.save.attr, this.save.lv);
      const known = this.spells();
      this.save.lv++;
      const after = statsAt(this.save.attr, this.save.lv);
      this.save.hp += after.hp - before.hp;
      this.save.mp += after.mp - before.mp;
      this.sfx('level');
      await this.bmsg(`${this.name}は レベル ${this.save.lv} に上がった！`, 1400);
      for (const id of this.spells()) {
        if (!known.includes(id)) await this.bmsg(`新しい魔法「${this.spellDef(id).name}」を覚えた！`, 1400);
      }
    }
    if (this.save.lv >= MAX_LEVEL) this.save.exp = 0;
    void this.autoSave(true);
  }

  private async chooseAction(
    b: BattleState,
    noEscape: boolean
  ): Promise<{ kind: 'attack' | 'spell' | 'item' | 'srv_item' | 'friend' | 'escape'; id?: string; invId?: string; target?: number } | null> {
    const friends = RPG_FRIENDS.filter((f) => this.save.bonds[f] > 0);
    const cmds: ListItem[] = [
      { label: 'たたかう' },
      { label: 'まほう' },
      { label: 'どうぐ' },
      { label: 'きずな', disabled: !friends.length || friends.every((f) => b.usedFriends.has(f)) },
      { label: 'にげる', disabled: noEscape },
    ];
    const c = await this.list({
      items: cmds,
      x: 16,
      y: H - 196,
      w: 170,
      cancel: false,
      prompt: `${this.name}は どうする？`,
      promptRect: { x: 192, y: H - 196, w: W - 208, h: 180 },
    });
    if (c === 0) {
      const t = await this.pickTarget(b);
      return t === null ? null : { kind: 'attack', target: t };
    }
    if (c === 1) {
      const id = await this.spellMenu(true);
      if (!id) return null;
      const sp = this.spellDef(id);
      if (sp.kind === 'attack' && sp.target === 'one') {
        const t = await this.pickTarget(b);
        return t === null ? null : { kind: 'spell', id, target: t };
      }
      return { kind: 'spell', id };
    }
    if (c === 2) {
      return this.pickBattleItem(b, noEscape);
    }
    if (c === 3) {
      const avail = friends;
      const i = await this.list({
        title: 'きずな　仲間の力を借りる',
        items: avail.map((f) => ({ label: `${this.friendName(f)}「${FRIENDS[f].skill}」`, disabled: b.usedFriends.has(f) })),
        x: 16,
        y: 96,
        w: 470,
        desc: (i) => `${FRIENDS[avail[i]].skillDesc}（絆Lv${this.save.bonds[avail[i]]} ${BOND_NAMES[this.save.bonds[avail[i]]]}・戦闘ごとに1回）`,
      });
      if (i < 0) return null;
      return { kind: 'friend', id: avail[i] };
    }
    return { kind: 'escape' };
  }

  private async pickBattleItem(
    b: BattleState,
    noEscape: boolean
  ): Promise<{ kind: 'item' | 'srv_item'; id?: string; invId?: string; target?: number } | null> {
    const ids = Object.keys(this.save.items).filter((k) => ITEMS[k] && this.save.items[k] > 0);
    const srvItems = await this.loadServerConsumables();
    const entries: ({ kind: 'story'; id: string } | { kind: 'srv'; owned: RpgOwnedItem })[] = [
      ...ids.map((id) => ({ kind: 'story' as const, id })),
      ...srvItems.map((owned) => ({ kind: 'srv' as const, owned })),
    ];
    if (!entries.length) {
      await this.bmsg('道具を持っていない。', 800);
      return null;
    }
    const i = await this.list({
      title: 'どうぐ',
      items: entries.map((e) => {
        if (e.kind === 'story') return { label: ITEMS[e.id].name, right: `×${this.save.items[e.id]}` };
        const eff = e.owned.item.effect!;
        const bossLocked = !!eff.boss_only && !b.boss;
        const escapeLocked = !!eff.escape && (b.boss || noEscape);
        return {
          label: e.owned.item.name,
          right: bossLocked ? `ボス専用 ×${e.owned.qty}` : escapeLocked ? `離脱不可 ×${e.owned.qty}` : `×${e.owned.qty}`,
          disabled: bossLocked || escapeLocked,
        };
      }),
      x: 16,
      y: 80,
      w: 440,
      rows: 7,
      desc: (idx) => {
        const e = entries[idx];
        return e.kind === 'story' ? ITEMS[e.id].desc : `${e.owned.item.desc} ${statText(e.owned.item)}`.trim();
      },
    });
    if (i < 0) return null;
    const picked = entries[i];
    if (picked.kind === 'story') return { kind: 'item', id: picked.id };
    const eff = picked.owned.item.effect!;
    if ((eff.dmg || eff.debuff) && eff.dmg_target !== 'all') {
      const t = await this.pickTarget(b);
      if (t === null) return null;
      return { kind: 'srv_item', invId: picked.owned.inv_id, target: t };
    }
    return { kind: 'srv_item', invId: picked.owned.inv_id };
  }

  private async pickTarget(b: BattleState): Promise<number | null> {
    const alive = b.enemies.map((e, i) => [e, i] as const).filter(([e]) => e.alive);
    if (alive.length === 1) return alive[0][1];
    const i = await this.list({
      title: 'だれに？',
      items: alive.map(([e]) => ({ label: e.name })),
      x: 16,
      y: 96,
      w: 300,
      onMove: (k) => (b.target = alive[k][1]),
    });
    b.target = null;
    return i < 0 ? null : alive[i][1];
  }

  private hitEnemy(b: BattleState, e: BEnemy, dmg: number, color = '#ffffff') {
    const idx = b.enemies.indexOf(e);
    e.hp = Math.max(0, e.hp - dmg);
    e.flash = 300;
    b.popups.push({ x: this.enemyX(idx, b.enemies.length), y: FLOOR - 90, text: String(dmg), color, t: 900 });
  }

  private async defeatCheck(b: BattleState) {
    for (const e of b.enemies) {
      if (e.alive && e.hp <= 0) {
        e.alive = false;
        e.dying = 500;
        await this.bmsg(`${e.name}を たおした！`, 700);
      }
    }
  }

  private async playerTurn(b: BattleState, act: { kind: string; id?: string; invId?: string; target?: number }) {
    const st = this.stats();
    const firstAlive = () => b.enemies.find((e) => e.alive);
    const pAtkMult = (b.pAtkBuff ?? 0) > 0 ? 1.2 : 1;
    if (act.kind === 'item' && act.id) {
      const it = ITEMS[act.id];
      if (!it || (this.save.items[act.id] ?? 0) <= 0) return;
      this.save.items[act.id]--;
      if (this.save.items[act.id] <= 0) delete this.save.items[act.id];
      const hp0 = this.save.hp;
      const mp0 = this.save.mp;
      if (it.hp) this.save.hp = Math.min(st.maxhp, this.save.hp + it.hp);
      if (it.mp) this.save.mp = Math.min(st.maxmp, this.save.mp + it.mp);
      this.sfx('heal');
      const parts = [];
      if (this.save.hp > hp0) parts.push(`HPが ${this.save.hp - hp0}`);
      if (this.save.mp > mp0) parts.push(`MPが ${this.save.mp - mp0}`);
      await this.bmsg(`${this.name}は${it.name}を使った！\n${parts.length ? parts.join('、') + ' 回復した。' : 'しかし何も起こらなかった。'}`, 1000);
      return;
    }
    if (act.kind === 'srv_item' && act.invId && this.o.server?.useConsumable) {
      const r = await this.net(() => this.o.server!.useConsumable!(act.invId!, { inBattle: true, isBoss: b.boss }));
      if (typeof r === 'string') {
        this.sfx('buzz');
        await this.bmsg(r, 900);
        return;
      }
      const eff = r.effect;
      await this.bmsg(`${this.name}は ${r.item.name}を使った！`, 600);
      if (eff.escape) {
        this.sfx('ok');
        await this.bmsg('戦場から素早く離脱した！', 800);
        b.escapedByItem = true;
        return;
      }
      if (eff.hp || eff.mp || eff.cure) {
        const hp0 = this.save.hp;
        const mp0 = this.save.mp;
        if (eff.hp) this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round(eff.hp * (this.o.profile?.heal_rate ?? 1)));
        if (eff.mp) this.save.mp = Math.min(st.maxmp, this.save.mp + eff.mp);
        this.sfx('heal');
        const parts: string[] = [];
        if (this.save.hp > hp0) parts.push(`HPが ${this.save.hp - hp0} 回復`);
        if (this.save.mp > mp0) parts.push(`MPが ${this.save.mp - mp0} 回復`);
        if (eff.cure) parts.push('状態が整った');
        if (parts.length) await this.bmsg(`${parts.join('・')}！`, 800);
      }
      if (eff.atk_buff) {
        b.pAtkBuff = Math.max(b.pAtkBuff ?? 0, eff.atk_buff);
        this.sfx('heal');
        await this.bmsg(`${this.name}の 攻魔が上がった！`, 700);
      }
      if (eff.def_buff) {
        b.pDefBuff = Math.max(b.pDefBuff ?? 0, eff.def_buff);
        this.sfx('heal');
        await this.bmsg(`${this.name}の 防御が上がった！`, 700);
      }
      if (eff.spd_buff) {
        b.pSpdBuff = Math.max(b.pSpdBuff ?? 0, eff.spd_buff);
        this.sfx('heal');
        await this.bmsg(`${this.name}の 素早さが上がった！`, 700);
      }
      if (eff.dmg || eff.debuff) {
        const targets = eff.dmg_target === 'all' ? b.enemies.filter((e) => e.alive) : [b.enemies[act.target ?? 0]?.alive ? b.enemies[act.target ?? 0] : firstAlive()!];
        const ti = eff.dmg_target === 'all' ? -1 : b.enemies.indexOf(targets[0]);
        if (eff.dmg) {
          this.sfx('magic');
          b.burst = { color: '#f5b041', t: 450, x: ti < 0 ? W / 2 : this.enemyX(ti, b.enemies.length), y: FLOOR - 80, all: eff.dmg_target === 'all' };
          await this.wait(300);
          for (const e of targets) {
            const eDebMult = (e.debuffTurns ?? 0) > 0 ? 1.15 : 1;
            const dmg = Math.max(1, Math.round((eff.dmg + st.mag * 0.6 - e.df * 0.25) * (0.9 + Math.random() * 0.2) * pAtkMult * eDebMult));
            this.hitEnemy(b, e, dmg, '#ffdf80');
            await this.bmsg(`${e.name}に ${dmg} のダメージ！`, 700);
          }
          await this.defeatCheck(b);
        }
        if (eff.debuff) {
          for (const e of targets) {
            if (!e.alive) continue;
            e.debuffTurns = Math.max(e.debuffTurns ?? 0, eff.debuff);
            await this.bmsg(`${e.name}の 攻防が下がった！`, 650);
          }
        }
      }
      return;
    }
    if (act.kind === 'attack') {
      let e = b.enemies[act.target ?? 0];
      if (!e?.alive) e = firstAlive()!;
      await this.bmsg(`${this.name}の こうげき！`, 450);
      const crit = Math.random() < 0.07;
      const eDebMult = (e.debuffTurns ?? 0) > 0 ? 1.15 : 1;
      const dmg = Math.max(1, Math.round((st.atk - e.df * 0.5) * (0.85 + Math.random() * 0.3) * (crit ? 1.8 : 1) * pAtkMult * eDebMult));
      this.sfx('hit');
      this.hitEnemy(b, e, dmg);
      await this.bmsg(crit ? `会心の一撃！ ${e.name}に ${dmg} のダメージ！` : `${e.name}に ${dmg} のダメージ！`, 800);
      await this.defeatCheck(b);
      return;
    }
    if (act.kind === 'spell' && act.id) {
      const sp = this.spellDef(act.id);
      this.save.mp -= sp.mp;
      await this.bmsg(`${this.name}は ${sp.name}を唱えた！`, 600);
      if (sp.kind === 'heal') {
        const before = this.save.hp;
        // 回復魔法には攻魔バフを乗せない
        this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round((sp.power + st.mag * 0.8) * (this.o.profile?.heal_rate ?? 1)));
        this.sfx('heal');
        await this.bmsg(`HPが ${this.save.hp - before} 回復した！`, 900);
        if (sp.self_buff === 'atk') {
          b.pAtkBuff = 3;
          await this.bmsg(`${this.name}の 攻魔が上がった！`, 700);
        } else if (sp.self_buff === 'def') {
          b.pDefBuff = 3;
          await this.bmsg(`${this.name}の 防御が上がった！`, 700);
        }
        return;
      }
      this.sfx('magic');
      const targets = sp.target === 'all' ? b.enemies.filter((e) => e.alive) : [b.enemies[act.target ?? 0]?.alive ? b.enemies[act.target ?? 0] : firstAlive()!];
      const ti = sp.target === 'all' ? -1 : b.enemies.indexOf(targets[0]);
      b.burst = { color: sp.color, t: 500, x: ti < 0 ? W / 2 : this.enemyX(ti, b.enemies.length), y: FLOOR - 80, all: sp.target === 'all' };
      await this.wait(350);
      const hasBase = !(sp.pct_hp && !sp.hybrid && sp.power <= 0 && !sp.atk_scale && !sp.mag_scale);
      for (const e of targets) {
        const eDebMult = (e.debuffTurns ?? 0) > 0 ? 1.15 : 1;
        const baseRaw = hasBase
          ? (sp.power + st.atk * (sp.atk_scale ?? 0) + st.mag * (sp.mag_scale ?? 1.1) - e.df * (sp.def_scale ?? 0.25)) *
            (0.9 + Math.random() * 0.2) *
            pAtkMult *
            eDebMult
          : 0;
        const baseDmg = hasBase ? Math.max(1, Math.round(baseRaw)) : 0;
        const pctRate = b.boss ? 0.08 : 0.2;
        const pctCap = Math.max(1, Math.floor(e.maxhp * pctRate));
        const pctDmg = sp.pct_hp ? Math.max(1, Math.min(pctCap, Math.round(e.hp * sp.pct_hp))) : 0;
        const dmg = Math.max(1, baseDmg + pctDmg);
        this.hitEnemy(b, e, dmg, sp.color);
        if (sp.debuff && e.hp > 0) {
          e.debuffTurns = 3;
        }
      }
      if (targets.length === 1) await this.bmsg(`${targets[0].name}に ${b.popups[b.popups.length - 1]?.text} のダメージ！`, 800);
      else await this.bmsg(`敵全体に ダメージを与えた！`, 800);
      if (sp.debuff && targets.some((e) => e.hp > 0)) await this.bmsg(`${targets[0].name}は 弱体化した！`, 700);
      if (sp.self_heal_pct) {
        const before = this.save.hp;
        this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round(st.maxhp * sp.self_heal_pct));
        this.sfx('heal');
        await this.bmsg(`HPが ${this.save.hp - before} 回復した！`, 800);
      }
      if (sp.self_buff === 'atk') {
        b.pAtkBuff = 3;
        await this.bmsg(`${this.name}の 攻魔が上がった！`, 700);
      } else if (sp.self_buff === 'def') {
        b.pDefBuff = 3;
        await this.bmsg(`${this.name}の 防御が上がった！`, 700);
      }
      await this.defeatCheck(b);
      return;
    }
    if (act.kind === 'friend' && act.id) {
      const f = act.id as (typeof RPG_FRIENDS)[number];
      const bond = this.save.bonds[f];
      const mult = 0.6 + 0.4 * bond;
      const lv = this.save.lv;
      b.usedFriends.add(f);
      await this.bmsg(`${this.friendName(f)}「${this.name}、まかせて！」`, 900);
      await this.bmsg(`${this.friendName(f)}の ${FRIENDS[f].skill}！`, 600);
      if (f === 'rio') {
        this.sfx('magic');
        b.burst = { color: '#ff6a3d', t: 500, x: W / 2, y: FLOOR - 80, all: true };
        await this.wait(350);
        for (const e of b.enemies.filter((x) => x.alive)) {
          const dmg = Math.max(1, Math.round((22 + lv * 6) * mult * (0.9 + Math.random() * 0.2) - e.df * 0.2));
          this.hitEnemy(b, e, dmg, '#ff6a3d');
        }
        await this.bmsg('炎の嵐が 敵全体を包み込んだ！', 900);
        await this.defeatCheck(b);
      } else if (f === 'mina') {
        const before = this.save.hp;
        this.save.hp = Math.min(st.maxhp, this.save.hp + Math.round((40 + lv * 12) * mult));
        this.sfx('heal');
        await this.bmsg(`やさしい光に包まれ、HPが ${this.save.hp - before} 回復した！`, 1000);
      } else {
        const before = this.save.mp;
        this.save.mp = Math.min(st.maxmp, this.save.mp + Math.round((8 + lv * 1.6) * mult));
        this.sfx('magic');
        const e = firstAlive();
        if (e) {
          const idx = b.enemies.indexOf(e);
          b.burst = { color: '#b28cff', t: 500, x: this.enemyX(idx, b.enemies.length), y: FLOOR - 80, all: false };
          await this.wait(300);
          const dmg = Math.max(1, Math.round((16 + lv * 4.5) * mult * (0.9 + Math.random() * 0.2)));
          this.hitEnemy(b, e, dmg, '#b28cff');
        }
        await this.bmsg(`星の導きで MPが ${this.save.mp - before} 回復した！`, 1000);
        await this.defeatCheck(b);
      }
    }
  }

  private async enemiesTurn(b: BattleState) {
    const st = this.stats();
    const pDefMult = (b.pDefBuff ?? 0) > 0 ? 0.8 : 1;
    for (const e of b.enemies) {
      if (!e.alive || this.save.hp <= 0) continue;
      const skills = e.def.skills ?? [];
      let sk = skills.find((s) => Math.random() < s.rate) ?? null;
      if (sk?.kind === 'heal' && e.hp > e.maxhp * 0.6) sk = null;
      if (sk?.kind === 'heal') {
        const amt = Math.round(sk.power * calcEnemyRate(this.settings) * this.enemyScale.hp);
        e.hp = Math.min(e.maxhp, e.hp + amt);
        this.sfx('heal');
        await this.bmsg(`${e.name}の ${sk.name}！\n${e.name}の傷がふさがっていく……`, 1000);
        continue;
      }
      const eAtkMult = (e.debuffTurns ?? 0) > 0 ? 0.85 : 1;
      let dmg: number;
      if (sk?.kind === 'magic') {
        await this.bmsg(`${e.name}の ${sk.name}！`, 600);
        dmg = Math.max(
          1,
          Math.round(
            (sk.power * calcEnemyRate(this.settings) * this.enemyScale.atk + e.mag * 0.6 - st.def * 0.3) *
              (0.9 + Math.random() * 0.2) *
              eAtkMult *
              pDefMult
          )
        );
      } else {
        await this.bmsg(sk ? `${e.name}の ${sk.name}！` : `${e.name}の こうげき！`, 500);
        const spdBuffMult = (b.pSpdBuff ?? 0) > 0 ? 1.3 : 1;
        const miss = Math.random() < Math.min(0.2, Math.max(0.03, (st.spd * spdBuffMult - e.spd) * 0.01));
        if (miss) {
          await this.bmsg(`${this.name}は ひらりと身をかわした！`, 700);
          continue;
        }
        dmg = Math.max(1, Math.round((e.atk * (sk?.power ?? 1) - st.def * 0.5) * (0.85 + Math.random() * 0.3) * eAtkMult * pDefMult));
      }
      const canEndure = !!this.o.profile?.endure_once && !b.endureUsed && this.save.hp >= 2 && dmg >= this.save.hp;
      if (canEndure) {
        this.save.hp = 1;
        b.endureUsed = true;
      } else {
        this.save.hp = Math.max(0, this.save.hp - dmg);
      }
      b.shake = 300;
      this.sfx('damage');
      await this.bmsg(`${this.name}は ${dmg} のダメージを受けた！`, 800);
      if (canEndure) await this.bmsg('不動の加護が発動し、HP1で踏みとどまった！', 900);
    }
  }

  private updateBattleFx(dt: number) {
    const b = this.battle!;
    b.shake = Math.max(0, b.shake - dt);
    for (const e of b.enemies) {
      e.flash = Math.max(0, e.flash - dt);
      e.dying = Math.max(0, e.dying - dt);
    }
    for (const p of b.popups) {
      p.t -= dt;
      p.y -= dt * 0.04;
    }
    b.popups = b.popups.filter((p) => p.t > 0);
    if (b.burst) {
      b.burst.t -= dt;
      if (b.burst.t <= 0) b.burst = null;
    }
  }

  // ───── エンディング ─────

  async playEnding(lines: string[]) {
    await this.fadeTo(1);
    const prev = this.mode;
    this.mode = 'ending';
    this.ending = { lines: [], t: 0 };
    await this.fadeTo(0);
    for (const ln of lines) {
      this.ending.lines.push(ln);
      await this.wait(ln ? 1400 : 500);
    }
    await this.wait(1500);
    await this.say('Welcome to ELYSIA.\n— Your story begins here.');
    await this.fadeTo(1);
    this.ending = null;
    this.mode = prev === 'ending' ? 'field' : prev;
    await this.fadeTo(0);
  }

  // ───── 描画 ─────

  private render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    if (this.battle?.shake) ctx.translate(Math.round((Math.random() - 0.5) * 8), Math.round((Math.random() - 0.5) * 6));
    switch (this.mode) {
      case 'loading':
        ctx.fillStyle = '#07051a';
        ctx.fillRect(0, 0, W, H);
        break;
      case 'title':
        this.drawTitle(ctx);
        break;
      case 'create':
        this.drawCreate(ctx);
        break;
      case 'field':
        this.drawField(ctx);
        break;
      case 'battle':
        this.drawBattle(ctx);
        break;
      case 'ending':
        this.drawEnding(ctx);
        break;
      case 'labyrinth':
        this.drawLabyrinthScene(ctx);
        break;
    }
    ctx.restore();
    for (const m of this.modals) m.render(this, ctx);
    if (this.toastMsg) {
      ctx.font = font(18);
      const w = ctx.measureText(this.toastMsg.text).width + 40;
      drawWindow(ctx, (W - w) / 2, 20, w, 44);
      text(ctx, this.toastMsg.text, W / 2, 32, '#f0d060', 18, 'center');
    }
    if (this.netBusy > 0 && performance.now() - this.netBusySince >= 150) {
      drawWindow(ctx, W - 122, H - 46, 110, 34, 0.88);
      text(ctx, '通信中...', W - 67, H - 37, '#f0d060', 16, 'center');
    }
    if (this.fade > 0) {
      ctx.fillStyle = `rgba(4, 2, 14, ${this.fade})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  private skyGradient(ctx: CanvasRenderingContext2D) {
    if (!this.cachedSkyGrad) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07051a');
      g.addColorStop(0.6, '#1d1450');
      g.addColorStop(1, '#3a2a6a');
      this.cachedSkyGrad = g;
    }
    return this.cachedSkyGrad;
  }

  private drawSky(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = this.skyGradient(ctx);
    ctx.fillRect(0, 0, W, H);
    for (const s of this.stars) {
      const a = 0.4 + 0.6 * Math.abs(Math.sin(this.time / 700 + s.p));
      ctx.fillStyle = `rgba(255, 250, 220, ${a})`;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
    }
  }

  private drawCastle(ctx: CanvasRenderingContext2D) {
    // 月
    ctx.fillStyle = '#fff6d0';
    ctx.beginPath();
    ctx.arc(520, 90, 34, 0, Math.PI * 2);
    ctx.fill();
    // 三日月: 空と同じ色で欠けさせる
    ctx.fillStyle = this.skyGradient(ctx);
    ctx.beginPath();
    ctx.arc(506, 80, 30, 0, Math.PI * 2);
    ctx.fill();
    // 学院（夜のお城）
    if (!this.nightCastle) this.nightCastle = buildNightCastle();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.nightCastle, 0, 0, W, H);
    // 窓の灯りがゆらぐ
    ctx.fillStyle = `rgba(255,200,120,${0.04 + 0.03 * Math.sin(this.time / 700)})`;
    ctx.fillRect(0, 180, W, 220);
  }

  private drawTitle(ctx: CanvasRenderingContext2D) {
    this.drawSky(ctx);
    this.drawCastle(ctx);
    const title = this.settings.title;
    const bob = Math.sin(this.time / 900) * 3;
    ctx.font = font(72, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(title, W / 2 + 4, 70 + bob + 4);
    const g = ctx.createLinearGradient(0, 70, 0, 150);
    g.addColorStop(0, '#fff6c0');
    g.addColorStop(0.5, '#f0c040');
    g.addColorStop(1, '#b07818');
    ctx.fillStyle = g;
    ctx.fillText(title, W / 2, 70 + bob);
    text(ctx, `— ${this.settings.subtitle} —`, W / 2, 160 + bob, '#e8e0ff', 24, 'center');
    if (!this.modals.length && Math.floor(this.time / 600) % 2 === 0) {
      text(ctx, 'PRESS  A / ENTER', W / 2, 340, '#f0d060', 22, 'center');
    }
    text(ctx, 'Welcome to ELYSIA. — Your story begins here.', W / 2, H - 30, '#8a80b0', 14, 'center');
  }

  private drawCreate(ctx: CanvasRenderingContext2D) {
    this.drawSky(ctx);
    const attrs = SELECTABLE_RPG_ATTRS;
    const a = attrs[this.createSel] ?? attrs[0];
    const def = ATTRS[a];
    const spr = this.playerSprite(a);
    const frame = [1, 0, 2, 0][Math.floor(this.time / 200) % 4];
    const dir = (Math.floor(this.time / 1500) % 4) as Dir;
    // 魔法陣
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.6 + 0.3 * Math.sin(this.time / 300);
    ctx.beginPath();
    ctx.ellipse(440, 250, 120, 40, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(440, 244, 26, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    const createImg = spr[[0, 1, 3, 2][dir]][frame];
    const createScale = Math.min(96 / Math.max(1, createImg.width), 96 / Math.max(1, createImg.height));
    const cw = Math.round(createImg.width * createScale);
    const ch = Math.round(createImg.height * createScale);
    ctx.imageSmoothingEnabled = createImg.width > cw;
    ctx.drawImage(createImg, Math.round(440 - cw / 2), Math.round(244 - ch + 4), cw, ch);
    ctx.imageSmoothingEnabled = false;
    // 確認の質問が出ている間は能力の枠を隠す（重なるので）
    if (this.modals.length > 1) return;
    const st = statsAt(a, 1);
    drawWindow(ctx, 300, 290, 320, 96);
    text(ctx, `HP ${st.hp}  MP ${st.mp}  素早さ ${st.spd}`, 318, 304, '#f4f0ff', 18);
    text(ctx, `攻撃 ${st.atk}  防御 ${st.def}  魔力 ${st.mag}`, 318, 332, '#f4f0ff', 18);
    text(ctx, `最初の魔法: ${SPELLS[def.spells[0].id].name}`, 318, 358, def.color, 16);
  }

  private drawEnding(ctx: CanvasRenderingContext2D) {
    this.drawSky(ctx);
    if (!this.ending) return;
    const lines = this.ending.lines;
    if (this.endingWrapCache.len !== lines.length) {
      ctx.font = font(19);
      this.endingWrapCache = {
        len: lines.length,
        lines: lines.map((ln) => wrapText(ctx, ln, W - 96)),
      };
    }
    const topY = 24;
    // ダイアログ枠（y = H - 150）が出ている間はその上までに収め、文字が埋まらないようにする
    const bottomY = this.modals.length > 0 ? H - 166 : H - 36;
    const maxH = Math.max(40, bottomY - topY);
    const lineH = 26;
    const paraGap = 8;
    const all = this.endingWrapCache.lines;
    const visible: string[][] = [];
    let usedH = 0;
    for (let i = all.length - 1; i >= 0; i--) {
      const h = all[i].length * lineH + (visible.length ? paraGap : 0);
      if (visible.length > 0 && usedH + h > maxH) break;
      visible.unshift(all[i]);
      usedH += h;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, topY, W, maxH);
    ctx.clip();
    let y = topY;
    visible.forEach((wrapped, i) => {
      const a = Math.min(1, 0.4 + (i + 1) / visible.length);
      ctx.globalAlpha = a;
      for (const w of wrapped) {
        text(ctx, w, W / 2, y, '#efe8ff', 19, 'center');
        y += lineH;
      }
      y += paraGap;
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private camera() {
    const p = this.player;
    const px = (p.moving > 0 ? p.fromX + (p.x - p.fromX) * p.moving : p.x) * T + T / 2;
    const py = (p.moving > 0 ? p.fromY + (p.y - p.fromY) * p.moving : p.y) * T + T / 2;
    const mw = this.map.tiles[0].length * T;
    const mh = this.map.tiles.length * T;
    const cx = mw <= W ? (mw - W) / 2 : Math.max(0, Math.min(mw - W, px - W / 2));
    // 空があるマップ（お城の前など）は少し上を広く見せる
    const bias = this.map.tiles[0].includes('V') ? 80 : 0;
    const cy = mh <= H ? (mh - H) / 2 : Math.max(0, Math.min(mh - H, py - H / 2 - bias));
    return { cx: Math.round(cx), cy: Math.round(cy) };
  }

  private drawMapLayer(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, cx: number, cy: number) {
    const mw = img.width * S;
    const mh = img.height * S;
    if (mw <= W && mh <= H) {
      ctx.drawImage(img, -cx, -cy, mw, mh);
      return;
    }
    const sx0 = Math.max(0, Math.floor(cx / S));
    const sy0 = Math.max(0, Math.floor(cy / S));
    const sx1 = Math.min(img.width, Math.ceil((cx + W) / S));
    const sy1 = Math.min(img.height, Math.ceil((cy + H) / S));
    const sw = sx1 - sx0;
    const sh = sy1 - sy0;
    if (sw <= 0 || sh <= 0) return;
    ctx.drawImage(img, sx0, sy0, sw, sh, sx0 * S - cx, sy0 * S - cy, sw * S, sh * S);
  }

  private getLightMask(): HTMLCanvasElement {
    if (!this.lightMaskCanvas) {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 128;
      const c = cv.getContext('2d')!;
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      this.lightMaskCanvas = cv;
    }
    return this.lightMaskCanvas;
  }

  private getColoredLight(color: string): HTMLCanvasElement {
    let cv = this.coloredLightCache.get(color);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 128;
      const c = cv.getContext('2d')!;
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, `rgba(${color},0.12)`);
      g.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      this.coloredLightCache.set(color, cv);
    }
    return cv;
  }

  private getVignette(dark: boolean): HTMLCanvasElement {
    let cv = this.vignetteCache.get(dark);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const c = cv.getContext('2d')!;
      const v = c.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.92);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, dark ? 'rgba(0,0,10,0.55)' : 'rgba(10,5,30,0.38)');
      c.fillStyle = v;
      c.fillRect(0, 0, W, H);
      this.vignetteCache.set(dark, cv);
    }
    return cv;
  }

  private getTintGrad(ctx: CanvasRenderingContext2D, key: string, c0: string, c1: string): CanvasGradient {
    let g = this.cachedTintGrads.get(key);
    if (!g) {
      g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, c0);
      g.addColorStop(1, c1);
      this.cachedTintGrads.set(key, g);
    }
    return g;
  }

  private getFireflySprite(): HTMLCanvasElement {
    if (!this.fireflySprite) {
      const cv = document.createElement('canvas');
      cv.width = 24;
      cv.height = 24;
      const c = cv.getContext('2d')!;
      const g = c.createRadialGradient(12, 12, 0, 12, 12, 12);
      g.addColorStop(0, 'rgba(220,255,120,0.55)');
      g.addColorStop(1, 'rgba(220,255,120,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 24, 24);
      c.fillStyle = 'rgba(255,255,200,1)';
      c.fillRect(11, 11, 3, 3);
      this.fireflySprite = cv;
    }
    return this.fireflySprite;
  }

  private drawField(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#07051a';
    ctx.fillRect(0, 0, W, H);
    if (!this.map || !this.player) return;
    const { cx, cy } = this.camera();
    const frame = Math.floor(this.time / 500) % 2;
    const rm = this.rendered!;
    ctx.imageSmoothingEnabled = false;
    const bgImg = getMapBackgroundImage(this.map.id);
    if (bgImg && bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bgImg, -cx, -cy, this.map.tiles[0].length * T, this.map.tiles.length * T);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    } else {
      this.drawMapLayer(ctx, rm.base[frame], cx, cy);
    }
    // 宝箱
    for (const c of this.map.chests) {
      const img = this.hasFlag(`chest_${c.id}`) ? this.objects.chest_open : this.objects.chest;
      ctx.drawImage(img, c.x * T - cx, c.y * T - cy, T, T);
    }
    // 採集ポイント（小さな光が点滅する）
    if (this.o.server?.gather) {
      const on = Math.floor(this.time / 400) % 2 === 0;
      for (const g of GATHER_POINTS) {
        if (g.map !== this.map.id) continue;
        const gx = g.x * T - cx;
        const gy = g.y * T - cy;
        ctx.fillStyle = on ? '#fff6a8' : '#8fe8ff';
        ctx.fillRect(gx + T / 2 - 2, gy + T / 2 - 8, 4, 16);
        ctx.fillRect(gx + T / 2 - 8, gy + T / 2 - 2, 16, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx + T / 2 - 2, gy + T / 2 - 2, 4, 4);
      }
    }
    // 建物スプライト＋キャラ（下にいるものを手前に描く）
    const buildings = BUILDING_SPRITES[this.map.id] ?? [];
    const drawables: Array<
      | { sortY: number; kind: 'actor'; actor: Actor }
      | { sortY: number; kind: 'building'; building: (typeof buildings)[number] }
    > = [
      ...[...this.npcs, this.player].map((actor) => ({ sortY: this.actorY(actor), kind: 'actor' as const, actor })),
      ...buildings.map((building) => ({ sortY: building.y + building.h - 1.5, kind: 'building' as const, building })),
    ];
    drawables.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawables) {
      if (item.kind === 'actor') {
        this.drawActor(ctx, item.actor, cx, cy);
      } else {
        const b = item.building;
        const img = getBuildingSpriteImage(b.src);
        if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) continue;
        const { dx, dy, dw, dh } = calcBuildingDrawRect(b, img.naturalWidth, img.naturalHeight, T);
        // 建物本体の真下だけにごく柔らかい接地影
        ctx.fillStyle = 'rgba(16, 12, 24, 0.22)';
        ctx.beginPath();
        ctx.ellipse(dx + dw * 0.5 - cx, (b.y + b.h) * T - cy - 2, dw * 0.42, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, dx - cx, dy - cy, dw, dh);
        ctx.restore();
        ctx.imageSmoothingEnabled = false;
      }
    }
    if (!bgImg) this.drawMapLayer(ctx, rm.over, cx, cy);
    this.drawAtmosphere(ctx, cx, cy);
    // 学院祭の飾り
    if (this.map.id === 'campus' && this.save.chapter === 2) this.drawFestival(ctx, cx, cy);
    // マップ名
    if (this.mapBanner > 0) {
      ctx.globalAlpha = Math.min(1, this.mapBanner / 400);
      ctx.font = font(20);
      const w = ctx.measureText(this.map.name).width + 48;
      drawWindow(ctx, 16, 16, w, 44);
      text(ctx, this.map.name, 40, 28, '#f0d060', 20);
      ctx.globalAlpha = 1;
    }
    if (!this.modals.length && !this.busy) text(ctx, 'B/X: メニュー', W - 14, H - 26, 'rgba(255,255,255,0.45)', 14, 'right');
    if (this.debugBuildings) {
      const srcs = [...buildings.map((b) => b.src)];
      const bgSrc = MAP_BACKGROUNDS[this.map.id];
      if (bgSrc) srcs.unshift(bgSrc);
      const lines = [`map:${this.map.id} (${srcs.length})`, ...srcs.map((s) => `${s.split('/').pop()}: ${getBuildingImageDebugStatus(s)}`)];
      const lh = 14;
      const bw = 360;
      const bh = lines.length * lh + 10;
      const by = H - bh - 8;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(8, by, bw, bh);
      ctx.font = '11px monospace';
      ctx.fillStyle = '#a7f3d0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((line, i) => ctx.fillText(line, 14, by + 5 + i * lh));
    }
  }

  /** 光・粒・影などの空気感 */
  private drawAtmosphere(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const m = this.map;
    const t = this.time;
    const outdoor = m.bg === 'field' || m.bg === 'forest';
    // 雲の影（外）
    if (outdoor) {
      ctx.fillStyle = m.bg === 'forest' ? 'rgba(0,10,20,0.10)' : 'rgba(20,30,60,0.08)';
      for (let i = 0; i < 4; i++) {
        const span = this.map.tiles[0].length * T + 600;
        const x = ((t / 60 + i * 397) % span) - 300 - cx;
        const y = ((i * 263) % (this.map.tiles.length * T)) - cy;
        ctx.beginPath();
        ctx.ellipse(x, y, 170 + i * 30, 70 + (i % 2) * 30, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 森: 木もれ日
    if (m.bg === 'forest') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) {
        const a = 0.05 + 0.035 * Math.sin(t / 1400 + i * 1.7);
        const x = ((i * 173 + 40) % W) - ((cx * 0.3) % 200);
        const g = ctx.createLinearGradient(x, 0, x + 120, H);
        g.addColorStop(0, `rgba(255,250,200,${a})`);
        g.addColorStop(1, 'rgba(255,250,200,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 46, 0);
        ctx.lineTo(x + 210, H);
        ctx.lineTo(x + 120, H);
        ctx.fill();
      }
      ctx.restore();
    }
    // 暗いマップ: 明かり以外を暗くする
    if (m.dark) {
      if (!this.darkCanvas) {
        this.darkCanvas = document.createElement('canvas');
        this.darkCanvas.width = W;
        this.darkCanvas.height = H;
      }
      const d = this.darkCanvas.getContext('2d')!;
      const mask = this.getLightMask();
      d.globalCompositeOperation = 'source-over';
      d.globalAlpha = 1;
      d.clearRect(0, 0, W, H);
      d.fillStyle = m.bg === 'tower' ? 'rgba(10,6,30,0.80)' : 'rgba(6,4,16,0.84)';
      d.fillRect(0, 0, W, H);
      d.globalCompositeOperation = 'destination-out';
      const hole = (x: number, y: number, r: number, a = 1) => {
        if (x < -r || x > W + r || y < -r || y > H + r) return;
        d.globalAlpha = a;
        d.drawImage(mask, x - r, y - r, r * 2, r * 2);
      };
      const p = this.player;
      const ppx = (p.moving > 0 ? p.fromX + (p.x - p.fromX) * p.moving : p.x) * T + T / 2 - cx;
      const ppy = (p.moving > 0 ? p.fromY + (p.y - p.fromY) * p.moving : p.y) * T + T / 2 - cy;
      hole(ppx, ppy - 10, 150 + Math.sin(t / 300) * 4);
      for (const l of this.rendered!.lights) {
        const fl = l.flicker ? 1 + Math.sin(t / 90 + l.x * 3) * 0.05 + Math.sin(t / 37 + l.y) * 0.03 : 1 + Math.sin(t / 700 + l.x) * 0.06;
        hole(l.x * T - cx, l.y * T - cy, l.r * T * fl, 0.95);
      }
      d.globalAlpha = 1;
      ctx.drawImage(this.darkCanvas, 0, 0);
      // 色つきの光（重なっても白飛びしないよう screen 合成）
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const l of this.rendered!.lights) {
        const x = l.x * T - cx;
        const y = l.y * T - cy;
        const r = l.r * T * 0.8 * (l.flicker ? 1 + Math.sin(t / 80 + l.x) * 0.06 : 1);
        if (x < -r || x > W + r || y < -r || y > H + r) continue;
        ctx.drawImage(this.getColoredLight(l.color), x - r, y - r, r * 2, r * 2);
      }
      ctx.restore();
    } else if (m.bg === 'hall') {
      // 室内: 窓からのあたたかい光
      ctx.fillStyle = this.getTintGrad(ctx, 'hall', 'rgba(255,220,150,0.10)', 'rgba(40,20,60,0.12)');
      ctx.fillRect(0, 0, W, H);
    } else if (outdoor) {
      // 外: 日ざし（学院祭は夕暮れ）
      const evening = this.save.chapter === 2 && m.id === 'campus';
      ctx.fillStyle = evening
        ? this.getTintGrad(ctx, 'evening', 'rgba(255,140,80,0.20)', 'rgba(80,30,120,0.22)')
        : this.getTintGrad(ctx, 'outdoor', 'rgba(255,240,190,0.10)', 'rgba(30,40,90,0.08)');
      ctx.fillRect(0, 0, W, H);
    }
    // 舞う粒
    this.drawParticles(ctx, cx, cy);
    // 周辺を少し暗く
    ctx.drawImage(this.getVignette(!!m.dark), 0, 0);
  }

  private drawParticles(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const m = this.map;
    const t = this.time;
    const kind = m.id === 'gate' ? 'petal' : m.bg === 'forest' ? 'firefly' : m.bg === 'field' ? 'mote' : m.dark ? 'dust' : 'mote_in';
    const n = kind === 'petal' ? 26 : kind === 'firefly' ? 22 : kind === 'dust' ? 30 : 16;
    const ox = -((cx * 0.6) % W);
    const oy = -((cy * 0.6) % H);
    const sprite = kind === 'firefly' ? this.getFireflySprite() : null;
    if (kind === 'firefly') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
    }
    for (let i = 0; i < n; i++) {
      const seed = i * 9301 + 49297;
      const r1 = ((seed * 233) % 1000) / 1000;
      const r2 = ((seed * 571) % 1000) / 1000;
      const r3 = ((seed * 877) % 1000) / 1000;
      let x: number;
      let y: number;
      if (kind === 'petal') {
        const sp = 0.03 + r3 * 0.03;
        y = ((r2 * H + t * sp) % (H + 40)) - 20;
        x = (((r1 * W + t * sp * 0.8 + Math.sin(t / 700 + i) * 30 + ox) % W) + W) % W;
        const flip = Math.sin(t / 240 + i * 2);
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 ? '#ffc6dc' : '#ff9ec4';
        ctx.fillRect(Math.round(x), Math.round(y), 4, Math.max(1, Math.round(3 * Math.abs(flip))) + 1);
      } else if (kind === 'firefly') {
        x = (((r1 * W + Math.sin(t / (1500 + r3 * 900) + i) * 60 + ox) % W) + W) % W;
        y = (((r2 * H + Math.cos(t / (1700 + r1 * 900) + i * 1.3) * 40 + oy) % H) + H) % H;
        const a = Math.max(0, Math.sin(t / (500 + r3 * 400) + i * 7));
        if (a <= 0.01) continue;
        ctx.globalAlpha = a;
        ctx.drawImage(sprite!, Math.round(x) - 12, Math.round(y) - 12);
      } else {
        const sp = kind === 'dust' ? 0.006 : 0.015;
        y = H - (((r2 * H + t * sp * (0.6 + r3)) % (H + 20)) - 10);
        x = (((r1 * W + Math.sin(t / 1300 + i) * 18 + ox) % W) + W) % W;
        const a = 0.35 + 0.35 * Math.sin(t / 400 + i * 3);
        ctx.fillStyle =
          kind === 'dust'
            ? `rgba(200,190,230,${a * 0.6})`
            : kind === 'mote_in'
              ? `rgba(255,230,160,${a * 0.6})`
              : i % 2
                ? `rgba(255,240,150,${a})`
                : `rgba(190,230,255,${a})`;
        const sz = kind === 'dust' ? 2 : 2 + (i % 2);
        ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
      }
    }
    if (kind === 'firefly') {
      ctx.restore();
    }
  }

  private drawFestival(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const cols = ['#ff6a3d', '#ffd84a', '#5fd38a', '#3da5ff', '#b28cff'];
    for (let i = 0; i < 30; i++) {
      const x = 5 * T + i * T * 0.7 - cx;
      const y = 8 * T - 10 - cy + Math.sin(i * 0.9) * 4;
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y);
      ctx.lineTo(x + 6, y + 12);
      ctx.fill();
    }
    // 光の粒
    for (let i = 0; i < 18; i++) {
      const t = (this.time / 30 + i * 53) % 480;
      const x = ((i * 97) % 30) * T - cx;
      ctx.fillStyle = cols[i % cols.length];
      ctx.globalAlpha = 0.7;
      ctx.fillRect(x, H - t, 4, 4);
      ctx.globalAlpha = 1;
    }
  }

  private actorY(a: Actor) {
    return a.moving > 0 ? a.fromY + (a.y - a.fromY) * a.moving : a.y;
  }

  private drawActor(ctx: CanvasRenderingContext2D, a: Actor, cx: number, cy: number) {
    const fx = a.moving > 0 ? a.fromX + (a.x - a.fromX) * a.moving : a.x;
    const fy = a.moving > 0 ? a.fromY + (a.y - a.fromY) * a.moving : a.y;
    const sx = Math.round(fx * T - cx);
    const sy = Math.round(fy * T - cy);
    if (a.monster) {
      const img = this.getMonsters()[a.monster];
      const sz = calcFieldMonsterSize(a.monster, img.width, img.height);
      const bob = Math.round(Math.sin(this.time / 400) * 3);
      ctx.imageSmoothingEnabled = sz.smooth;
      ctx.drawImage(img, Math.round(sx + T / 2 - sz.w / 2), Math.round(sy + T - sz.h + bob), sz.w, sz.h);
      ctx.imageSmoothingEnabled = false;
      return;
    }
    if (!a.sprite) return;
    const dirIdx = a.dir;
    const walking = a.moving > 0;
    const frame = walking && a.moving < 0.5 ? 1 + a.frame : 0;
    const img = a.sprite[dirIdx][frame];
    ctx.fillStyle = 'rgba(10,6,20,0.32)';
    ctx.beginPath();
    ctx.ellipse(sx + T / 2, sy + T - 3, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const size = spriteDrawSize(img, a.sprite.custom);
    // 画像のキャラは歩くときに少し弾ませる
    const hop = a.sprite.custom && walking ? -Math.round(Math.abs(Math.sin(a.moving * Math.PI)) * 3) : 0;
    ctx.imageSmoothingEnabled = size.smooth;
    ctx.drawImage(img, Math.round(sx + T / 2 - size.w / 2), sy + T - size.h + 2 + hop, size.w, size.h);
    ctx.imageSmoothingEnabled = false;
  }

  drawStatus(ctx: CanvasRenderingContext2D) {
    const s = this.save;
    const st = this.stats();
    drawWindow(ctx, 40, 30, W - 80, H - 60);
    const spr = this.player?.sprite ?? this.playerSprite(s.attr);
    if (spr.portrait) {
      ctx.imageSmoothingEnabled = spr.portrait.width > 80;
      ctx.drawImage(spr.portrait, 60, 44, 80, 80);
      ctx.imageSmoothingEnabled = false;
    }
    text(ctx, s.name, 150, 56, '#ffffff', 26);
    const fac = this.o.profile?.faction;
    const facLabel = fac && fac !== 'none' ? FACTION_DEFS[fac].shortName : '学生';
    text(
      ctx,
      `${ATTRS[s.attr].name}の属性　Lv ${s.lv}　${facLabel}`,
      150,
      92,
      ATTRS[s.attr].color,
      20
    );
    const rows: [string, string][] = [
      ['HP', `${s.hp} / ${st.maxhp}`],
      ['MP', `${s.mp} / ${st.maxmp}`],
      ['攻撃', `${st.atk}`],
      ['防御', `${st.def}`],
      ['魔力', `${st.mag}`],
      ['素早さ', `${st.spd}`],
    ];
    const b = this.bonus;
    const eq = this.o.profile?.equipment;
    if (eq?.title) text(ctx, `称号「${eq.title.name}」`, 150, 118, '#f0d060', 16);
    rows.forEach(([k, v], i) => {
      text(ctx, k, 72, 146 + i * 30, '#c9b8ff', 20);
      text(ctx, v, 300, 146 + i * 30, '#ffffff', 20, 'right');
    });
    const right: [string, string][] = [
      ['杖', EQUIPS[s.weapon]?.name ?? '-'],
      ['ローブ', EQUIPS[s.armor]?.name ?? '-'],
      ['次のLvまで', s.lv >= MAX_LEVEL ? 'MAX' : `${expToNext(s.lv) - s.exp}`],
      ['所持金', `${s.gold} G`],
      ['プレイ時間', fmtTime(s.play_seconds)],
      ['進行', CHAPTER_LABELS[s.chapter] ?? ''],
    ];
    right.forEach(([k, v], i) => {
      text(ctx, k, 332, 146 + i * 30, '#c9b8ff', 20);
      text(ctx, v, W - 64, 146 + i * 30, '#ffffff', 20, 'right');
    });
    text(
      ctx,
      `覚えている魔法: ${
        this.spells()
          .map((id) => this.spellDef(id).name)
          .join('・') || 'なし'
      }`,
      72,
      332,
      '#dcd6f0',
      15
    );
    text(ctx, `難しさ ★${s.challenge + 1}（最大 ★${MAX_CHALLENGE + 1}）`, 72, 358, '#f0d060', 15);
    if (b.hp || b.atk || b.mag || b.def) text(ctx, `上乗せ 体+${b.hp} 攻+${b.atk} 魔+${b.mag} 防+${b.def}`, 300, 358, '#8fd0ff', 15);
    const fb = this.o.profile?.faction_bonus;
    if (fb && (fb.hp || fb.atk || fb.mag || fb.def || fb.spd)) {
      text(ctx, `派閥補正 体+${fb.hp} 攻+${fb.atk} 魔+${fb.mag} 防+${fb.def} 速+${fb.spd}`, 72, 382, '#ffe58f', 14);
    }
    const gear = [eq?.weapon, eq?.armor, eq?.accessory]
      .filter((g): g is NonNullable<typeof g> => !!g)
      .map((g) => `${g.name}${formatGearTag(g)}`);
    if (gear.length) text(ctx, `サーバー装備: ${gear.join('・')}`, 72, 404, '#8fd0ff', 14);
    text(ctx, 'A/B: もどる', W - 64, H - 56, '#8a80b0', 14, 'right');
  }

  drawBonds(ctx: CanvasRenderingContext2D) {
    drawWindow(ctx, 40, 30, W - 80, H - 60);
    text(ctx, 'きずな　— 学院で出会った仲間たち —', 64, 50, '#f0d060', 20);
    RPG_FRIENDS.forEach((f, i) => {
      const d = FRIENDS[f];
      const lv = this.save.bonds[f];
      const y = 96 + i * 108;
      const spr = this.sprite(LOOKS[f] ? f : d.look);
      if (spr.portrait) {
        ctx.imageSmoothingEnabled = spr.portrait.width > 64;
        ctx.drawImage(spr.portrait, 60, y - 6, 64, 64);
        ctx.imageSmoothingEnabled = false;
      }
      text(ctx, `${lv > 0 ? this.friendName(f) : '？？？'}　${lv > 0 ? d.title : ''}`, 140, y, '#ffffff', 20);
      text(ctx, `絆Lv ${lv}　${lv > 0 ? BOND_NAMES[lv] : 'まだ出会っていない'}`, 140, y + 28, '#c9b8ff', 18);
      for (let k = 0; k < 3; k++) text(ctx, k < lv ? '♥' : '♡', 420 + k * 26, y + 26, k < lv ? '#ff7aa8' : '#6a6090', 22);
      if (lv > 0) text(ctx, `戦闘「きずな」: ${d.skill}（${d.skillDesc}）`, 140, y + 56, '#a8a0c8', 15);
    });
    text(ctx, '仲間と話すと、章が進むごとに絆が深まる。', 64, H - 72, '#8a80b0', 15);
  }

  private drawBattle(ctx: CanvasRenderingContext2D) {
    const b = this.battle;
    if (!b) return;
    let bgImg = this.battleBgs.get(b.bg);
    if (!bgImg) {
      bgImg = buildBattleBg(b.bg);
      this.battleBgs.set(b.bg, bgImg);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0a0818';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(bgImg, 0, 0, W, BG_H * 2);
    // 床の円
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(W / 2, FLOOR, 280, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    // 敵
    b.enemies.forEach((e, i) => {
      if (!e.alive && e.dying <= 0) return;
      const img = e.img ?? this.getMonsters()[e.def.sprite];
      const sz = calcBattleEnemySize({
        isChar: !!e.img,
        spriteKey: e.def.sprite,
        enemyCount: b.enemies.length,
        imgW: img.width,
        imgH: img.height,
      });
      const w = sz.w;
      const h = sz.h;
      const x = this.enemyX(i, b.enemies.length) - w / 2;
      const bob = Math.sin(this.time / 380 + i) * 4;
      const y = FLOOR - h + 8 + bob;
      ctx.save();
      if (!e.alive) {
        ctx.globalAlpha = e.dying / 500;
        ctx.filter = 'brightness(2.5) saturate(0)';
      } else if (e.flash > 0 && Math.floor(e.flash / 60) % 2 === 0) ctx.globalAlpha = 0.25;
      if (b.target === i) {
        ctx.fillStyle = 'rgba(240,208,96,0.25)';
        ctx.beginPath();
        ctx.ellipse(x + w / 2, FLOOR + 2, w / 2, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.imageSmoothingEnabled = sz.smooth;
      ctx.drawImage(img, Math.round(x), Math.round(y), w, h);
      ctx.restore();
      if (e.alive) {
        const bw = b.boss ? 240 : 90;
        bar(ctx, this.enemyX(i, b.enemies.length) - bw / 2, FLOOR + 6, bw, 8, e.hp / e.maxhp, b.boss ? '#c04af0' : '#e85a5a');
        text(ctx, e.name, this.enemyX(i, b.enemies.length), FLOOR + 17, '#f4f0ff', 15, 'center');
      }
    });
    // 魔法の光
    if (b.burst) {
      const k = 1 - b.burst.t / 500;
      ctx.globalAlpha = Math.max(0, 0.8 - k * 0.8);
      ctx.fillStyle = b.burst.color;
      if (b.burst.all) {
        ctx.fillRect(0, 90, W, (FLOOR - 90) * Math.min(1, k * 2));
      } else {
        ctx.beginPath();
        ctx.arc(b.burst.x, b.burst.y, 20 + k * 110, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    for (const p of b.popups) {
      ctx.globalAlpha = Math.min(1, p.t / 300);
      text(ctx, p.text, p.x, p.y, p.color, 28, 'center');
      ctx.globalAlpha = 1;
    }
    // 主人公のステータス（闘技場ではサーバーが決めた PvP の HP・MP）
    const pv = b.pvp;
    const st = pv ? null : this.stats();
    const hp = pv ? pv.hp : this.save.hp;
    const maxhp = pv ? pv.maxhp : st!.maxhp;
    const mp = pv ? pv.mp : this.save.mp;
    const maxmp = pv ? pv.maxmp : st!.maxmp;
    drawWindow(ctx, 16, 12, W - 32, 72);
    text(ctx, `${pv ? pv.name : this.save.name}`, 36, 24, '#ffffff', 20);
    text(ctx, b.hudLabel ?? (pv ? '闘技場' : `Lv ${this.save.lv}`), 36, 52, '#c9b8ff', 16);
    text(ctx, `HP ${hp}/${maxhp}`, 210, 24, hp < maxhp * 0.3 ? '#ff8a8a' : '#ffffff', 18);
    bar(ctx, 210, 52, 180, 10, hp / maxhp, hp < maxhp * 0.3 ? '#e85a5a' : '#5ad07a');
    text(ctx, `MP ${mp}/${maxmp}`, 420, 24, '#ffffff', 18);
    bar(ctx, 420, 52, 180, 10, maxmp ? mp / maxmp : 0, '#5a9af0');
  }
}

export { makeCanvas };
