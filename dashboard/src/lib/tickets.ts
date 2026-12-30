import type { Pool } from 'pg';

export type SurveyQuestionType = 'single' | 'multi' | 'text';

export interface SurveyTicketQuestion {
  id: string;
  type: SurveyQuestionType;
  title: string;
  description: string;
  required: boolean;
  options?: string[];
}

export interface SurveyTicketQuestionSnapshot {
  id: string;
  title: string;
  type: SurveyQuestionType;
}

export interface SurveyTicketResponse {
  id: number;
  panel_id: number;
  user_id: string;
  user_name: string;
  user_display_name: string;
  answers: Record<string, string | string[]>;
  questions_snapshot: SurveyTicketQuestionSnapshot[];
  output_channel_id: string | null;
  output_message_id: string | null;
  submitted_at: string | null;
}

export const MAX_SURVEY_QUESTIONS = 25;
export const MAX_SURVEY_OPTIONS = 25;

export const SURVEY_QUESTION_TYPE_LABELS: Record<SurveyQuestionType, string> = {
  single: '単一選択',
  multi: '複数選択',
  text: '自由記述',
};

const QUESTION_TYPES: readonly SurveyQuestionType[] = ['single', 'multi', 'text'];

export const newSurveyQuestionId = (): string =>
  `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newSurveyQuestion = (type: SurveyQuestionType): SurveyTicketQuestion => ({
  id: newSurveyQuestionId(),
  type,
  title: '',
  description: '',
  required: true,
  options: type === 'text' ? undefined : ['', ''],
});

function makeUniqueQuestionId(rawId: unknown, index: number, usedIds: Set<string>): string {
  const candidate = String(rawId || '');
  let base = /^[A-Za-z0-9_-]{1,40}$/.test(candidate)
    ? candidate
    : `q${Date.now().toString(36)}${index}`;

  let unique = base;
  let suffix = 1;
  while (usedIds.has(unique)) {
    const tag = `_${suffix++}`;
    unique = `${base.slice(0, 40 - tag.length)}${tag}`;
  }
  usedIds.add(unique);
  return unique;
}

export function cleanSurveyQuestions(raw: unknown): {
  questions: SurveyTicketQuestion[];
  error?: string;
} {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_SURVEY_QUESTIONS) : [];
  const questions: SurveyTicketQuestion[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < list.length; i++) {
    const q = list[i] as any;
    if (!q || typeof q !== 'object' || !QUESTION_TYPES.includes(q.type)) {
      continue;
    }

    const qNum = questions.length + 1;
    const title = String(q.title || '').trim().slice(0, 200);
    if (!title) {
      return { questions, error: `Q${qNum} の質問文を入力してください` };
    }

    const id = makeUniqueQuestionId(q.id, i, usedIds);
    const question: SurveyTicketQuestion = {
      id,
      type: q.type as SurveyQuestionType,
      title,
      description: String(q.description || '').trim().slice(0, 500),
      required: Boolean(q.required),
    };

    if (q.type !== 'text') {
      const options: string[] = Array.from(
        new Set<string>(
          (Array.isArray(q.options) ? q.options : [])
            .map((o: any) => String(o || '').trim().slice(0, 100))
            .filter(Boolean)
        )
      ).slice(0, MAX_SURVEY_OPTIONS);
      if (options.length < 2) {
        return { questions, error: `Q${qNum} の選択肢を2つ以上入力してください` };
      }
      question.options = options;
    }

    questions.push(question);
  }

  return { questions };
}

export function normalizeSurveyQuestions(raw: unknown): SurveyTicketQuestion[] {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const questions: SurveyTicketQuestion[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < parsed.length && questions.length < MAX_SURVEY_QUESTIONS; i++) {
    const q = parsed[i] as any;
    if (!q || typeof q !== 'object' || !QUESTION_TYPES.includes(q.type)) {
      continue;
    }
    const id = makeUniqueQuestionId(q.id, i, usedIds);
    const item: SurveyTicketQuestion = {
      id,
      type: q.type as SurveyQuestionType,
      title: String(q.title || '').trim().slice(0, 200),
      description: String(q.description || '').trim().slice(0, 500),
      required: q.required !== false,
    };
    if (q.type !== 'text') {
      item.options = Array.from(
        new Set<string>(
          (Array.isArray(q.options) ? q.options : [])
            .map((o: any) => String(o || '').trim().slice(0, 100))
            .filter(Boolean)
        )
      ).slice(0, MAX_SURVEY_OPTIONS);
    }
    questions.push(item);
  }
  return questions;
}

export function formatSurveyAnswer(val: string | string[] | undefined): string {
  if (Array.isArray(val)) {
    return val.join('、');
  }
  return val ?? '';
}


export type StampPriceMode = 'uniform' | 'per_staff';

export function normalizeStampPriceMode(raw: unknown): StampPriceMode {
  return raw === 'per_staff' ? 'per_staff' : 'uniform';
}

export function normalizeStampPrice(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export function normalizeStampStaffPrices(raw: unknown): Record<string, number> {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const id = String(k).trim();
    if (!/^\d+$/.test(id)) continue;
    if (v === '' || v === null || v === undefined) continue;
    const price = Number(v);
    if (!Number.isFinite(price) || price < 0) continue;
    out[id] = Math.floor(price);
  }
  return out;
}

export function resolveStampPrice(
  mode: StampPriceMode,
  defaultPrice: number,
  staffPrices: Record<string, number>,
  staffUserId: string
): number {
  if (mode === 'per_staff' && Object.prototype.hasOwnProperty.call(staffPrices, staffUserId)) {
    return normalizeStampPrice(staffPrices[staffUserId]);
  }
  return normalizeStampPrice(defaultPrice);
}

export function resolveEffectiveStampPrice(
  mode: StampPriceMode,
  defaultPrice: number,
  staffPrices: Record<string, number>,
  staffUserId: string,
  firstFreeEnabled: boolean,
  isFirstTime: boolean
): { effectivePrice: number; basePrice: number; firstFreeApplied: boolean } {
  const basePrice = resolveStampPrice(mode, defaultPrice, staffPrices, staffUserId);
  const firstFreeApplied = Boolean(firstFreeEnabled && isFirstTime && basePrice > 0);
  return {
    effectivePrice: firstFreeApplied ? 0 : basePrice,
    basePrice,
    firstFreeApplied,
  };
}

export const MAX_STAMP_PRICE_ITEMS = 25;

export const STAMP_PRICE_ITEM_PRESETS = [
  { name: 'スタンプ', price: 500 },
  { name: 'ポスター', price: 1000 },
  { name: 'ヘッダー', price: 800 },
  { name: 'アイコン', price: 500 },
] as const;

export interface StampPriceItem {
  id: string;
  name: string;
  price: number;
  first_free_eligible: boolean;
}

export type StampStaffItemPrices = Record<string, Record<string, number>>;

export const newStampPriceItemId = (): string =>
  `item_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newStampPriceItem = (
  name = '',
  price = 0,
  firstFreeEligible = true
): StampPriceItem => ({
  id: newStampPriceItemId(),
  name,
  price: normalizeStampPrice(price),
  first_free_eligible: Boolean(firstFreeEligible),
});

