export const VC_SIZE_KEYS = ['small', 'medium', 'large'] as const;
export type VcSizeKey = (typeof VC_SIZE_KEYS)[number];
export type VcCategoryMode = 'same' | 'custom';

export interface VcSizeRule {
  enabled: boolean;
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

export interface VcSizePanelConfig {
  panel_title: string;
  panel_description: string;
  sizes: Record<VcSizeKey, VcSizeRule>;
}

export const VC_SIZE_META: Record<VcSizeKey, { title: string; roomType: string; emoji: string }> = {
  small: { title: '少人数', roomType: '少人数VC', emoji: '👤' },
  medium: { title: '中人数', roomType: '中人数VC', emoji: '👥' },
  large: { title: '大人数', roomType: '大人数VC', emoji: '🌐' },
};

const makeDefaultRule = (label: string, userLimit: number, baseName: string): VcSizeRule => ({
  enabled: true,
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

export const DEFAULT_VC_SIZE_PANEL_CONFIG: VcSizePanelConfig = {
  panel_title: '🔊 人数別VC作成',
  panel_description: '下のボタンから少人数・中人数・大人数のVCを作成できます。全員退出すると自動で削除されます。',
  sizes: {
    small: makeDefaultRule('少人数', 4, '🔊━少人数({user})'),
    medium: makeDefaultRule('中人数', 8, '🔊━中人数({user})'),
    large: makeDefaultRule('大人数', 0, '🔊━大人数({user})'),
  },
};

const SNOWFLAKE_RE = /^\d{15,20}$/;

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

function normalizeRule(raw: unknown, fallback: VcSizeRule): VcSizeRule {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const categoryMode: VcCategoryMode = r.category_mode === 'custom' ? 'custom' : 'same';
  const baseName = typeof r.base_name === 'string' ? r.base_name.slice(0, 80) : fallback.base_name;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : fallback.enabled,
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

export function normalizeVcSizePanelConfig(raw: unknown): VcSizePanelConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const sizesRaw = obj.sizes && typeof obj.sizes === 'object' && !Array.isArray(obj.sizes) ? (obj.sizes as Record<string, unknown>) : {};
  return {
    panel_title: sanitizeText(obj.panel_title, 100, DEFAULT_VC_SIZE_PANEL_CONFIG.panel_title),
    panel_description: sanitizeText(obj.panel_description, 1000, DEFAULT_VC_SIZE_PANEL_CONFIG.panel_description),
    sizes: {
      small: normalizeRule(sizesRaw.small, DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.small),
      medium: normalizeRule(sizesRaw.medium, DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.medium),
      large: normalizeRule(sizesRaw.large, DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.large),
    },
  };
}

export function validateVcSizePanelConfig(cfg: VcSizePanelConfig): string | null {
  const anyEnabled = VC_SIZE_KEYS.some((k) => cfg.sizes[k].enabled);
  if (!anyEnabled) {
    return '少人数・中人数・大人数のうち、少なくとも1つは有効にしてください';
  }
  const missingCategory = VC_SIZE_KEYS.some((k) => cfg.sizes[k].enabled && cfg.sizes[k].category_mode === 'custom' && !cfg.sizes[k].category_id);
  if (missingCategory) {
    return '「別カテゴリー」を選んだサイズには、作成先カテゴリーを指定してください';
  }
  return null;
}

export function cloneDefaultVcSizePanelConfig(): VcSizePanelConfig {
  return normalizeVcSizePanelConfig(DEFAULT_VC_SIZE_PANEL_CONFIG);
}
