import { useRef, useState } from 'react';
import { Loader2, Save, X } from 'lucide-react';
import ChannelSelect from '@/components/ChannelSelect';
import { DEFAULT_PANEL_COLOR, LIMITS, StickyTemplate } from '@/lib/stickyTemplates';
import DiscordPreview from './DiscordPreview';

interface Channel { id: string; name: string; type: number }

const COLORS = ['#f1c40f', '#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#e67e22', '#95a5a6'];

/** テンプレートを作る・直す画面。original があれば編集（チャンネルを変えると前のチャンネルからは消える） */
export default function StickyEditor({
  original,
  channels,
  usedChannelIds,
  saving,
  onSave,
  onCancel,
}: {
  original: StickyTemplate | null;
  channels: Channel[];
  usedChannelIds: string[];
  saving: boolean;
  onSave: (value: StickyTemplate) => void;
  onCancel: () => void;
}) {
  const [channelId, setChannelId] = useState(original?.channel_id ?? '');
  const [content, setContent] = useState(original?.content ?? '');
  const [panelOn, setPanelOn] = useState(!!(original?.title || original?.panel_description));
  const [title, setTitle] = useState(original?.title ?? '');
  const [description, setDescription] = useState(original?.panel_description ?? '');
  const [color, setColor] = useState(original?.panel_color || DEFAULT_PANEL_COLOR);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const textChannels = channels.filter((c) => c.type === 0 || c.type === 5);
  // 他のテンプレートがあるチャンネルは選べない（自分のチャンネルは選べる）
  const selectable = textChannels.filter((c) => c.id === original?.channel_id || !usedChannelIds.includes(c.id));

  const insertMention = (id: string) => {
    if (!id) return;
    const el = descRef.current;
    const at = el ? el.selectionStart : description.length;
    setDescription(description.slice(0, at) + `<#${id}>` + description.slice(at));
  };

  const value: StickyTemplate = {
    channel_id: channelId,
    content,
    title: panelOn ? title : '',
    panel_description: panelOn ? description : '',
    panel_color: color,
  };
  const empty = !content.trim() && !(panelOn && (title.trim() || description.trim()));

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{original ? 'テンプレートを編集' : '新しいテンプレート'}</h2>
        <button onClick={onCancel} className="text-zinc-500 hover:text-white p-1" aria-label="閉じる"><X size={18} /></button>
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-2">表示するチャンネル <span className="text-red-400">*</span></label>
        <ChannelSelect label="表示するチャンネル" placeholder="チャンネルを選択..." channels={selectable} value={channelId} onChange={(id: any) => setChannelId(id ? String(id) : '')} />
        {original && channelId !== original.channel_id && (
          <p className="text-xs text-amber-400 mt-1">保存すると、前のチャンネルのテンプレートは消えます。</p>
        )}
      </div>

      <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 space-y-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-zinc-200 cursor-pointer">
          <input type="checkbox" checked={panelOn} onChange={(e) => setPanelOn(e.target.checked)} className="accent-red-600 w-4 h-4" />
          説明パネルを表示する（テンプレートの上に出す枠付きの説明）
        </label>
        {panelOn && (
          <>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">タイトル</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LIMITS.title} placeholder="例: 転生について"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-zinc-400">本文（**文字** で太字）</label>
                <select aria-label="チャンネルを本文に入れる" value="" onChange={(e) => insertMention(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-300">
                  <option value="">＃ チャンネルを入れる</option>
                  {textChannels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <textarea ref={descRef} value={description} onChange={(e) => setDescription(e.target.value)} rows={7} maxLength={LIMITS.panel_description}
                placeholder={'例: 転生説明会の固定時間は**21時22時23時**です。\nまずは下記のテンプレートを埋めてください。'}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium text-zinc-400 mr-1">線の色</span>
              {COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-label={`色 ${c}`}
                  className={`w-6 h-6 rounded-full border-2 ${color === c ? 'border-white' : 'border-transparent'}`} style={{ backgroundColor: c }} />
              ))}
              <input type="color" aria-label="色を選ぶ" value={color} onChange={(e) => setColor(e.target.value.toLowerCase())} className="w-8 h-6 bg-transparent cursor-pointer" />
            </div>
          </>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-1">テンプレート</label>
        <p className="text-xs text-zinc-500 mb-2">メンバーがコピーして埋めて投稿する文です。説明パネルだけにする場合は空でもかまいません。</p>
        <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={8} maxLength={LIMITS.content}
          placeholder={'例:\n名前：\n希望日程：\n詳細：'}
          className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono" />
        <div className="text-right text-[11px] text-zinc-500">{content.length} / {LIMITS.content}</div>
      </div>

      <div>
        <div className="text-sm font-medium text-zinc-300 mb-2">表示の見本</div>
        <DiscordPreview title={value.title} description={value.panel_description} color={color} content={content} channels={channels} />
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="px-4 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-sm">キャンセル</button>
        <button onClick={() => onSave(value)} disabled={saving || !channelId || empty}
          className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-bold flex items-center gap-2">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} 保存してチャンネルに表示
        </button>
      </div>
    </div>
  );
}
