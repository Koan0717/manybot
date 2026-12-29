export const VC_SIZE_KEYS = ['small', 'medium', 'large'] as const;
export type VcSizeKey = (typeof VC_SIZE_KEYS)[number];
export type VcCategoryMode = 'same' | 'custom';
export const MAX_VC_PANEL_ITEMS = 25;

export interface VcSizeRule {
  id: string;
  enabled: boolean;
  emoji: string;
  label: string;
  user_limit: number;
  category_mode: VcCategoryMode;
  category_id: string;
  base_name: string;
  allow_rename: boolean;
  allow_stream: boolean;
  allow_limit_change: boolean;
  include_owner_name: boolean;
  use_numbering: boolean;
  show_panel: boolean;
  is_invite_only: boolean;
  invite_visible_role_ids: string[];
  allowed_role_ids: string[];
}

export type VcPanelItem = VcSizeRule;

export interface VcSizePanelConfig {
  panel_title: string;
  panel_description: string;
  items: VcPanelItem[];
}

export const VC_SIZE_META: Record<VcSizeKey, { title: string; roomType: string; emoji: string }> = {
  small: { title: 'プライベート', roomType: '少人数VC', emoji: '🛋️' },
  medium: { title: 'ラウンジ', roomType: '中人数VC', emoji: '💬' },
  large: { title: 'オープン', roomType: '大人数VC', emoji: '🌐' },
};

const makeDefaultRule = (
  id: string,
  emoji: string,
  label: string,
  userLimit: number,
  baseName: string
): VcPanelItem => ({
  id,
  enabled: true,
  emoji,
  label,
  user_limit: userLimit,
  category_mode: 'same',
  category_id: '',
  base_name: baseName,
  allow_rename: true,
  allow_stream: true,
  allow_limit_change: true,
  include_owner_name: true,
  use_numbering: false,
  show_panel: true,
  is_invite_only: false,
  invite_visible_role_ids: [],
  allowed_role_ids: [],
});

const DEFAULT_LEGACY_MAP: Record<VcSizeKey, VcPanelItem> = {
  small: makeDefaultRule('small', '🛋️', 'プライベート', 4, '🔊━プライベート({user})'),
  medium: makeDefaultRule('medium', '💬', 'ラウンジ', 8, '🔊━ラウンジ({user})'),
  large: makeDefaultRule('large', '🌐', 'オープン', 0, '🔊━オープン({user})'),
};

export const DEFAULT_VC_SIZE_PANEL_CONFIG: VcSizePanelConfig = {
  panel_title: '🔊 VC作成パネル',
  panel_description: '下のボタンから用途や人数に合ったVCを作成できます。全員退出すると自動で削除されます。',
  items: [
    DEFAULT_LEGACY_MAP.small,
    DEFAULT_LEGACY_MAP.medium,
    DEFAULT_LEGACY_MAP.large,
  ],
};

const SNOWFLAKE_RE = /^\d{15,20}$/;
const ITEM_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

function sanitizeSnowflake(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  return SNOWFLAKE_RE.test(s) ? s : '';
}

function sanitizeSnowflakeList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  raw.forEach((item) => {
    const id = sanitizeSnowflake(item);
    if (id) seen.add(id);
  });
  return Array.from(seen);
}

function clampUserLimit(raw: unknown, fallback: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(99, Math.max(0, n));
}

function sanitizeText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed || fallback;
}

function sanitizeEmoji(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, 32);
}

function allocateItemId(rawId: unknown, usedIds: Set<string>): string {
  if (typeof rawId === 'string') {
    const trimmed = rawId.trim();
    if (ITEM_ID_RE.test(trimmed) && !usedIds.has(trimmed)) {
      usedIds.add(trimmed);
      return trimmed;
    }
  }
  let n = 1;
  while (usedIds.has(`item_${n}`)) {
    n += 1;
  }
  const id = `item_${n}`;
  usedIds.add(id);
  return id;
}

export function createNewVcPanelItem(existingIds: Iterable<string>): VcPanelItem {
  const used = new Set(existingIds);
  const id = allocateItemId(undefined, used);
  return makeDefaultRule(id, '🔊', '新しいVC', 0, '🔊━{user}の部屋');
}

