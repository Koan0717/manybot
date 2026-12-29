'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, Save, Send } from 'lucide-react';
import ChannelSelect from '@/components/ChannelSelect';
import RoleSelect from '@/components/RoleSelect';
import {
  VC_SIZE_KEYS,
  VC_SIZE_META,
  cloneDefaultVcSizePanelConfig,
  normalizeVcSizePanelConfig,
  type VcSizeKey,
  type VcSizePanelConfig,
  type VcSizeRule,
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
  const [activeSize, setActiveSize] = useState<VcSizeKey>('small');
  const [deployChannelId, setDeployChannelId] = useState('');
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
          setConfig(normalizeVcSizePanelConfig(data.config));
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError('人数別VCパネル設定の取得に失敗しました');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [guildId]);

  const updateSize = <K extends keyof VcSizeRule>(sizeKey: VcSizeKey, field: K, value: VcSizeRule[K]) => {
    setConfig((prev) => ({
      ...prev,
      sizes: {
        ...prev.sizes,
        [sizeKey]: {
          ...prev.sizes[sizeKey],
          [field]: value,
        },
      },
    }));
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
      if (data.config) setConfig(normalizeVcSizePanelConfig(data.config));
      setSuccessMessage('人数別VCパネルの設定を保存しました。Botに変更が反映されます。');
      onSyncRequest?.(data.sync_request_id ?? null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeploy = async () => {
    if (!deployChannelId) {
      setError('設置先チャンネルを選択してください');
      return;
    }
    setDeploying(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/guilds/${guildId}/vc-size-panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deploy_panel', channel_id: deployChannelId, config }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'パネルの設置リクエストに失敗しました');
      }
      if (data.config) setConfig(normalizeVcSizePanelConfig(data.config));
      setSuccessMessage('設定を保存し、Discordへのパネル設置をリクエストしました！数秒以内に送信されます。');
      onSyncRequest?.(data.sync_request_id ?? null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeploying(false);
    }
  };

  const rule = config.sizes[activeSize];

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
              Discordの指定チャンネルに「少人数・中人数・大人数」をボタンで選べるVC作成パネルを設置します。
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
            <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">設置先テキストチャンネル</label>
            <ChannelSelect
              label="設置先チャンネル"
              placeholder="設置先チャンネルを選択..."
              channels={textChannels}
              value={deployChannelId}
              onChange={(id: any) => setDeployChannelId(id || '')}
              multiple={false}
            />
          </div>
          <button
            type="button"
            onClick={handleDeploy}
            disabled={deploying || saving || !deployChannelId}
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-700 disabled:text-zinc-400 text-white px-5 py-2.5 rounded-lg font-bold transition-colors text-sm whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            {deploying ? 'リクエスト中...' : 'パネルを設置'}
          </button>
        </div>
      </div>

      {/* サイズ切り替えタブ & 詳細設定 */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {VC_SIZE_KEYS.map((key) => {
            const s = config.sizes[key];
            const meta = VC_SIZE_META[key];
            const selected = activeSize === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveSize(key)}
                className={`text-left rounded-lg border p-3.5 transition-colors ${
                  selected
                    ? 'bg-indigo-600/20 border-indigo-500 text-white'
                    : 'bg-zinc-800/40 border-zinc-700 text-gray-300 hover:bg-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm">
                    {meta.emoji} {s.label || meta.title}
                  </span>
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded ${
                      s.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-400'
                    }`}
                  >
                    {s.enabled ? '有効' : '無効'}
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-1.5 font-tech">
                  上限: {s.user_limit > 0 ? `〜${s.user_limit}人` : '無制限'} ／ {s.category_mode === 'custom' ? '別カテゴリー' : 'パネルと同じ'}
                </div>
              </button>
            );
          })}
        </div>

        <div className="bg-zinc-800/50 border border-zinc-700 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h3 className="font-bold text-white">
              {VC_SIZE_META[activeSize].emoji} {VC_SIZE_META[activeSize].title} の設定
            </h3>
            <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer font-tech">
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={(e) => updateSize(activeSize, 'enabled', e.target.checked)}
                className="w-4 h-4 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              このサイズをパネルに表示する
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">ボタン表示名</label>
              <input
                type="text"
                maxLength={30}
                value={rule.label}
                onChange={(e) => updateSize(activeSize, 'label', e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5 font-tech">人数上限 (0 で無制限 / 0〜99)</label>
              <input
                type="number"
                min={0}
                max={99}
                value={rule.user_limit}
                onChange={(e) => {
                  const val = Math.min(99, Math.max(0, Math.floor(Number(e.target.value) || 0)));
                  updateSize(activeSize, 'user_limit', val);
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
                onClick={() => updateSize(activeSize, 'category_mode', 'same')}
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
                onClick={() => updateSize(activeSize, 'category_mode', 'custom')}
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
                  onChange={(id: any) => updateSize(activeSize, 'category_id', id || '')}
                  multiple={false}
                />
              </div>
            )}
          </div>

          {/* 添付画像の VC トリガー設定と同じ項目 */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2 font-tech">
              作成される部屋のベース名 (&#123;user&#125; でユーザー名に置換)
            </label>
            <input
              type="text"
              maxLength={80}
              value={rule.base_name}
              onChange={(e) => updateSize(activeSize, 'base_name', e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 font-tech"
              placeholder="🔊━{user}の部屋"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.allow_rename}
                onChange={(e) => updateSize(activeSize, 'allow_rename', e.target.checked)}
                className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              <span className="text-gray-300 font-tech">ユーザーによる部屋名変更を許可</span>
            </label>

            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.allow_stream !== false}
                onChange={(e) => updateSize(activeSize, 'allow_stream', e.target.checked)}
                className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              <span className="text-gray-300 font-tech">画面共有を許可（OFFなら作られたVCで画面共有できない）</span>
            </label>

            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.allow_limit_change}
                onChange={(e) => updateSize(activeSize, 'allow_limit_change', e.target.checked)}
                className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              <span className="text-gray-300 font-tech">ユーザーによる人数制限変更を許可</span>
            </label>

            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.include_owner_name}
                onChange={(e) => updateSize(activeSize, 'include_owner_name', e.target.checked)}
                className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              <span className="text-gray-300 font-tech">自動でオーナー名を含める</span>
            </label>

            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.use_numbering}
                onChange={(e) => updateSize(activeSize, 'use_numbering', e.target.checked)}
                className="w-5 h-5 rounded border-gray-600 text-indigo-600 focus:ring-indigo-600 bg-zinc-800"
              />
              <span className="text-gray-300 font-tech">ナンバリングを使用する (#1, #2)</span>
            </label>

            <label className="flex items-center gap-3 p-3 bg-zinc-900/50 rounded-lg border border-zinc-700/50 cursor-pointer hover:bg-zinc-800 transition-colors">
              <input
                type="checkbox"
                checked={rule.is_invite_only}
                onChange={(e) => updateSize(activeSize, 'is_invite_only', e.target.checked)}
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
                onChange={(ids: any) => updateSize(activeSize, 'invite_visible_role_ids', ids)}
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
              onChange={(ids: any) => updateSize(activeSize, 'allowed_role_ids', ids)}
              multiple={true}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
