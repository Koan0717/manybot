import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VC_SIZE_PANEL_CONFIG,
  VC_SIZE_KEYS,
  normalizeVcSizePanelConfig,
  validateVcSizePanelConfig,
} from './vcSizePanel';

describe('vcSizePanel', () => {
  it('未設定・不正な入力には既定値を返す', () => {
    expect(normalizeVcSizePanelConfig(null)).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(normalizeVcSizePanelConfig(undefined)).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(normalizeVcSizePanelConfig('invalid')).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(VC_SIZE_KEYS).toEqual(['small', 'medium', 'large']);
    expect(DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.small.user_limit).toBe(4);
    expect(DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.medium.user_limit).toBe(8);
    expect(DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.large.user_limit).toBe(0);
  });

  it('人数上限を0〜99にクランプし、不正なSnowflake IDと重複を除去する', () => {
    const cfg = normalizeVcSizePanelConfig({
      panel_title: '  テストパネル  ',
      panel_description: 'x'.repeat(1200),
      sizes: {
        small: {
          enabled: false,
          label: '   ',
          user_limit: 150.7,
          category_mode: 'custom',
          category_id: 'not-a-snowflake',
          base_name: '🔊 {user}',
          allow_rename: false,
          allow_stream: false,
          allow_limit_change: false,
          include_owner_name: false,
          use_numbering: true,
          show_panel: false,
          is_invite_only: true,
          invite_visible_role_ids: ['123456789012345678', '123456789012345678', 'bad'],
          allowed_role_ids: ['223456789012345678', '123', 323456789012345678],
        },
        medium: {
          user_limit: -5,
          category_mode: 'unknown',
          category_id: '333456789012345678',
        },
      },
    });

    expect(cfg.panel_title).toBe('テストパネル');
    expect(cfg.panel_description.length).toBe(1000);
    expect(cfg.sizes.small).toEqual({
      enabled: false,
      label: DEFAULT_VC_SIZE_PANEL_CONFIG.sizes.small.label,
      user_limit: 99,
      category_mode: 'custom',
      category_id: '',
      base_name: '🔊 {user}',
      allow_rename: false,
      allow_stream: false,
      allow_limit_change: false,
      include_owner_name: false,
      use_numbering: true,
      show_panel: false,
      is_invite_only: true,
      invite_visible_role_ids: ['123456789012345678'],
      allowed_role_ids: ['223456789012345678'],
    });
    expect(cfg.sizes.medium.user_limit).toBe(0);
    expect(cfg.sizes.medium.category_mode).toBe('same');
    expect(cfg.sizes.medium.category_id).toBe('333456789012345678');
  });

  it('全サイズ無効と別カテゴリー未指定をバリデーションで拒否する', () => {
    const allOff = normalizeVcSizePanelConfig({
      sizes: {
        small: { enabled: false },
        medium: { enabled: false },
        large: { enabled: false },
      },
    });
    expect(validateVcSizePanelConfig(allOff)).toBe('少人数・中人数・大人数のうち、少なくとも1つは有効にしてください');

    const missingCategory = normalizeVcSizePanelConfig({
      sizes: {
        small: { enabled: true, category_mode: 'custom', category_id: '' },
      },
    });
    expect(validateVcSizePanelConfig(missingCategory)).toBe('「別カテゴリー」を選んだサイズには、作成先カテゴリーを指定してください');

    // 無効化されたサイズなら別カテゴリー未指定でも許容
    const disabledCustom = normalizeVcSizePanelConfig({
      sizes: {
        small: { enabled: false, category_mode: 'custom', category_id: '' },
        medium: { enabled: true, category_mode: 'same' },
        large: { enabled: true, category_mode: 'custom', category_id: '123456789012345678' },
      },
    });
    expect(validateVcSizePanelConfig(disabledCustom)).toBeNull();
  });
});