function makeUniqueStampItemId(rawId: unknown, index: number, usedIds: Set<string>): string {
  const candidate = String(rawId || '');
  const base = /^[A-Za-z0-9_-]{1,40}$/.test(candidate) ? candidate : `item_${index + 1}`;
  let unique = base;
  let suffix = 1;
  while (usedIds.has(unique)) {
    const tag = `_${suffix++}`;
    unique = `${base.slice(0, 40 - tag.length)}${tag}`;
  }
  usedIds.add(unique);
  return unique;
}

export function normalizeStampPriceItems(raw: unknown): StampPriceItem[] {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const items: StampPriceItem[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < parsed.length && items.length < MAX_STAMP_PRICE_ITEMS; i++) {
    const entry = parsed[i] as any;
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name || '').trim().slice(0, 80);
    if (!name) continue;
    const id = makeUniqueStampItemId(entry.id, i, usedIds);
    items.push({
      id,
      name,
      price: normalizeStampPrice(entry.price),
      first_free_eligible: entry.first_free_eligible !== false,
    });
  }
  return items;
}

export function cleanStampPriceItems(raw: unknown): {
  items: StampPriceItem[];
  error?: string;
} {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { items: [] };
    }
  }
  if (!Array.isArray(parsed)) return { items: [] };

  const list = parsed.slice(0, MAX_STAMP_PRICE_ITEMS);
  const items: StampPriceItem[] = [];
  const usedIds = new Set<string>();
  const usedNames = new Set<string>();

  for (let i = 0; i < list.length; i++) {
    const entry = list[i] as any;
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name || '').trim().slice(0, 80);
    if (!name) {
      return { items, error: `項目${i + 1} の名前を入力してください` };
    }
    if (usedNames.has(name)) {
      return { items, error: `項目名「${name}」が重複しています` };
    }
    usedNames.add(name);
    const id = makeUniqueStampItemId(entry.id, i, usedIds);
    items.push({
      id,
      name,
      price: normalizeStampPrice(entry.price),
      first_free_eligible: entry.first_free_eligible !== false,
    });
  }
  return { items };
}

