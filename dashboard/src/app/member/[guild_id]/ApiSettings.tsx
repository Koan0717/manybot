'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { AtSign, KeyRound, Loader2, MessagesSquare, Settings2 } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';

type Mode = 'all' | 'self';

export interface ApiNotifyInfo {
  has_key: true;
  keys: {
    id: number;
    name: string;
    memo: string;
    key_hint: string;
    expires_at: string | null;
    status: 'active' | 'expired' | 'revoked';
    last_used_at: string | null;
  }[];
  /** 自分で選んだ通知範囲（null ならサーバーの既定に従う） */
  mode: Mode | null;
  default_mode: Mode;
}

const MODE_LABEL: Record<Mode, string> = {
  all: 'サーバーの全メッセージを通知',
  self: '自分宛てのメッセージだけ通知',
};

const STATUS_LABEL = { active: '有効', expired: '期限切れ', revoked: '無効化' } as const;

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });

/** アクティビティの「API設定」: 自分に割り当てられたAPIキーと、API通知の範囲を選ぶ */
export default function ApiSettings({ guildId, info, onChange }: {
  guildId: string;
  info: ApiNotifyInfo;
  onChange: (info: ApiNotifyInfo) => void;
}) {
  const [saving, setSaving] = useState<string | null>(null);

  const choose = async (mode: Mode | null) => {
    if (mode === info.mode) return;
    setSaving(mode ?? 'default');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/api-notify`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || '保存できませんでした');
        return;
      }
      onChange({ ...info, mode: data.mode, default_mode: data.default_mode });
      toast.success('API通知の設定を保存しました');
    } catch {
      toast.error('サーバーに接続できませんでした');
    } finally {
      setSaving(null);
    }
  };

  const options: { key: string; mode: Mode | null; label: string; desc: string; icon: typeof AtSign }[] = [
    {
      key: 'all',
      mode: 'all',
      label: MODE_LABEL.all,
      desc: '自分が見られるチャンネルの、すべてのメッセージが届きます（自分の発言は除く）。',
      icon: MessagesSquare,
    },
    {
      key: 'self',
      mode: 'self',
      label: MODE_LABEL.self,
      desc: '自分へのメンション・自分のロールへのメンション・@everyone・返信だけが届きます。',
      icon: AtSign,
    },
    {
      key: 'default',
      mode: null,
      label: 'サーバーの既定に従う',
      desc: `今の既定: ${MODE_LABEL[info.default_mode]}`,
      icon: Settings2,
    },
  ];

  const effective = info.mode ?? info.default_mode;

  return (
    <div className="space-y-4">
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5">
        <div className="text-sm text-zinc-500">API通知</div>
        <div className="text-lg font-bold mt-1">{MODE_LABEL[effective]}</div>
        <div className="text-xs text-zinc-500 mt-1">{info.mode ? '自分で選んだ設定です' : 'サーバーの既定を使っています'}</div>
      </div>

      <div className="space-y-2">
        {options.map(({ key, mode, label, desc, icon: Icon }) => {
          const active = info.mode === mode;
          return (
            <button
              key={key}
              onClick={() => choose(mode)}
              disabled={saving !== null}
              className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] ${
                active
                  ? 'bg-red-600/20 border-red-600/70 shadow-[0_0_12px_rgba(220,38,38,0.2)]'
                  : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {saving === key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className={`w-4 h-4 ${active ? 'text-red-300' : 'text-zinc-500'}`} />}
                {label}
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{desc}</p>
            </button>
          );
        })}
      </div>

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5">
        <div className="flex items-center gap-2 text-sm text-zinc-400 mb-3">
          <KeyRound className="w-4 h-4" /> あなたが使えるAPIキー（{info.keys.length}）
        </div>
        <ul className="divide-y divide-zinc-800">
          {info.keys.map((k) => (
            <li key={k.id} className="py-2.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm truncate flex-1">{k.name}</span>
                <span className={`text-[11px] rounded-full px-2 py-0.5 ${k.status === 'active' ? 'bg-emerald-950/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                  {STATUS_LABEL[k.status]}
                </span>
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">
                <code className="font-mono">{k.key_hint}</code>
                {' ・ '}
                {k.expires_at ? `${fmtDate(k.expires_at)} まで` : '無期限'}
              </div>
              {k.memo && <p className="text-xs text-zinc-400 mt-1 whitespace-pre-wrap break-words">{k.memo}</p>}
            </li>
          ))}
        </ul>
        <p className="text-xs text-zinc-500 mt-3">キー本体は発行した運営の人から受け取ってください。このキーはこのサーバーでだけ使えます。</p>
      </div>
    </div>
  );
}
