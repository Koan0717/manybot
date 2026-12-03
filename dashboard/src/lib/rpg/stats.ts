/**
 * VC（通話）レベルでもらえる能力ポイントの計算。
 * サーバー（保存・検査）とブラウザ（ゲーム・メンバー画面）の両方から使うので、DOM や DB は使わない。
 */

export const RPG_STAT_KEYS = ['hp', 'atk', 'mag', 'def'] as const;
export type RpgStatKey = (typeof RPG_STAT_KEYS)[number];
export type RpgAlloc = Record<RpgStatKey, number>;

export const RPG_STAT_LABELS: Record<RpgStatKey, string> = { hp: '体力', atk: '攻撃力', mag: '魔力', def: '防御力' };

export const EMPTY_ALLOC: RpgAlloc = Object.freeze({ hp: 0, atk: 0, mag: 0, def: 0 }) as RpgAlloc;

const MAX_POINTS_PER_STAT = 100_000;

/** もらえるポイントの合計 = (VCレベル - 1) × 1レベルあたり */
export function availablePoints(vcLevel: number, perLevel: number): number {
  const lv = Number.isFinite(vcLevel) ? Math.floor(vcLevel) : 1;
  return Math.max(0, lv - 1) * Math.max(0, Math.floor(perLevel) || 0);
}

/** 送られた振り分けを検査する。0以上の整数でない値があれば null。知らないキーは無視 */
export function sanitizeAlloc(raw: unknown): RpgAlloc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out = { ...EMPTY_ALLOC };
  for (const k of RPG_STAT_KEYS) {
    const v = r[k];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_POINTS_PER_STAT) return null;
    out[k] = v;
  }
  return out;
}

export const allocTotal = (a: RpgAlloc) => RPG_STAT_KEYS.reduce((s, k) => s + a[k], 0);

export function allocBonus(a: RpgAlloc, gain: RpgAlloc): RpgAlloc {
  const out = { ...EMPTY_ALLOC };
  for (const k of RPG_STAT_KEYS) out[k] = a[k] * gain[k];
  return out;
}

export type AllocChange = { ok: true; cost: number } | { ok: false; error: string };

/** 振り分けを変えてよいか。足すだけなら無料、どれかを減らすと「振り直し」で通貨がかかる */
export function planAllocChange(current: RpgAlloc, next: RpgAlloc, available: number, reallocCost: number): AllocChange {
  if (allocTotal(next) > available) return { ok: false, error: 'ポイントが足りません' };
  const lowered = RPG_STAT_KEYS.some((k) => next[k] < current[k]);
  return { ok: true, cost: lowered ? Math.max(0, reallocCost) : 0 };
}
