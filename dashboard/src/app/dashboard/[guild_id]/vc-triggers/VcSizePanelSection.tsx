'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Plus, Save, Send, Trash2 } from 'lucide-react';
import ChannelSelect from '@/components/ChannelSelect';
import RoleSelect from '@/components/RoleSelect';
import {
  MAX_VC_PANEL_ITEMS,
  cloneDefaultVcSizePanelConfig,
  createNewVcPanelItem,
  normalizeVcSizePanelConfig,
  type VcPanelItem,
  type VcSizePanelConfig,
} from '@/lib/vcSizePanel';

interface ChannelOption {
  id: string;
  name: string;
  type: number;
}

interface RoleOption {
  id: string;
  name: string;
  color: number;
}

interface Props {
  guildId: string;
  textChannels: ChannelOption[];
  categoryChannels: ChannelOption[];
  roles: RoleOption[];
  onSyncRequest?: (syncRequestId: number | null) => void;
}

export default function VcSizePanelSection({ guildId, textChannels, categoryChannels, roles, onSyncRequest }: Props) {
  const [config, setConfig] = useState<VcSizePanelConfig>(() => cloneDefaultVcSizePanelConfig());
  const [activeItemId, setActiveItemId] = useState<string>(() => cloneDefaultVcSizePanelConfig().items[0]?.id ?? 'small');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/guilds/${guildId}/vc-size-panel`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.config) {
          const normalized = normalizeVcSizePanelConfig(data.config);
          setConfig(normalized);
          setActiveItemId((prev) => (normalized.items.some((i) => i.id === prev) ? prev : normalized.items[0]?.id ?? ''));
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError('VC作成パネル設定の取得に失敗しました');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [guildId]);

  const activeIndex = Math.max(0, config.items.findIndex((i) => i.id === activeItemId));
  const rule = config.items[activeIndex] ?? config.items[0];

  const updateItem = <K extends keyof VcPanelItem>(itemId: string, field: K, value: VcPanelItem[K]) => {
    setConfig((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === itemId ? { ...item, [field]: value } : item)),
    }));
  };

  const handleAddItem = () => {
    setConfig((prev) => {
      if (prev.items.length >= MAX_VC_PANEL_ITEMS) return prev;
      const newItem = createNewVcPanelItem(prev.items.map((i) => i.id));
      setActiveItemId(newItem.id);
      return {
        ...prev,
        items: [...prev.items, newItem],
      };
    });
  };

  const handleDeleteItem = (itemId: string) => {
    setConfig((prev) => {
      if (prev.items.length <= 1) return prev;
      const idx = prev.items.findIndex((i) => i.id === itemId);
      const nextItems = prev.items.filter((i) => i.id !== itemId);
      if (activeItemId === itemId) {
        const nextActive = nextItems[Math.min(idx, nextItems.length - 1)] ?? nextItems[0];
        setActiveItemId(nextActive.id);
      }
      return {
        ...prev,
        items: nextItems,
      };
    });
  };

  const handleMoveItem = (itemId: string, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.items.findIndex((i) => i.id === itemId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.items.length) return prev;
      const nextItems = [...prev.items];
      const [moved] = nextItems.splice(idx, 1);
      nextItems.splice(target, 0, moved);
      return {
        ...prev,
        items: nextItems,
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/guilds/${guildId}/vc-size-panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', config }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '設定の保存に失敗しました');
      }
      if (data.config) {
        const normalized = normalizeVcSizePanelConfig(data.config);
        setConfig(normalized);
        setActiveItemId((prev) => (normalized.items.some((i) => i.id === prev) ? prev : normalized.items[0]?.id ?? ''));
      }
      setSuccessMessage('VC作成パネルの設定を保存しました。Botに変更が反映されます。');
      onSyncRequest?.(data.sync_request_id ?? null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeploy = async () => {
    const channelId = config.panel_channel_id;
    if (!channelId) {
      setError('設置先チャンネルを選択してください');
      return;
    }
    const selectedCh = textChannels.find((c) => c.id === channelId);
    setDeploying(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/guilds/${guildId}/vc-size-panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'deploy_panel',
          channel_id: channelId,
          channel_type: selectedCh?.type,
          config,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'パネルの設置リクエストに失敗しました');
      }
      if (data.config) {
        const normalized = normalizeVcSizePanelConfig(data.config);
        setConfig(normalized);
        setActiveItemId((prev) => (normalized.items.some((i) => i.id === prev) ? prev : normalized.items[0]?.id ?? ''));
      }
      setSuccessMessage(data.message || '設定を保存し、Discordへパネルを設置しました！');
      onSyncRequest?.(data.sync_request_id ?? null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeploying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[240px]">
        <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-400 p-4 rounded-lg flex items-center gap-2 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="bg-green-500/20 border border-green-500 text-green-400 p-4 rounded-lg text-sm">
          {successMessage}
        </div>
      )}

      {/* パネル基本設定 & 設置 */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">パネル基本設定・設置</h2>
            <p className="text-xs text-gray-400 mt-1 font-tech">
              Discordの指定チャンネルに、用途や人数に応じたVCをボタンで作成できるパネルを設置します（最大{MAX_VC_PANEL_ITEMS}項目）。
            </p>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || deploying}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-800/50 text-white px-4 py-2 rounded-lg font-medium transition-colors text-sm"
          >
            <Save className="w-4 h-4" />
            {saving ? '保存中...' : '設定を保存'}
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">パネルのタイトル</label>
            <input
              type="text"
              maxLength={100}
              value={config.panel_title}
              onChange={(e) => setConfig((prev) => ({ ...prev, panel_title: e.target.value }))}
              className="w-full bg-zinc-800/70 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">パネルの説明文</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={config.panel_description}
              onChange={(e) => setConfig((prev) => ({ ...prev, panel_description: e.target.value }))}
              className="w-full bg-zinc-800/70 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
            />
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-end gap-3 pt-2 border-t border-zinc-800">
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">設置先チャンネル</label>
            <ChannelSelect
              label="設置先チャンネル"
              placeholder="設置先チャンネルを選択..."
              channels={textChannels}
              value={config.panel_channel_id}
              onChange={(id: any) => setConfig((prev) => ({ ...prev, panel_channel_id: id || '' }))}
              multiple={false}
            />
          </div>
          <button
            type="button"
            onClick={handleDeploy}
            disabled={deploying || saving || !config.panel_channel_id}
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-700 disabled:text-zinc-400 text-white px-5 py-2.5 rounded-lg font-bold transition-colors text-sm whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            {deploying ? '設置中...' : 'パネルを設置'}
          </button>
        </div>
      </div>

      {/* 項目一覧 & 詳細設定 */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {config.items.map((item) => {
            const selected = rule?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveItemId(item.id)}
                className={`text-left rounded-lg border p-3.5 transition-colors ${
                  selected
                    ? 'bg-indigo-600/20 border-indigo-500 text-white'
                    : 'bg-zinc-800/40 border-zinc-700 text-gray-300 hover:bg-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm truncate">
                    {item.emoji ? `${item.emoji} ` : ''}{item.label}
                  </span>
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded shrink-0 ${
                      item.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-400'
                    }`}
                  >
                    {item.enabled ? '有効' : '無効'}
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-1.5 font-tech">
                  上限: {item.user_limit > 0 ? `〜${item.user_limit}人` : '無制限'} ／ {item.category_mode === 'custom' ? '別カテゴリー' : 'パネルと同じ'}
                </div>
              </button>
            );
          })}

          {config.items.length < MAX_VC_PANEL_ITEMS && (
            <button
              type="button"
              onClick={handleAddItem}
              className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-600 bg-zinc-800/30 hover:bg-zinc-800 hover:border-indigo-400 text-gray-300 hover:text-white p-3.5 transition-colors text-sm font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>項目を追加</span>
              <span className="text-xs font-normal text-gray-400">({config.items.length} / {MAX_VC_PANEL_ITEMS})</span>
            </button>
          )}
        </div>

        {rule && (
          <div className="bg-zinc-800/50 border border-zinc-700 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h3 className="font-bold text-white">
                {rule.emoji ? `${rule.emoji} ` : ''}{rule.label} の設定
              </h3>
              <div className="flex items-center flex-wrap gap-3">
                <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer font-tech">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => updateItem(rule.id, 'enabled', e.target.checked)}
                    className="w-4 h-4 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                  />
                  この項目をパネルに表示する
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="前に移動"
                    disabled={activeIndex <= 0}
                    onClick={() => handleMoveItem(rule.id, -1)}
                    className="p-1.5 rounded border border-zinc-700 bg-zinc-900 text-gray-300 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="後ろに移動"
                    disabled={activeIndex >= config.items.length - 1}
                    onClick={() => handleMoveItem(rule.id, 1)}
                    className="p-1.5 rounded border border-zinc-700 bg-zinc-900 text-gray-300 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={config.items.length <= 1}
                  onClick={() => handleDeleteItem(rule.id)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  削除
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="vc-panel-item-emoji" className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">絵文字</label>
                <input
                  id="vc-panel-item-emoji"
                  type="text"
                  maxLength={32}
                  value={rule.emoji}
                  onChange={(e) => updateItem(rule.id, 'emoji', e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
                  placeholder="🛋️, 🎮 など"
                />
              </div>
              <div>
                <label htmlFor="vc-panel-item-label" className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">ボタン表示名</label>
                <input
                  id="vc-panel-item-label"
                  type="text"
                  maxLength={30}
                  value={rule.label}
                  onChange={(e) => updateItem(rule.id, 'label', e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
                />
              </div>
              <div>
                <label htmlFor="vc-panel-item-limit" className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">人数上限 (0 で無制限 / 0〜99)</label>
                <input
                  id="vc-panel-item-limit"
                  type="number"
                  min={0}
                  max={99}
                  value={rule.user_limit}
                  onChange={(e) => {
                    const val = Math.min(99, Math.max(0, Math.floor(Number(e.target.value) || 0)));
                    updateItem(rule.id, 'user_limit', val);
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
                />
              </div>
            </div>

            {/* 作成先カテゴリー */}
            <div className="p-4 border border-zinc-700/60 bg-zinc-900/50 rounded-lg space-y-3">
              <span className="block text-sm font-medium text-gray-300 font-tech">作成先カテゴリー</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateItem(rule.id, 'category_mode', 'same')}
                  className={`px-3 py-2 rounded-lg border text-sm font-tech transition-colors ${
                    rule.category_mode === 'same'
                      ? 'bg-indigo-600/25 border-indigo-500 text-white font-bold'
                      : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:bg-zinc-800'
                  }`}
                >
                  パネルと同じカテゴリー
                </button>
                <button
                  type="button"
                  onClick={() => updateItem(rule.id, 'category_mode', 'custom')}
                  className={`px-3 py-2 rounded-lg border text-sm font-tech transition-colors ${
                    rule.category_mode === 'custom'
                      ? 'bg-indigo-600/25 border-indigo-500 text-white font-bold'
                      : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:bg-zinc-800'
                  }`}
                >
                  別カテゴリーを指定
                </button>
              </div>
              {rule.category_mode === 'custom' && (
                <div className="pt-1">
                  <ChannelSelect
                    label="作成先カテゴリー"
                    placeholder="作成先のカテゴリーを選択..."
                    channels={categoryChannels}
                    value={rule.category_id}
                    onChange={(id: any) => updateItem(rule.id, 'category_id', id || '')}
                    multiple={false}
                  />
                </div>
              )}
            </div>

            {/* VC トリガー設定と同じ項目 */}
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2 font-tech">
                作成される部屋のベース名 (&#123;user&#125; でユーザー名に置換)
              </label>
              <input
                type="text"
                maxLength={80}
                value={rule.base_name}
                onChange={(e) => updateItem(rule.id, 'base_name', e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
                placeholder="🔊━{user}の部屋"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.allow_rename}
                  onChange={(e) => updateItem(rule.id, 'allow_rename', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">ユーザーによる部屋名変更を許可</span>
              </label>

              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.allow_stream !== false}
                  onChange={(e) => updateItem(rule.id, 'allow_stream', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">画面共有を許可（OFFなら作られたVCで画面共有できない）</span>
              </label>

              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.allow_limit_change}
                  onChange={(e) => updateItem(rule.id, 'allow_limit_change', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">ユーザーによる人数制限変更を許可</span>
              </label>

              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.include_owner_name}
                  onChange={(e) => updateItem(rule.id, 'include_owner_name', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">自動でオーナー名を含める</span>
              </label>

              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.use_numbering}
                  onChange={(e) => updateItem(rule.id, 'use_numbering', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">ナンバリングを使用する (#1, #2)</span>
              </label>

              <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
                <input
                  type="checkbox"
                  checked={rule.is_invite_only}
                  onChange={(e) => updateItem(rule.id, 'is_invite_only', e.target.checked)}
                  className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
                />
                <span className="text-gray-300 font-tech">招待専用にする（招待パネル設置）</span>
              </label>
            </div>

            {rule.is_invite_only && (
              <div className="mt-4 p-4 border border-indigo-500/30 bg-indigo-500/5 rounded-lg">
                <label className="block text-sm font-medium text-gray-300 mb-2 font-tech">
                  閲覧可能ロール (未設定時は招待者以外非表示になります)
                </label>
                <RoleSelect
                  label="閲覧可能ロール"
                  placeholder="ロールを選択..."
                  roles={roles}
                  value={rule.invite_visible_role_ids || []}
                  onChange={(ids: any) => updateItem(rule.id, 'invite_visible_role_ids', ids)}
                  multiple={true}
                />
              </div>
            )}

            <div className="mt-4 p-4 border border-zinc-700/50 bg-zinc-900/50 rounded-lg">
              <label className="block text-sm font-medium text-gray-300 mb-2 font-tech">
                閲覧・接続許可ロール (未設定時は全員がアクセス可能)
              </label>
              <p className="text-xs text-gray-500 mb-2 font-tech">
                ※特定のロールのみに部屋を利用させたい場合に設定します。「招待専用」設定とは独立して機能します。
              </p>
              <RoleSelect
                label="閲覧・接続許可ロール"
                placeholder="許可するロールを選択..."
                roles={roles}
                value={rule.allowed_role_ids || []}
                onChange={(ids: any) => updateItem(rule.id, 'allowed_role_ids', ids)}
                multiple={true}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
