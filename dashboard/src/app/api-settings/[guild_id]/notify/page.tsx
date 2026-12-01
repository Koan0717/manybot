'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { AtSign, BellRing, Loader2, MessagesSquare, Save } from 'lucide-react';

type Mode = 'all' | 'self';

const MODE_OPTIONS: { value: Mode; label: string; desc: string; icon: typeof AtSign }[] = [
  {
    value: 'all',
    label: 'サーバーの全メッセージを通知',
    desc: 'キーを使う人が見られるチャンネルの、すべてのメッセージを通知します（自分の発言は除く）。',
    icon: MessagesSquare,
  },
  {
    value: 'self',
    label: '自分宛てのメッセージだけ通知',
    desc: 'その人へのメンション・持っているロールへのメンション・@everyone・返信だけを通知します。',
    icon: AtSign,
  },
];

interface Member { id: string; display_name: string; avatar_url?: string }

export default function ApiNotifyPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [mode, setMode] = useState<Mode>('self');
  const [saved, setSaved] = useState<Mode>('self');
  const [prefs, setPrefs] = useState<{ user_id: string; mode: Mode }[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/guilds/${guildId}/api-notify`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        setMode(d.default_mode);
        setSaved(d.default_mode);
        setPrefs(d.prefs || []);
      })
      .catch((e) => toast.error(`設定を読み込めませんでした: ${e.message}`))
      .finally(() => setLoading(false));
    fetch(`/api/guilds/${guildId}/circle/members`)
      .then((r) => r.json())
      .then((d) => setMembers(d.members || []))
      .catch(() => {});
  }, [guildId]);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/api-notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ default_mode: mode }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setSaved(mode);
      toast.success('保存しました');
    } catch (e: any) {
      toast.error(`保存できませんでした: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-zinc-400 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" /> 読み込み中...
      </div>
    );
  }

  const dirty = mode !== saved;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">API通知</h1>
          <p className="text-sm text-zinc-400 mt-1">
            APIキーを使う人が自分で通知範囲を選んでいないときの、既定の通知範囲を決めます。
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving || !dirty}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-bold text-sm px-5 py-2.5 transition-colors"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {dirty ? '保存する' : '保存済み'}
        </button>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-semibold flex items-center gap-2 mb-3">
          <BellRing className="w-4 h-4 text-violet-400" /> 未設定の人の通知範囲（既定）
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {MODE_OPTIONS.map(({ value, label, desc, icon: Icon }) => (
            <button
              key={value}
              onClick={() => setMode(value)}
              className={`text-left rounded-xl border p-4 transition-all ${
                mode === value
                  ? 'bg-violet-500/15 border-violet-500/60 ring-1 ring-violet-500/40'
                  : 'bg-zinc-950/60 border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <Icon className={`w-4 h-4 ${mode === value ? 'text-violet-300' : 'text-zinc-500'}`} />
                {label}
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{desc}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-500 mt-3">
          キーを使う人は、Discord アクティビティでこのサーバーを選んだあとの「API設定」から、自分の通知範囲を選び直せます。
        </p>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-semibold mb-3">自分で通知範囲を選んでいる人（{prefs.length}）</h2>
        {prefs.length === 0 ? (
          <p className="text-sm text-zinc-500">まだいません。全員が上の既定で通知されます。</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {prefs.map((p) => {
              const m = memberMap.get(p.user_id);
              return (
                <li key={p.user_id} className="flex items-center gap-3 py-2">
                  {m?.avatar_url ? <img src={m.avatar_url} alt="" className="w-7 h-7 rounded-full" /> : <div className="w-7 h-7 rounded-full bg-zinc-800" />}
                  <span className="text-sm flex-1 truncate">{m?.display_name ?? `ID ${p.user_id}`}</span>
                  <span className="text-xs text-zinc-400">{MODE_OPTIONS.find((o) => o.value === p.mode)?.label}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
