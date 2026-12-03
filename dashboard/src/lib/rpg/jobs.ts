/**
 * 職業。サーバーのロールから決まり（RPG 設定でロール→職業を対応させる）、控えめな得意がある。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import type { RpgRecipe } from './crafting';
import type { RpgItemType } from './items';
import { EMPTY_ALLOC, type RpgAlloc } from './stats';

export const RPG_JOBS = ['swordsman', 'smith', 'mage', 'priest', 'merchant', 'bard', 'student'] as const;
export type RpgJob = (typeof RPG_JOBS)[number];
export const isRpgJob = (v: unknown): v is RpgJob => (RPG_JOBS as readonly unknown[]).includes(v);

export const RPG_JOB_LABELS: Record<RpgJob, string> = {
  swordsman: '剣士',
  smith: '鍛冶師',
  mage: '魔導士',
  priest: '僧侶',
  merchant: '商人',
  bard: '吟遊詩人',
  student: '学生',
};

export const RPG_JOB_DESCS: Record<RpgJob, string> = {
  swordsman: '攻撃力 +3',
  smith: '武器・防具のレシピの素材が2割少なくて済む',
  mage: '魔導書のレシピの素材が2割少なくて済む',
  priest: '回復魔法が15%強い',
  merchant: '市場の手数料が半分',
  bard: '戦闘で素材を受け取れる回数が1日 +10',
  student: '特になし（どの職業のロールも持っていないとき）',
};

/** ロール名の言葉から職業を当てる（上から順に調べる） */
const KEYWORDS: [RpgJob, string[]][] = [
  ['smith', ['職人', 'パティシエ', '焼印', '鍛冶', '工房', 'クラフト']],
  ['priest', ['司祭', '神官', '僧', 'シスター', '巫女', '聖職']],
  ['merchant', ['店長', '店員', '商', 'ショップ', '販売']],
  ['bard', ['キャスト', '歌', '詩', '配信', '演奏', '音楽']],
  ['swordsman', ['剣', '騎士', '戦士', '護衛']],
  ['mage', ['魔', '術師', 'ウィザード']],
];

export function suggestJob(roleName: string): RpgJob | null {
  for (const [job, words] of KEYWORDS) if (words.some((w) => roleName.includes(w))) return job;
  return null;
}

/** RPG 設定の「ロール→職業」を検査する */
export function sanitizeJobRoles(raw: unknown): Record<string, RpgJob> {
  const out: Record<string, RpgJob> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 300)) if (/^\d{15,20}$/.test(k) && isRpgJob(v)) out[k] = v;
  return out;
}

/** 持っているロールから当たる職業（重複なし）。1つも無ければ学生 */
export function jobOptions(roles: string[], map: Record<string, RpgJob>): RpgJob[] {
  const out: RpgJob[] = [];
  for (const r of roles) {
    const j = map[r];
    if (j && !out.includes(j)) out.push(j);
  }
  return out.length ? out : ['student'];
}

/** 本人が選んだ職業（一覧にあれば）、無ければ最初の職業 */
export function resolveJob(options: RpgJob[], chosen: unknown): RpgJob {
  return isRpgJob(chosen) && options.includes(chosen) ? chosen : (options[0] ?? 'student');
}

export function jobBonus(job: RpgJob): RpgAlloc {
  return job === 'swordsman' ? { ...EMPTY_ALLOC, atk: 3 } : { ...EMPTY_ALLOC };
}

export const jobHealRate = (job: RpgJob) => (job === 'priest' ? 1.15 : 1);

/** 職業で減った、レシピの必要な素材 */
export function jobRecipeInputs(recipe: RpgRecipe, outType: RpgItemType | undefined, job: RpgJob): RpgRecipe['inputs'] {
  const good = (job === 'smith' && (outType === 'weapon' || outType === 'armor')) || (job === 'mage' && outType === 'tome');
  return recipe.inputs.map((i) => ({ item_id: i.item_id, qty: good ? Math.max(1, Math.ceil(i.qty * 0.8)) : i.qty }));
}

export const jobDropLimit = (limit: number, job: RpgJob) => (job === 'bard' && limit > 0 ? limit + 10 : limit);

export const jobFeePct = (pct: number, job: RpgJob) => (job === 'merchant' ? Math.floor(pct / 2) : pct);
