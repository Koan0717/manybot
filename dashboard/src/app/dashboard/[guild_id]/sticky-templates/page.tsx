'use client';
import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import PageHeader from '@/components/PageHeader';
import { StickyTemplate } from '@/lib/stickyTemplates';
import DiscordPreview from './DiscordPreview';
import StickyEditor from './StickyEditor';

interface Channel { id: string; name: string; type: number }

/**
 * テンプレ設定。チャンネルの一番下に Bot が出し続けるテンプレートと、その上の説明パネルを作る・直す・消す。
 * コマンド（/固定テンプレート設定）で作ったものもここに出る。
 */
export default function StickyTemplatesPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const api = `/api/guilds/${guildId}/sticky-templates`;
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<StickyTemplate[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  // null: 一覧だけ / 'new': 新規作成 / それ以外: 編集中のテンプレート
  const [editing, setEditing] = useState<StickyTemplate | 'new' | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const data = await fetch(api).then((r) => r.json());
    if (data.error) throw new Error(data.error);
    setTemplates(data.templates ?? []);
  }, [api]);

  useEffect(() => {
    Promise.all([
      load().catch((e) => toast.error(`テンプレートの取得に失敗しました: ${e.message}`)),
      fetch(`/api/guilds/${guildId}/channels`).then((r) => r.json()).then((ch) => Array.isArray(ch) && setChannels(ch)).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, [guildId, load]);

  const channelName = (id: string) => channels.find((c) => c.id === id)?.name ?? `不明なチャンネル (${id})`;

  const save = async (value: StickyTemplate) => {
    setSaving(true);
    try {
      const original = editing && editing !== 'new' ? editing.channel_id : null;
      const res = await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...value, original_channel_id: original }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      toast.success('保存しました。数秒でチャンネルに表示されます');
      setEditing(null);
      await load();
    } catch (e: any) {
      toast.error(`保存に失敗しました: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t: StickyTemplate) => {
    if (!window.confirm(`#${channelName(t.channel_id)} のテンプレートを削除しますか？（チャンネルに出ているものも消えます）`)) return;
    try {
      const res = await fetch(`${api}?channel_id=${t.channel_id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      toast.success('削除しました');
      if (editing && editing !== 'new' && editing.channel_id === t.channel_id) setEditing(null);
      await load();
    } catch (e: any) {
      toast.error(`削除に失敗しました: ${e.message}`);
    }
  };

  if (loading) return <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-zinc-500" size={32} /></div>;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader icon={FileText} title="テンプレ設定" subtitle="チャンネルの一番下にテンプレートと説明パネルを出し続けます" />

      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 text-sm text-zinc-400 leading-relaxed">
        メンバーが発言するたびに、Bot が <b className="text-zinc-200">説明パネル → テンプレート</b> の順で一番下に出し直します。
        Discord のコマンド <code className="text-zinc-300">/運営 固定テンプレート設定</code> で作ったテンプレートもここで編集できます。
      </div>

      {editing ? (
        <StickyEditor
          key={editing === 'new' ? 'new' : editing.channel_id}
          original={editing === 'new' ? null : editing}
          channels={channels}
          usedChannelIds={templates.map((t) => t.channel_id)}
          saving={saving}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <button onClick={() => setEditing('new')} className="w-full py-3 rounded-xl border border-dashed border-zinc-700 hover:border-red-600 text-sm text-zinc-300 flex items-center justify-center gap-2">
          <Plus size={16} /> 新しいテンプレートを作る
        </button>
      )}

      <div className="space-y-4">
        {templates.length === 0 && <p className="text-center text-sm text-zinc-500 py-6">まだテンプレートはありません。</p>}
        {templates.map((t) => (
          <div key={t.channel_id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3" data-template={t.channel_id}>
            <div className="flex items-center justify-between gap-3">
              <div className="font-semibold text-white">#{channelName(t.channel_id)}</div>
              <div className="flex gap-2">
                <button onClick={() => setEditing(t)} className="px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-xs flex items-center gap-1"><Pencil size={14} /> 編集</button>
                <button onClick={() => remove(t)} className="px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-xs text-red-400 flex items-center gap-1"><Trash2 size={14} /> 削除</button>
              </div>
            </div>
            <DiscordPreview title={t.title} description={t.panel_description} color={t.panel_color || '#f1c40f'} content={t.content} channels={channels} />
          </div>
        ))}
      </div>
    </div>
  );
}
