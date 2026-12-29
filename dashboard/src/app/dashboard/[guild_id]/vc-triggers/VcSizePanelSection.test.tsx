import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VC_SIZE_PANEL_CONFIG } from '@/lib/vcSizePanel';

const fetchCalls: { url: string; method: string; body: any }[] = [];
const startPolling = vi.fn();

vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">未選択</option>
      {(channels || []).map((c: any) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  ),
}));

vi.mock('@/components/RoleSelect', () => ({
  default: ({ label, value, onChange, roles }: any) => (
    <select
      aria-label={label}
      multiple
      value={Array.isArray(value) ? value : []}
      onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))}
    >
      {(roles || []).map((r: any) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </select>
  ),
}));

import VcSizePanelSection from './VcSizePanelSection';

describe('VcSizePanelSection', () => {
  beforeEach(() => {
    fetchCalls.length = 0;
    startPolling.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const method = init.method || 'GET';
        const body = init.body ? JSON.parse(String(init.body)) : null;
        fetchCalls.push({ url, method, body });
        if (method === 'GET') {
          return { ok: true, json: async () => ({ config: DEFAULT_VC_SIZE_PANEL_CONFIG }) } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            config: body?.config ?? DEFAULT_VC_SIZE_PANEL_CONFIG,
            message: '設定を保存し、Discordへパネルを設置しました！',
            sync_request_id: 55,
          }),
        } as Response;
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('初期3項目（プライベート/ラウンジ/オープン）・項目追加・設置先保存・設置が動作する', async () => {
    await act(async () => {
      render(
        <VcSizePanelSection
          guildId="123456789012345678"
          textChannels={[{ id: '111111111111111111', name: 'vc-panel', type: 0 }]}
          categoryChannels={[{ id: '222222222222222222', name: '専用カテゴリ', type: 4 }]}
          roles={[{ id: '333333333333333333', name: '在籍', color: 0 }]}
          onSyncRequest={startPolling}
        />
      );
    });

    // 初期の3項目と6チェック項目が表示される
    expect(screen.getByRole('button', { name: /プライベート/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /ラウンジ/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /オープン/ })).toBeTruthy();
    expect(screen.getByText('ユーザーによる部屋名変更を許可')).toBeTruthy();
    expect(screen.getByText('画面共有を許可（OFFなら作られたVCで画面共有できない）')).toBeTruthy();
    expect(screen.getByText('ユーザーによる人数制限変更を許可')).toBeTruthy();
    expect(screen.getByText('自動でオーナー名を含める')).toBeTruthy();
    expect(screen.getByText('ナンバリングを使用する (#1, #2)')).toBeTruthy();
    expect(screen.getByText('招待専用にする（招待パネル設置）')).toBeTruthy();
    expect(screen.queryByLabelText('閲覧可能ロール')).toBeNull();
    expect(screen.getByLabelText('閲覧・接続許可ロール')).toBeTruthy();

    // 招待専用ONで閲覧可能ロールが出る
    fireEvent.click(screen.getByLabelText('招待専用にする（招待パネル設置）'));
    expect(screen.getByLabelText('閲覧可能ロール')).toBeTruthy();

    // 設置先チャンネルを選択
    fireEvent.change(screen.getByLabelText('設置先チャンネル'), { target: { value: '111111111111111111' } });

    // 「項目を追加」で4項目目を追加し、絵文字・名前・人数上限・別カテゴリーを設定
    fireEvent.click(screen.getByRole('button', { name: /項目を追加/ }));
    expect(screen.getByText('(4 / 25)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('絵文字'), { target: { value: '🎮' } });
    fireEvent.change(screen.getByLabelText('ボタン表示名'), { target: { value: 'ゲーム部屋' } });
    fireEvent.change(screen.getByLabelText('人数上限 (0 で無制限 / 0〜99)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '別カテゴリーを指定' }));
    fireEvent.change(screen.getByLabelText('作成先カテゴリー'), { target: { value: '222222222222222222' } });

    // 保存（panel_channel_id も一緒に保存される）
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '設定を保存' }));
    });
    const saveCall = fetchCalls.find((c) => c.method === 'POST' && c.body.action === 'save');
    expect(saveCall).toBeTruthy();
    expect(saveCall!.body.config.panel_channel_id).toBe('111111111111111111');
    expect(saveCall!.body.config.items).toHaveLength(4);
    expect(saveCall!.body.config.items[0].is_invite_only).toBe(true);
    expect(saveCall!.body.config.items[3]).toMatchObject({
      emoji: '🎮',
      label: 'ゲーム部屋',
      user_limit: 5,
      category_mode: 'custom',
      category_id: '222222222222222222',
    });
    expect(startPolling).toHaveBeenCalledWith(55);

    // パネルを設置（channel_type も送られ、APIの message を表示）
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'パネルを設置' }));
    });
    const deployCall = fetchCalls.find((c) => c.method === 'POST' && c.body.action === 'deploy_panel');
    expect(deployCall).toBeTruthy();
    expect(deployCall!.body.channel_id).toBe('111111111111111111');
    expect(deployCall!.body.channel_type).toBe(0);
    expect(deployCall!.body.config.panel_channel_id).toBe('111111111111111111');
    expect(screen.getByText('設定を保存し、Discordへパネルを設置しました！')).toBeTruthy();
  });

  it('保存済み panel_channel_id を初期表示で復元し、設置失敗時はエラーを表示する', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit = {}) => {
        if ((init.method || 'GET') === 'GET') {
          return {
            ok: true,
            json: async () => ({
              config: { ...DEFAULT_VC_SIZE_PANEL_CONFIG, panel_channel_id: '111111111111111111' },
            }),
          } as Response;
        }
        return {
          ok: false,
          json: async () => ({ error: 'Botに権限がありません。' }),
        } as Response;
      })
    );

    await act(async () => {
      render(
        <VcSizePanelSection
          guildId="123456789012345678"
          textChannels={[{ id: '111111111111111111', name: 'vc-panel', type: 0 }]}
          categoryChannels={[]}
          roles={[]}
        />
      );
    });

    const select = screen.getByLabelText('設置先チャンネル') as HTMLSelectElement;
    expect(select.value).toBe('111111111111111111');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'パネルを設置' }));
    });
    expect(screen.getByText('Botに権限がありません。')).toBeTruthy();
  });

  it('項目を削除でき、残り1件になると削除ボタンが無効になる', async () => {
    await act(async () => {
      render(
        <VcSizePanelSection
          guildId="123456789012345678"
          textChannels={[]}
          categoryChannels={[]}
          roles={[]}
        />
      );
    });

    const deleteBtn = screen.getByRole('button', { name: '削除' }) as HTMLButtonElement;
    expect(deleteBtn.disabled).toBe(false);

    // 3件 → 2件 → 1件
    fireEvent.click(deleteBtn);
    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    expect((screen.getByRole('button', { name: '削除' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('(1 / 25)')).toBeTruthy();
  });
});
