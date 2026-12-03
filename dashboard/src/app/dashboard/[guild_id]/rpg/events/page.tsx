'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { Archive, Gift, Loader2, Pencil, Plus, Save, Search, Send, Trash2, X } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import type { RpgItemDef } from '@/lib/rpg/items';
import type { RpgEvent } from '@/lib/rpg/events';
import { Section, adminApi, btnGhost, btnPrimary, input, loadCurrencyName } from '../ui';

const MAX_ROWS = 10;
/** 一度に配れる人数（サーバー側と同じ） */
const MAX_GRANT = 500;

interface Form {
  id: string | null;
  name: string;
  description: string;
  rows: { item_id: string; qty: string }[];
  currency: string;
}

interface Member {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string;
}

const toForm = (e: RpgEvent): Form => ({
  id: e.id,
  name: e.name,
  description: e.description,
  rows: e.rewards.items.map((i) => ({ item_id: i.item_id, qty: String(i.qty) })),
  currency: String(e.rewards.currency),
});

/** RPG のイベント報酬。イベントごとに報酬を決め、達成した人に直接配る */
export default function RpgEventsPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [events, setEvents] = useState<RpgEvent[] | null>(null);
  const [items, setItems] = useState<RpgItemDef[]>([]);
  const [currency, setCurrency] = useState('コイン');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [grantFor, setGrantFor] = useState<RpgEvent | null>(null);

  const load = useCallback(async () => {
    try {
      const [ev, it] = await Promise.all([
        adminApi<{ events: RpgEvent[] }>(`/api/guilds/${guildId}/rpg/events`),
        adminApi<{ items: RpgItemDef[] }>(`/api/guilds/${guildId}/rpg/items`),
      ]);
      setEvents(ev.events);
      setItems(it.items);
    } catch (e: any) {
      setEvents([]);
      toast.error(`一覧の取得に失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
    loadCurrencyName(guildId).then(setCurrency);
  }, [load, guildId]);

  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  const rewardText = (e: RpgEvent) =>
    [
      ...e.rewards.items.map((i) => `${itemName(i.item_id)} ×${i.qty}`),
      ...(e.rewards.currency > 0 ? [`${e.rewards.currency.toLocaleString('ja-JP')} ${currency}`] : []),
    ].join('、');

  const save = async () => {
    if (!form) return;
    const rewardItems = form.rows.filter((r) => r.item_id).map((r) => ({ item_id: r.item_id, qty: Number(r.qty) }));
    if (rewardItems.some((r) => !Number.isInteger(r.qty) || r.qty < 1 || r.qty > 99)) return toast.error('個数は 1〜99 にしてください');
    const cur = form.currency.trim() === '' ? 0 : Number(form.currency);
    if (!Number.isInteger(cur) || cur < 0) return toast.error(`${currency}は 0 以上の整数にしてください`);
    if (!rewardItems.length && cur === 0) return toast.error('品物か通貨の報酬を1つ以上決めてください');
    setSaving(true);
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/events`, 'PUT', {
        id: form.id,
        event: { name: form.name, description: form.description, rewards: { items: rewardItems, currency: cur } },
      });
      toast.success('保存しました');
      setForm(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const archive = async (e: RpgEvent) => {
    if (!confirm(`「${e.name}」をしまいますか？\n（配った報酬で、まだ受け取っていない人の分は受け取れます。もう配れなくなります）`)) return;
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/events?id=${e.id}`, 'DELETE');
      toast.success('しまいました');
      if (grantFor?.id === e.id) setGrantFor(null);
      load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((cur) => (cur ? { ...cur, [k]: v } : cur));
  const setRow = (i: number, patch: Partial<Form['rows'][number]>) =>
    setForm((cur) => (cur ? { ...cur, rows: cur.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : cur));
  const active = items.filter((i) => i.is_active);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader icon={Gift} title="RPG イベント報酬" subtitle="イベントごとに報酬を決めて、達成した人に配ります" eyebrow="RPG System // Events" tone="cyan" />

      {form && (
        <Section icon={Pencil} title={form.id ? 'イベントを編集' : 'イベントを作る'}>
          <div className="space-y-4">
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">名前（40文字まで）</span>
              <input className={input} value={form.name} maxLength={40} placeholder="例: 夏祭り 上位入賞" onChange={(e) => set('name', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">説明（300文字まで・DM とメンバー画面に出ます）</span>
              <textarea className={`${input} h-20`} value={form.description} maxLength={300} onChange={(e) => set('description', e.target.value)} />
            </label>
            <div>
              <span className="font-tech text-xs text-zinc-400">報酬の品物（{MAX_ROWS}種類まで）</span>
              <div className="space-y-2 mt-1">
                {form.rows.map((r, i) => (
                  <div key={i} className="flex gap-2">
                    <select className={input} value={r.item_id} onChange={(e) => setRow(i, { item_id: e.target.value })}>
                      {items
                        .filter((it) => it.is_active || it.id === r.item_id)
                        .map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      className={`${input} w-24`}
                      value={r.qty}
                      onChange={(e) => setRow(i, { qty: e.target.value })}
                      aria-label="個数"
                    />
                    <button
                      onClick={() =>
                        set(
                          'rows',
                          form.rows.filter((_, j) => j !== i)
                        )
                      }
                      className="text-zinc-400 hover:text-red-400 px-1"
                      title="この行を消す"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {form.rows.length < MAX_ROWS && active.length > 0 && (
                  <button onClick={() => set('rows', [...form.rows, { item_id: active[0].id, qty: '1' }])} className={btnGhost}>
                    <Plus className="w-3.5 h-3.5" /> 品物を足す
                  </button>
                )}
              </div>
            </div>
            <label className="block max-w-xs">
              <span className="font-tech text-xs text-zinc-400">報酬の{currency}（0 でなし）</span>
              <input type="number" min={0} className={input} value={form.currency} onChange={(e) => set('currency', e.target.value)} />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={save} disabled={saving || !form.name.trim()} className={btnPrimary}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 保存
            </button>
            <button onClick={() => setForm(null)} className={btnGhost}>
              <X className="w-3.5 h-3.5" /> やめる
            </button>
          </div>
        </Section>
      )}

      {grantFor && <GrantPanel guildId={guildId} event={grantFor} reward={rewardText(grantFor)} onClose={() => setGrantFor(null)} onGranted={load} />}

      <Section
        icon={Gift}
        title="イベントの一覧"
        right={
          <button onClick={() => setForm({ id: null, name: '', description: '', rows: [], currency: '0' })} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" /> 作る
          </button>
        }
      >
        {!events ? (
          <div className="flex justify-center py-10 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : events.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">まだイベントがありません。「作る」から報酬を決めてください。</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {events.map((e) => (
              <li key={e.id} className={`flex items-center justify-between gap-3 py-3 ${e.archived ? 'opacity-40' : ''}`}>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-white font-bold truncate">{e.name}</span>
                    {e.archived && <span className="font-tech text-[10px] text-zinc-400">しまった</span>}
                  </span>
                  <span className="block text-xs text-amber-200/80 truncate">{rewardText(e)}</span>
                  <span className="block font-tech text-[11px] text-zinc-500">
                    配った {e.granted}人 ・ 受け取った {e.claimed}人
                  </span>
                </span>
                {!e.archived && (
                  <span className="flex items-center gap-3 shrink-0">
                    <button onClick={() => setGrantFor(e)} className={btnPrimary}>
                      <Send className="w-3.5 h-3.5" /> 達成者に配る
                    </button>
                    <button onClick={() => setForm(toForm(e))} className="text-zinc-400 hover:text-white" title="編集">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => archive(e)} className="text-zinc-400 hover:text-red-400" title="しまう">
                      <Archive className="w-4 h-4" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** 達成者を名前で探して選び、まとめて配る */
function GrantPanel({
  guildId,
  event,
  reward,
  onClose,
  onGranted,
}: {
  guildId: string;
  event: RpgEvent;
  reward: string;
  onClose: () => void;
  onGranted: () => void;
}) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string>('');

  useEffect(() => {
    adminApi<{ members: Member[] }>(`/api/guilds/${guildId}/member-list`)
      .then((d) => setMembers(d.members))
      .catch((e) => {
        setMembers([]);
        toast.error(`メンバー一覧を取得できませんでした: ${e.message}`);
      });
  }, [guildId]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = members ?? [];
    return (k ? list.filter((m) => m.display_name.toLowerCase().includes(k) || m.username.toLowerCase().includes(k) || m.id === k) : list).slice(0, 100);
  }, [members, q]);

  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_GRANT) next.add(id);
      return next;
    });

  const send = async () => {
    if (!picked.size) return;
    if (!confirm(`「${event.name}」の報酬（${reward}）を ${picked.size}人 に配りますか？\n（すでに配った人には重ねて配りません）`)) return;
    setSending(true);
    try {
      const d = await adminApi<{ added: number }>(`/api/guilds/${guildId}/rpg/events/grant`, 'POST', { event_id: event.id, user_ids: Array.from(picked) });
      const skipped = picked.size - d.added;
      setResult(`${d.added}人 に新しく配りました${skipped > 0 ? `（${skipped}人 は配り済みなどで飛ばしました）` : ''}`);
      toast.success(`${d.added}人 に配りました`);
      setPicked(new Set());
      onGranted();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSending(false);
    }
  };

  const nameOf = (id: string) => members?.find((m) => m.id === id)?.display_name ?? id;

  return (
    <Section
      icon={Send}
      title={`「${event.name}」を配る`}
      right={
        <button onClick={onClose} className="text-zinc-400 hover:text-white" title="閉じる">
          <X className="w-4 h-4" />
        </button>
      }
    >
      <p className="text-xs text-zinc-400 mb-3">
        報酬: <span className="text-amber-200">{reward}</span>
        <br />
        配った人には Bot から DM でお知らせが届き、次に RPG かメンバーページを開いたときに受け取れます。
      </p>
      <div className="relative mb-2">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input className={`${input} pl-9`} value={q} placeholder="名前・ユーザー名・ID で探す" onChange={(e) => setQ(e.target.value)} />
      </div>
      {picked.size > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {Array.from(picked).map((id) => (
            <button
              key={id}
              onClick={() => toggle(id)}
              className="font-tech text-[11px] px-2 py-0.5 rounded bg-violet-900/60 border border-violet-700 text-violet-100 hover:bg-red-900/60"
            >
              {nameOf(id)} ×
            </button>
          ))}
        </div>
      )}
      {!members ? (
        <div className="flex justify-center py-6 text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <ul className="max-h-72 overflow-y-auto border border-zinc-800 rounded-lg divide-y divide-zinc-800">
          {shown.map((m) => (
            <li key={m.id}>
              <label className="flex items-center gap-2 px-3 py-1.5 hover:bg-zinc-900 cursor-pointer">
                <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {m.avatar_url && <img src={m.avatar_url} alt="" className="w-6 h-6 rounded-full" />}
                <span className="text-sm text-white">{m.display_name}</span>
                <span className="font-tech text-[10px] text-zinc-500">@{m.username}</span>
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-zinc-500">見つかりません。</li>}
        </ul>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button onClick={send} disabled={sending || !picked.size} className={btnPrimary}>
          {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} {picked.size}人 に配る
        </button>
        {result && <span className="text-xs text-emerald-300">{result}</span>}
      </div>
    </Section>
  );
}
