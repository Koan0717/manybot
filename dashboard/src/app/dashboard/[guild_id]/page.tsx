'use client';
import { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { SlidersHorizontal, ImageIcon, Music } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import RoleSelect from '@/components/RoleSelect';
import MemberSelect, { MemberOption } from '@/components/MemberSelect';
import { useSyncStatus, SyncStatusCards, SyncBadge } from '@/lib/useSyncStatus';
import { ROLE_SETTINGS } from '@/lib/roleSettings';
import { ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY, ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY } from '@/lib/music';

/**
 * Googleドライブの共有リンク等を、画像として直接表示できるURLに変換する。
 * (Botサーバー側の helpers.normalize_image_url と同じロジックのフロント版。プレビュー表示専用)
 */
function normalizeImageUrlForPreview(url: string): string {
  if (!url) return url;
  const trimmed = url.trim();
  if (trimmed.includes('drive.google.com')) {
    const patterns = [
      /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
      /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
      /[?&]id=([a-zA-Z0-9_-]+)/,
    ];
    for (const p of patterns) {
      const m = trimmed.match(p);
      if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400`;
    }
  }
  return trimmed;
}

export default function GeneralSettings({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const [roles, setRoles] = useState<any[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const sync = useSyncStatus(guildId);

  // Settings state to hold the selected values for each key
  const [settings, setSettings] = useState<Record<string, any>>({});

  useEffect(() => {
    // 並列でデータ取得
    Promise.all([
      fetch(`/api/guilds/${guildId}/roles`).then(res => res.json()),
      fetch(`/api/guilds/${guildId}/settings`).then(res => res.json())
    ])
    .then(([rolesData, settingsData]) => {
      if (!rolesData.error) {
        setRoles(rolesData.filter((r: any) => r.id !== guildId));
      }
      if (!settingsData.error) {
        // 数値型の場合は文字列に変換してセレクトボックスと合わせる
        const formattedSettings: Record<string, any> = {};
        for (const [k, v] of Object.entries(settingsData)) {
          if (Array.isArray(v)) {
            formattedSettings[k] = v.map(String);
          } else if (v) {
            formattedSettings[k] = String(v);
          }
        }
        // NEW_MEMBER_ROLE_ID から NEW_MEMBER_ROLE_IDS への後方互換マイグレーション
        if (formattedSettings.NEW_MEMBER_ROLE_ID && (!formattedSettings.NEW_MEMBER_ROLE_IDS || formattedSettings.NEW_MEMBER_ROLE_IDS.length === 0)) {
          formattedSettings.NEW_MEMBER_ROLE_IDS = [formattedSettings.NEW_MEMBER_ROLE_ID];
        }
        setSettings(formattedSettings);
      }
    })
    .catch(console.error)
    .finally(() => setLoading(false));

    // メンバー一覧は大きなサーバーだと時間がかかるので、ページの表示を待たせない
    setMembersLoading(true);
    setMembersError(null);
    fetch(`/api/guilds/${guildId}/member-list`)
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'メンバー一覧を取得できませんでした');
        setMembers(Array.isArray(data.members) ? data.members : []);
      })
      .catch(err => {
        console.error(err);
        setMembersError(err?.message || 'メンバー一覧を取得できませんでした');
      })
      .finally(() => setMembersLoading(false));
  }, [guildId]);

  const handleChange = (key: string, value: any, multiple: boolean) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    sync.reset();
    
    const payload: Record<string, any> = {};
    for (const setting of ROLE_SETTINGS) {
      const val = settings[setting.key];
      if (val !== undefined && val !== null) {
        payload[setting.key] = val;
      }
    }
    
    if (settings['BOT_NICKNAME'] !== undefined) {
      payload['BOT_NICKNAME'] = settings['BOT_NICKNAME'];
    }

    if (settings['BOT_ICON_URL'] !== undefined) {
      payload['BOT_ICON_URL'] = settings['BOT_ICON_URL'];
    }

    // 未設定・全員解除でも空配列を明示的に保存し、安全側（全員不許可）にする
    payload[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY] = Array.isArray(settings[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY])
      ? settings[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY].map(String)
      : [];
    payload[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY] = Array.isArray(settings[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY])
      ? settings[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY].map(String)
      : [];
    
    try {
      const res = await fetch(`/api/guilds/${guildId}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        toast.success('設定を保存しました！');
        sync.startPolling(data.sync_request_id ?? null);
      } else {
        toast.error('エラーが発生しました: ' + data.error);
      }
    } catch (e) {
      toast.error('保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-32">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-2">
        <PageHeader icon={SlidersHorizontal} title="基本・評価設定" subtitle="Botの基本動作と評価システムを設定します" guildId={guildId} healthKey="index" />
        <SyncBadge state={sync.state} botOnline={sync.botOnline} className="mt-1" />
      </div>

      <SyncStatusCards sync={sync} />
      
      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
        <h2 className="text-xl font-bold mb-4 border-b border-zinc-700 pb-2 text-white">ボットプロファイル設定</h2>
        <p className="text-sm text-zinc-400 mb-6">
          このサーバー内でのボットのニックネーム・アイコン（サーバー別アバター）を設定できます。（未設定の場合はデフォルトのまま）
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="flex flex-col gap-2">
            <label className="text-sm text-zinc-300 font-bold">ボットのニックネーム</label>
            <input 
              type="text" 
              value={settings['BOT_NICKNAME'] || ''}
              onChange={(e) => handleChange('BOT_NICKNAME', e.target.value, false)}
              placeholder="例: サポートBot"
              className="bg-zinc-900 border border-zinc-700 rounded p-2 text-white focus:border-red-500 focus:outline-none transition-colors"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm text-zinc-300 font-bold flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-zinc-500" />
              ボットのアイコン画像URL
              <span className="text-xs text-zinc-500 font-normal">(このサーバー限定)</span>
            </label>
            <div className="flex items-center gap-3">
              {settings['BOT_ICON_URL'] ? (
                <img
                  src={normalizeImageUrlForPreview(settings['BOT_ICON_URL'])}
                  alt="icon preview"
                  className="w-10 h-10 rounded-full border border-zinc-700 object-cover flex-shrink-0 bg-zinc-900"
                  onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }}
                  onLoad={(e) => { (e.target as HTMLImageElement).style.visibility = 'visible'; }}
                />
              ) : (
                <div className="w-10 h-10 rounded-full border border-dashed border-zinc-700 flex items-center justify-center flex-shrink-0 text-zinc-600">
                  <ImageIcon className="w-4 h-4" />
                </div>
              )}
              <input
                type="text"
                value={settings['BOT_ICON_URL'] || ''}
                onChange={(e) => handleChange('BOT_ICON_URL', e.target.value, false)}
                placeholder="https://drive.google.com/file/d/xxxx/view など"
                className="bg-zinc-900 border border-zinc-700 rounded p-2 text-white focus:border-red-500 focus:outline-none transition-colors flex-1 min-w-0"
              />
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">
              Googleドライブの共有リンク（「リンクを知っている全員が閲覧可」に設定したもの）にも対応しています。反映まで数秒〜数十秒かかる場合があります。
            </p>
          </div>
        </div>
      </div>

      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
        <h2 className="text-xl font-bold mb-4 border-b border-zinc-700 pb-2 text-white flex items-center gap-2">
          <Music className="w-5 h-5 text-fuchsia-400" />
          アクティビティ音楽再生可能者
        </h2>
        <p className="text-sm text-zinc-400 mb-6">
          ここで設定したメンバー、またはロールを持つ人だけに、Discordアクティビティの「音楽」タブが表示されます。どちらも未設定の場合、誰も利用できません。
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="flex flex-col gap-2" data-testid="activity-music-user-select">
            <label className="text-sm text-zinc-300 font-bold">
              許可するメンバー
              <span className="ml-2 text-xs text-zinc-500 font-normal">(複数選択可)</span>
            </label>
            <MemberSelect
              value={Array.isArray(settings[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY]) ? settings[ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY] : []}
              onChange={(ids) => handleChange(ACTIVITY_MUSIC_ALLOWED_USER_IDS_KEY, ids, true)}
              members={members}
              loading={membersLoading}
              error={membersError}
            />
          </div>
          <div className="flex flex-col gap-2" data-testid="activity-music-role-select">
            <label className="text-sm text-zinc-300 font-bold">
              許可するロール
              <span className="ml-2 text-xs text-zinc-500 font-normal">(複数選択可)</span>
            </label>
            <RoleSelect
              label="アクティビティ音楽許可ロール"
              multiple={true}
              value={Array.isArray(settings[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY]) ? settings[ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY] : []}
              onChange={(val) => handleChange(ACTIVITY_MUSIC_ALLOWED_ROLE_IDS_KEY, val, true)}
              roles={roles}
              loading={loading}
            />
          </div>
        </div>
      </div>

      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
        <h2 className="text-xl font-bold mb-4 border-b border-zinc-700 pb-2 text-white">すべてのロール設定</h2>
        <p className="text-sm text-zinc-400 mb-6">
          Botが使用する各種機能の対象ロールを一括で設定できます。複数選択が可能な項目もあります。
        </p>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {ROLE_SETTINGS.map((setting) => (
            <div key={setting.key} className="flex flex-col gap-2">
              <label className="text-sm text-zinc-300 font-bold">
                {setting.label}
                {setting.multiple && <span className="ml-2 text-xs text-zinc-500 font-normal">(複数選択可)</span>}
              </label>
              <RoleSelect 
                label={setting.label}
                multiple={setting.multiple}
                value={settings[setting.key] || (setting.multiple ? [] : '')}
                onChange={(val) => handleChange(setting.key, val, setting.multiple)}
                roles={roles}
                loading={loading}
              />
            </div>
          ))}
        </div>
        
        <div className="mt-8 border-t border-zinc-700 pt-4">
          <button 
            onClick={handleSave}
            className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 text-white transition-colors px-8 py-3 rounded-lg font-bold disabled:opacity-50 w-full md:w-auto flex items-center justify-center gap-2" 
            disabled={loading || saving}
          >
            {saving ? '保存中...' : '設定を保存する'}
          </button>
        </div>
      </div>
    </div>
  );
}
