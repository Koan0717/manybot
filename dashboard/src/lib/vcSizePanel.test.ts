import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VC_SIZE_PANEL_CONFIG,
  MAX_VC_PANEL_ITEMS,
  VC_SIZE_KEYS,
  buildVcPanelDiscordPayload,
  createNewVcPanelItem,
  normalizeVcSizePanelConfig,
  parseDiscordButtonEmoji,
  validateVcSizePanelConfig,
} from './vcSizePanel';

describe('vcSizePanel', () => {
  it('未設定・不正な入力には既定値（プライベート/ラウンジ/オープン）を返す', () => {
    expect(normalizeVcSizePanelConfig(null)).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(normalizeVcSizePanelConfig(undefined)).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(normalizeVcSizePanelConfig('invalid')).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(VC_SIZE_KEYS).toEqual(['small', 'medium', 'large']);
    expect(DEFAULT_VC_SIZE_PANEL_CONFIG.panel_title).toBe('🔊 VC作成パネル');
    expect(DEFAULT_VC_SIZE_PANEL_CONFIG.items.map((i) => [i.id, i.emoji, i.label, i.user_limit])).toEqual([
      ['small', '🛋️', 'プライベート', 4],
      ['medium', '💬', 'ラウンジ', 8],
      ['large', '🌐', 'オープン', 0],
    ]);
  });

  it('旧形式 sizes を items 配列へ自動変換し、変更済みの値を引き継ぐ', () => {
    const cfg = normalizeVcSizePanelConfig({
      panel_title: '旧パネル',
      sizes: {
        small: {
          enabled: false,
          label: '少人数カスタム',
          user_limit: 2,
          category_mode: 'custom',
          category_id: '333456789012345678',
          allow_stream: false,
        },
        medium: {
          user_limit: 6,
          category_mode: 'unknown',
        },
      },
    });

    expect(cfg.panel_title).toBe('旧パネル');
    expect(cfg.items).toHaveLength(3);
    expect(cfg.items[0].id).toBe('small');
    expect(cfg.items[0].enabled).toBe(false);
    expect(cfg.items[0].label).toBe('少人数カスタム');
    expect(cfg.items[0].emoji).toBe('🛋️');
    expect(cfg.items[0].user_limit).toBe(2);
    expect(cfg.items[0].category_mode).toBe('custom');
    expect(cfg.items[0].category_id).toBe('333456789012345678');
    expect(cfg.items[0].allow_stream).toBe(false);
    expect(cfg.items[1].user_limit).toBe(6);
    expect(cfg.items[1].category_mode).toBe('same');
    expect(cfg.items[2].label).toBe('オープン');
  });

  it('新形式 items で動的追加・25件上限・ID重複回避・クランプ・絵文字・Snowflake検証を行う', () => {
    const cfg = normalizeVcSizePanelConfig({
      panel_title: '  テストパネル  ',
      panel_description: 'x'.repeat(1200),
      items: [
        {
          id: 'small',
          enabled: false,
          emoji: '  🎮  ',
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
        {
          id: 'small',
          emoji: '',
          label: '作業部屋',
          user_limit: -5,
          category_mode: 'unknown',
          category_id: '333456789012345678',
        },
        {
          id: 'bad id!',
          label: '配信枠',
          user_limit: 12,
        },
        {
          id: 'game',
          emoji: '🕹️',
          label: 'ゲーム',
          user_limit: 5,
        },
      ],
    });

    expect(cfg.panel_title).toBe('テストパネル');
    expect(cfg.panel_description.length).toBe(1000);
    expect(cfg.items).toHaveLength(4);
    expect(cfg.items[0]).toEqual({
      id: 'small',
      enabled: false,
      emoji: '🎮',
      label: 'プライベート',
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
    expect(cfg.items[1].id).toBe('item_1');
    expect(cfg.items[1].emoji).toBe('');
    expect(cfg.items[1].user_limit).toBe(0);
    expect(cfg.items[1].category_mode).toBe('same');
    expect(cfg.items[1].category_id).toBe('333456789012345678');
    expect(cfg.items[2].id).toBe('item_2');
    expect(cfg.items[3].id).toBe('game');

    // 25件上限
    const tooMany = normalizeVcSizePanelConfig({
      items: Array.from({ length: 30 }, (_, idx) => ({ id: `p${idx}`, label: `部屋${idx}` })),
    });
    expect(tooMany.items).toHaveLength(MAX_VC_PANEL_ITEMS);

    // 空配列は既定3項目へフォールバック
    expect(normalizeVcSizePanelConfig({ items: [] }).items).toHaveLength(3);
  });

  it('createNewVcPanelItem は既存IDと重複しない項目を作る', () => {
    const item = createNewVcPanelItem(['small', 'item_1', 'item_2']);
    expect(item.id).toBe('item_3');
    expect(item.enabled).toBe(true);
    expect(item.emoji).toBe('🔊');
    expect(item.label).toBe('新しいVC');
  });

  it('全項目無効と別カテゴリー未指定をバリデーションで拒否する', () => {
    const allOff = normalizeVcSizePanelConfig({
      items: [
        { id: 'small', enabled: false },
        { id: 'medium', enabled: false },
      ],
    });
    expect(validateVcSizePanelConfig(allOff)).toBe('少なくとも1つの項目を有効にしてください');

    const missingCategory = normalizeVcSizePanelConfig({
      items: [{ id: 'small', enabled: true, category_mode: 'custom', category_id: '' }],
    });
    expect(validateVcSizePanelConfig(missingCategory)).toBe('「別カテゴリー」を選んだ項目には、作成先カテゴリーを指定してください');

    // 無効化された項目なら別カテゴリー未指定でも許容
    const disabledCustom = normalizeVcSizePanelConfig({
      items: [
        { id: 'small', enabled: false, category_mode: 'custom', category_id: '' },
        { id: 'medium', enabled: true, category_mode: 'same' },
        { id: 'large', enabled: true, category_mode: 'custom', category_id: '123456789012345678' },
      ],
    });
    expect(validateVcSizePanelConfig(disabledCustom)).toBeNull();
  });

  it('panel_channel_id を正規化して保持し、不正値は空文字にする', () => {
    expect(
      normalizeVcSizePanelConfig({ panel_channel_id: '123456789012345678' }).panel_channel_id
    ).toBe('123456789012345678');
    expect(
      normalizeVcSizePanelConfig({ panel_channel_id: 'bad-id' }).panel_channel_id
    ).toBe('');
  });

  it('parseDiscordButtonEmoji は有効な絵文字のみ許可し、非絵文字文字列を除外する', () => {
    expect(parseDiscordButtonEmoji('🛋️')).toEqual({ name: '🛋️' });
    expect(parseDiscordButtonEmoji('<:custom:123456789>')).toEqual({
      id: '123456789',
      name: 'custom',
      animated: false,
    });
    expect(parseDiscordButtonEmoji('<a:anim:987654321>')).toEqual({
      id: '987654321',
      name: 'anim',
      animated: true,
    });
    expect(parseDiscordButtonEmoji('abc')).toBeUndefined();
    expect(parseDiscordButtonEmoji('部屋')).toBeUndefined();
    expect(parseDiscordButtonEmoji('')).toBeUndefined();
  });

  it('buildVcPanelDiscordPayload は6項目を5+1の2行に分け、不正絵文字を除外しカテゴリー名を解決する', () => {
    const cfg = normalizeVcSizePanelConfig({
      panel_title: 'テストVC',
      panel_description: '説明文',
      panel_channel_id: '111111111111111111',
      items: [
        { id: 'small', enabled: true, emoji: '🛋️', label: 'プライベート', user_limit: 4, category_mode: 'custom', category_id: '222222222222222222' },
        { id: 'medium', enabled: true, emoji: '部屋', label: 'ラウンジ', user_limit: 8 },
        { id: 'large', enabled: true, emoji: 'abc', label: 'オープン', user_limit: 0 },
        { id: 'item_1', enabled: true, emoji: '🎮', label: 'ゲーム1', user_limit: 5 },
        { id: 'item_2', enabled: true, emoji: '🎤', label: '歌枠', user_limit: 10 },
        { id: 'item_3', enabled: true, emoji: '🌙', label: '深夜', user_limit: 0 },
        { id: 'hidden', enabled: false, emoji: '❌', label: '非表示', user_limit: 2 },
      ],
    });

    const payload = buildVcPanelDiscordPayload(cfg, { '222222222222222222': '専用カテゴリ' });
    expect(payload.embeds[0].fields).toHaveLength(6);
    expect(payload.embeds[0].fields[0].value).toContain('専用カテゴリ');
    expect(payload.components).toHaveLength(2);
    expect(payload.components[0].components).toHaveLength(5);
    expect(payload.components[1].components).toHaveLength(1);
    expect(payload.components[0].components[0].custom_id).toBe('vc_panel_item:small');
    expect(payload.components[0].components[0].emoji).toEqual({ name: '🛋️' });
    expect(payload.components[0].components[1].emoji).toBeUndefined();
    expect(payload.components[0].components[2].emoji).toBeUndefined();
    expect(payload.components[1].components[0].custom_id).toBe('vc_panel_item:item_3');

    const stripped = buildVcPanelDiscordPayload(cfg, {}, { stripEmoji: true });
    expect(stripped.components[0].components[0].emoji).toBeUndefined();
  });
});