function normalizeRule(raw: unknown, fallback: VcPanelItem, forcedId: string): VcPanelItem {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const categoryMode: VcCategoryMode = r.category_mode === 'custom' ? 'custom' : 'same';
  const baseName = typeof r.base_name === 'string' ? r.base_name.slice(0, 80) : fallback.base_name;
  return {
    id: forcedId,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : fallback.enabled,
    emoji: sanitizeEmoji(r.emoji, fallback.emoji),
    label: sanitizeText(r.label, 30, fallback.label),
    user_limit: r.user_limit === undefined ? fallback.user_limit : clampUserLimit(r.user_limit, fallback.user_limit),
    category_mode: categoryMode,
    category_id: sanitizeSnowflake(r.category_id),
    base_name: baseName,
    allow_rename: typeof r.allow_rename === 'boolean' ? r.allow_rename : fallback.allow_rename,
    allow_stream: typeof r.allow_stream === 'boolean' ? r.allow_stream : fallback.allow_stream,
    allow_limit_change: typeof r.allow_limit_change === 'boolean' ? r.allow_limit_change : fallback.allow_limit_change,
    include_owner_name: typeof r.include_owner_name === 'boolean' ? r.include_owner_name : fallback.include_owner_name,
    use_numbering: typeof r.use_numbering === 'boolean' ? r.use_numbering : fallback.use_numbering,
    show_panel: typeof r.show_panel === 'boolean' ? r.show_panel : fallback.show_panel,
    is_invite_only: typeof r.is_invite_only === 'boolean' ? r.is_invite_only : fallback.is_invite_only,
    invite_visible_role_ids: sanitizeSnowflakeList(r.invite_visible_role_ids),
    allowed_role_ids: sanitizeSnowflakeList(r.allowed_role_ids),
  };
}

function cloneDefaultItems(): VcPanelItem[] {
  return DEFAULT_VC_SIZE_PANEL_CONFIG.items.map((item) => ({
    ...item,
    invite_visible_role_ids: [...item.invite_visible_role_ids],
    allowed_role_ids: [...item.allowed_role_ids],
  }));
}

export function normalizeVcSizePanelConfig(raw: unknown): VcSizePanelConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const panelTitle = sanitizeText(obj.panel_title, 100, DEFAULT_VC_SIZE_PANEL_CONFIG.panel_title);
  const panelDescription = sanitizeText(obj.panel_description, 1000, DEFAULT_VC_SIZE_PANEL_CONFIG.panel_description);

  if (Array.isArray(obj.items)) {
    if (obj.items.length === 0) {
      return {
        panel_title: panelTitle,
        panel_description: panelDescription,
        items: cloneDefaultItems(),
      };
    }
    const usedIds = new Set<string>();
    const items = obj.items.slice(0, MAX_VC_PANEL_ITEMS).map((entry) => {
      const r = entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
      const id = allocateItemId(r.id, usedIds);
      const legacyFallback = (VC_SIZE_KEYS as readonly string[]).includes(id)
        ? DEFAULT_LEGACY_MAP[id as VcSizeKey]
        : makeDefaultRule(id, '🔊', '新しいVC', 0, '🔊━{user}の部屋');
      return normalizeRule(r, legacyFallback, id);
    });
    return {
      panel_title: panelTitle,
      panel_description: panelDescription,
      items,
    };
  }

  if (obj.sizes && typeof obj.sizes === 'object' && !Array.isArray(obj.sizes)) {
    const sizesRaw = obj.sizes as Record<string, unknown>;
    return {
      panel_title: panelTitle,
      panel_description: panelDescription,
      items: VC_SIZE_KEYS.map((key) => normalizeRule(sizesRaw[key], DEFAULT_LEGACY_MAP[key], key)),
    };
  }

  return {
    panel_title: panelTitle,
    panel_description: panelDescription,
    items: cloneDefaultItems(),
  };
}

export function validateVcSizePanelConfig(cfg: VcSizePanelConfig): string | null {
  if (cfg.items.length === 0 || !cfg.items.some((i) => i.enabled)) {
    return '少なくとも1つの項目を有効にしてください';
  }
  const missingCategory = cfg.items.some((i) => i.enabled && i.category_mode === 'custom' && !i.category_id);
  if (missingCategory) {
    return '「別カテゴリー」を選んだ項目には、作成先カテゴリーを指定してください';
  }
  return null;
}

export function cloneDefaultVcSizePanelConfig(): VcSizePanelConfig {
  return normalizeVcSizePanelConfig(DEFAULT_VC_SIZE_PANEL_CONFIG);
}