export function normalizeStampStaffItemPrices(
  raw: unknown,
  allowedItemIds?: Set<string>
): StampStaffItemPrices {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }

  const out: StampStaffItemPrices = {};
  for (const [rawStaffId, itemMap] of Object.entries(parsed as Record<string, unknown>)) {
    const staffId = String(rawStaffId).trim();
    if (!/^\d+$/.test(staffId)) continue;
    if (!itemMap || typeof itemMap !== 'object' || Array.isArray(itemMap)) continue;
    const normalizedItems: Record<string, number> = {};
    for (const [rawItemId, v] of Object.entries(itemMap as Record<string, unknown>)) {
      const itemId = String(rawItemId).trim();
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(itemId)) continue;
      if (allowedItemIds && !allowedItemIds.has(itemId)) continue;
      if (v === '' || v === null || v === undefined) continue;
      const price = Number(v);
      if (!Number.isFinite(price) || price < 0) continue;
      normalizedItems[itemId] = Math.floor(price);
    }
    if (Object.keys(normalizedItems).length > 0) {
      out[staffId] = normalizedItems;
    }
  }
  return out;
}

export function resolveStampItemPrice(
  mode: StampPriceMode,
  defaultPrice: number,
  staffPrices: Record<string, number>,
  items: StampPriceItem[],
  staffItemPrices: StampStaffItemPrices,
  staffUserId: string,
  itemId?: string | null
): number {
  const matched = itemId ? items.find((it) => it.id === itemId) : undefined;
  if (matched) {
    if (
      mode === 'per_staff' &&
      Object.prototype.hasOwnProperty.call(staffItemPrices, staffUserId) &&
      Object.prototype.hasOwnProperty.call(staffItemPrices[staffUserId], matched.id)
    ) {
      return normalizeStampPrice(staffItemPrices[staffUserId][matched.id]);
    }
    return normalizeStampPrice(matched.price);
  }
  return resolveStampPrice(mode, defaultPrice, staffPrices, staffUserId);
}

export function resolveEffectiveStampItemPrice(
  mode: StampPriceMode,
  defaultPrice: number,
  staffPrices: Record<string, number>,
  items: StampPriceItem[],
  staffItemPrices: StampStaffItemPrices,
  staffUserId: string,
  firstFreeEnabled: boolean,
  isFirstTime: boolean,
  itemId?: string | null
): { effectivePrice: number; basePrice: number; firstFreeApplied: boolean } {
  const matched = itemId ? items.find((it) => it.id === itemId) : undefined;
  if (matched) {
    const basePrice = resolveStampItemPrice(
      mode,
      defaultPrice,
      staffPrices,
      items,
      staffItemPrices,
      staffUserId,
      matched.id
    );
    const firstFreeApplied = Boolean(
      firstFreeEnabled && isFirstTime && matched.first_free_eligible !== false && basePrice > 0
    );
    return {
      effectivePrice: firstFreeApplied ? 0 : basePrice,
      basePrice,
      firstFreeApplied,
    };
  }
  return resolveEffectiveStampPrice(
    mode,
    defaultPrice,
    staffPrices,
    staffUserId,
    firstFreeEnabled,
    isFirstTime
  );
}

const ensuredPools = new WeakSet<Pool>();

/**
 * チケット関連テーブル/カラムを保証する。
 * 1チャンネルに複数のパネルを置けるよう、パネルID(id)を付与し、
 * channel_id の一意制約(旧PK・旧ユニークインデックス)を外す。
 * アンケートチケット用のカラムと回答ログテーブルもあわせて保証する。
 */
export async function ensureTicketSchema(pool: Pool) {
  if (ensuredPools.has(pool)) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS custom_ticket_panels (
      channel_id BIGINT,
      guild_id BIGINT,
      panel_title TEXT NOT NULL,
      panel_description TEXT NOT NULL,
      button_label TEXT NOT NULL,
      button_emoji TEXT,
      mention_role_ids BIGINT[] NOT NULL,
      target_role_ids BIGINT[] NOT NULL,
      ticket_prefix TEXT NOT NULL,
      panel_type TEXT DEFAULT 'custom_ticket'
    )`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS guild_id BIGINT`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS id SERIAL`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS staff_role_ids BIGINT[] DEFAULT '{}'::BIGINT[]`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS forum_post_title TEXT`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS forum_post_content TEXT`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS output_channel_id BIGINT`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS survey_questions JSONB DEFAULT '[]'::jsonb`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS single_response_only BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_payment_enabled BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_first_free_enabled BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_price_mode TEXT DEFAULT 'uniform'`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_default_price INTEGER DEFAULT 0`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_staff_prices JSONB DEFAULT '{}'::jsonb`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_price_items JSONB DEFAULT '[]'::jsonb`,
    `ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_staff_item_prices JSONB DEFAULT '{}'::jsonb`,
    `ALTER TABLE custom_ticket_panels DROP CONSTRAINT IF EXISTS custom_ticket_panels_pkey`,
    `DROP INDEX IF EXISTS idx_custom_ticket_panels_channel_id`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_ticket_panels_id ON custom_ticket_panels (id)`,
    `CREATE TABLE IF NOT EXISTS panel_requests (
      id SERIAL PRIMARY KEY,
      guild_id BIGINT,
      channel_id BIGINT,
      panel_type TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `ALTER TABLE panel_requests ADD COLUMN IF NOT EXISTS panel_id BIGINT`,
    `CREATE TABLE IF NOT EXISTS survey_ticket_responses (
      id SERIAL PRIMARY KEY,
      panel_id INT NOT NULL,
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      user_display_name TEXT NOT NULL DEFAULT '',
      answers JSONB NOT NULL DEFAULT '{}'::jsonb,
      questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
      output_channel_id BIGINT,
      output_message_id BIGINT,
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_survey_ticket_responses_panel_id ON survey_ticket_responses (panel_id, submitted_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_survey_ticket_responses_panel_user ON survey_ticket_responses (panel_id, user_id)`,
    `CREATE TABLE IF NOT EXISTS stamp_ticket_usages (
      id SERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      panel_id BIGINT,
      staff_user_id BIGINT,
      price_paid INTEGER NOT NULL DEFAULT 0,
      used_first_free BOOLEAN NOT NULL DEFAULT FALSE,
      channel_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_id TEXT`,
    `ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_name TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_stamp_ticket_usages_guild_user ON stamp_ticket_usages (guild_id, user_id)`,
  ];

  let ok = true;
  for (const sql of statements) {
    try {
      await pool.query(sql);
    } catch (e: any) {
      ok = false;
      console.warn('[Tickets] schema ensure warning:', e.message);
    }
  }
  if (ok) ensuredPools.add(pool);
}
