'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { Ban, Check, Copy, KeyRound, Loader2, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';

interface Member {
  id: string;
  display_name: string;
  username: string;
  avatar_url?: string;
}

interface ApiKey {
  id: number;
  name: string;
  memo: string;
  key_hint: string;
  user_id: string;
  expires_at: string | null;
  revoked: boolean;
  status: 'active' | 'expired' | 'revoked';
  created_by: string | null;
  last_used_at: string | null;
  created_at: string | null;
}

const EXPIRY_PRESETS = [
  { days: 7, label: '7日' },
  { days: 30, label: '30日' },
  { days: 90, label: '90日' },
  { days: 365, label: '1年' },
  { days: 0, label: '無制限' },
];

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

const inputCls =
  'w-full rounded-lg bg-zinc-950 border border-zinc-700 focus:border-violet-500 focus:outline-none px-3 py-2.5 text-[16px] md:text-sm placeholder:text-zinc-600';

/** メンバーを1人選ぶ（検索つき） */
function MemberPicker({ members, value, onChange, loading, error }: {
  members: Member[];
  value: string;
  onChange: (id: string) => void;
  loading: boolean;
  error: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = members.find((m) => m.id === value);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? members.filter((m) => m.display_name.toLowerCase().includes(q) || m.username.toLowerCase().includes(q) || m.id === q)
      : members;
    return list.slice(0, 30);
  }, [members, query]);

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-lg bg-violet-500/10 ring-1 ring-violet-500/30 px-3 py-2">
        {selected?.avatar_url ? (
          <img src={selected.avatar_url} alt="" className="w-8 h-8 rounded-full flex-shrink-0" />
        ) : (
          <div className="w-8 h-8 rounded-full bg-zinc-800 flex-shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold truncate">{selected?.display_name ?? (loading ? '読み込み中...' : '（サーバーにいない人）')}</div>
          <div className="text-xs text-zinc-500 truncate">{selected ? `@${selected.username}` : `ID: ${value}`}</div>
        </div>
        <button type="button" onClick={() => onChange('')} className="text-zinc-500 hover:text-white p-1" aria-label="選び直す">
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <Search className="absolute left-3 top-3 w-4 h-4 text-zinc-500" />
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder={loading ? 'メンバーを読み込み中...' : '名前・IDで検索'}
        className={`${inputCls} pl-9`}
      />
      {error && <p className="text-xs text-red-400 mt-1.5">{error}</p>}
      {open && (
        <div className="absolute z-20 left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
          {loading ? (
            <div className="p-3 text-sm text-zinc-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> 読み込み中...</div>
          ) : results.length === 0 ? (
            <div className="p-3 text-sm text-zinc-500">該当するメンバーがいません</div>
          ) : (
            results.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => { onChange(m.id); setQuery(''); setOpen(false); }}
                className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-zinc-800 transition-colors"
              >
                {m.avatar_url ? <img src={m.avatar_url} alt="" className="w-7 h-7 rounded-full" /> : <div className="w-7 h-7 rounded-full bg-zinc-800" />}
                <span className="text-sm font-medium truncate">{m.display_name}</span>
                <span className="text-xs text-zinc-500 truncate">@{m.username}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const STATUS_BADGE: Record<ApiKey['status'], { label: string; cls: string }> = {
  active: { label: '有効', cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40' },
  expired: { label: '期限切れ', cls: 'bg-amber-500/15 text-amber-300 ring-amber-500/40' },
  revoked: { label: '無効化', cls: 'bg-zinc-700/40 text-zinc-400 ring-zinc-600/50' },
};

export default function ApiKeysPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState('');

  // 発行フォーム
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [memo, setMemo] = useState('');
  const [userId, setUserId] = useState('');
  const [daysText, setDaysText] = useState('30');
  const [creating, setCreating] = useState(false);
  // 発行したばかりのキー（この画面でだけ表示）
  const [issued, setIssued] = useState<{ key: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // 編集
  const [editingId, setEditingId] = useState<number | null>(null);
  const [edit, setEdit] = useState({ name: '', memo: '', user_id: '' });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/guilds/${guildId}/api-keys`, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        setKeys(d.keys || []);
      })
      .catch((e) => toast.error(`APIキーを読み込めませんでした: ${e.message}`))
      .finally(() => setLoading(false));

    fetch(`/api/guilds/${guildId}/circle/members`)
      .then(async (r) => {
        const d = await r.json();
        setMembers(d.members || []);
        if (!r.ok) setMembersError(d.error || 'メンバー一覧を取得できませんでした');
      })
      .catch(() => setMembersError('メンバー一覧を取得できませんでした'))
      .finally(() => setMembersLoading(false));
  }, [guildId]);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const days = Number(daysText);
  const daysValid = daysText !== '' && Number.isInteger(days) && days >= 0 && days <= 3650;

  const resetForm = () => {
    setName('');
    setMemo('');
    setUserId('');
    setDaysText('30');
  };

  const create = async () => {
    if (!name.trim()) return toast.error('名前を入力してください');
    if (!userId) return toast.error('APIキーを使う人を選んでください');
    if (!daysValid) return toast.error('有効期限は0〜3650日で入力してください');
    setCreating(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/api-keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, memo, user_id: userId, expires_days: days }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setKeys((k) => [d.item, ...k]);
      setIssued({ key: d.key, name: d.item.name });
      setCopied(false);
      setShowForm(false);
      resetForm();
      toast.success('APIキーを発行しました');
    } catch (e: any) {
      toast.error(`発行できませんでした: ${e.message}`);
    } finally {
      setCreating(false);
    }
  };

  const copyKey = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.key);
      setCopied(true);
      toast.success('コピーしました');
    } catch {
      toast.error('コピーできませんでした。手動で選択してコピーしてください');
    }
  };

  const patch = async (id: number, body: Record<string, unknown>, okMsg: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/guilds/${guildId}/api-keys/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setKeys((list) => list.map((k) => (k.id === id ? d.item : k)));
      toast.success(okMsg);
      return true;
    } catch (e: any) {
      toast.error(`保存できませんでした: ${e.message}`);
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/guilds/${guildId}/api-keys/${id}`, { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setKeys((list) => list.filter((k) => k.id !== id));
      toast.success('削除しました');
    } catch (e: any) {
      toast.error(`削除できませんでした: ${e.message}`);
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  };

  const startEdit = (k: ApiKey) => {
    setEditingId(k.id);
    setEdit({ name: k.name, memo: k.memo, user_id: k.user_id });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-zinc-400 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" /> 読み込み中...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold">APIキー</h1>
          <p className="text-sm text-zinc-400 mt-1">
            外部のアプリからこのサーバーの「API通知」を受け取るためのキーを発行します。キーはこのサーバーでだけ使えます。
          </p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-zinc-950 font-bold text-sm px-5 py-2.5 transition-colors"
          >
            <Plus className="w-4 h-4" /> APIキーを発行
          </button>
        )}
      </div>

      {issued && (
        <section className="rounded-2xl border border-emerald-600/50 bg-emerald-950/30 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-emerald-200">「{issued.name}」のAPIキーを発行しました</h2>
              <p className="text-xs text-emerald-200/70 mt-1">
                このキーは今だけ表示されます。閉じると二度と表示できないので、必ずコピーして安全な場所に保存してください。
              </p>
            </div>
            <button onClick={() => setIssued(null)} className="text-emerald-300/70 hover:text-white p-1" aria-label="閉じる">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-3 flex flex-col sm:flex-row gap-2">
            <code className="flex-1 min-w-0 break-all rounded-lg bg-zinc-950 border border-emerald-800/60 px-3 py-2.5 text-xs font-mono text-emerald-100 select-all">
              {issued.key}
            </code>
            <button
              onClick={copyKey}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm px-4 py-2.5"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'コピー済み' : 'コピー'}
            </button>
          </div>
        </section>
      )}

      {showForm && (
        <section className="rounded-2xl border border-violet-700/50 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-violet-400" /> 新しいAPIキー
          </h2>
          <div>
            <label className="block text-sm font-semibold mb-1.5">名前 <span className="text-red-400">*</span></label>
            <input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} placeholder="例: スマホ通知アプリ" className={inputCls} />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">メモ</label>
            <textarea
              value={memo}
              maxLength={500}
              rows={3}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="用途や渡した相手など（自由記入）"
              className={`${inputCls} resize-y`}
            />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">APIキーを使う人 <span className="text-red-400">*</span></label>
            <p className="text-xs text-zinc-500 mb-2">
              この人が見られるメッセージだけが通知されます。この人は Discord アクティビティの「API設定」で通知範囲を選べます。
            </p>
            <MemberPicker members={members} value={userId} onChange={setUserId} loading={membersLoading} error={membersError} />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5">有効期限</label>
            <div className="flex flex-wrap items-center gap-2">
              {EXPIRY_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => setDaysText(String(p.days))}
                  className={`rounded-lg px-3 py-1.5 text-sm border transition-colors ${
                    daysText === String(p.days)
                      ? 'bg-violet-500/20 border-violet-500/60 text-violet-100'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <div className="flex items-center gap-2">
                <input
                  value={daysText}
                  onChange={(e) => setDaysText(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  inputMode="numeric"
                  className="w-24 rounded-lg bg-zinc-950 border border-zinc-700 focus:border-violet-500 focus:outline-none px-3 py-1.5 text-[16px] md:text-sm"
                />
                <span className="text-sm text-zinc-400">日</span>
              </div>
            </div>
            <p className={`text-xs mt-1.5 ${daysValid ? 'text-zinc-500' : 'text-red-400'}`}>
              {!daysValid
                ? '0〜3650日の整数で入力してください'
                : days === 0
                  ? '0日 = 無制限（無効化・削除するまで使えます）'
                  : `${new Date(Date.now() + days * 86400000).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })} ごろまで使えます`}
            </p>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => { setShowForm(false); resetForm(); }}
              disabled={creating}
              className="flex-1 sm:flex-none rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-sm font-semibold px-5 py-2.5"
            >
              キャンセル
            </button>
            <button
              onClick={create}
              disabled={creating}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-60 text-zinc-950 font-bold text-sm px-5 py-2.5"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              発行する
            </button>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-300">発行済みのAPIキー（{keys.length}）</h2>
        {keys.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-700 text-center text-sm text-zinc-500 py-10">
            まだAPIキーはありません。「APIキーを発行」から作成してください。
          </div>
        ) : (
          keys.map((k) => {
            const m = memberMap.get(k.user_id);
            const badge = STATUS_BADGE[k.status];
            const busy = busyId === k.id;
            const editing = editingId === k.id;
            return (
              <div key={k.id} className={`rounded-2xl border bg-zinc-900/60 p-4 ${k.status === 'active' ? 'border-zinc-800' : 'border-zinc-800/60 opacity-80'}`}>
                {editing ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">名前</label>
                      <input value={edit.name} maxLength={50} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">メモ</label>
                      <textarea value={edit.memo} maxLength={500} rows={2} onChange={(e) => setEdit({ ...edit, memo: e.target.value })} className={`${inputCls} resize-y`} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">APIキーを使う人</label>
                      <MemberPicker members={members} value={edit.user_id} onChange={(id) => setEdit({ ...edit, user_id: id })} loading={membersLoading} error={membersError} />
                    </div>
                    <p className="text-xs text-zinc-500">有効期限は変更できません。変えたいときは新しく発行し直してください。</p>
                    <div className="flex gap-2">
                      <button onClick={() => setEditingId(null)} className="rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-sm px-4 py-2">キャンセル</button>
                      <button
                        disabled={busy || !edit.name.trim() || !edit.user_id}
                        onClick={async () => { if (await patch(k.id, edit, '保存しました')) setEditingId(null); }}
                        className="inline-flex items-center gap-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-zinc-950 font-bold text-sm px-4 py-2"
                      >
                        {busy && <Loader2 className="w-4 h-4 animate-spin" />} 保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold truncate">{k.name}</span>
                          <span className={`text-[11px] rounded-full px-2 py-0.5 ring-1 ${badge.cls}`}>{badge.label}</span>
                        </div>
                        <code className="text-xs text-zinc-500 font-mono">{k.key_hint}</code>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button onClick={() => startEdit(k)} disabled={busy} title="編集" className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
                          <Pencil className="w-4 h-4" />
                        </button>
                        {k.revoked ? (
                          <button onClick={() => patch(k.id, { revoked: false }, '有効に戻しました')} disabled={busy} title="有効に戻す" className="p-2 rounded-lg text-zinc-400 hover:text-emerald-300 hover:bg-zinc-800">
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        ) : (
                          <button onClick={() => patch(k.id, { revoked: true }, '無効化しました')} disabled={busy} title="無効化" className="p-2 rounded-lg text-zinc-400 hover:text-amber-300 hover:bg-zinc-800">
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                        <button onClick={() => setConfirmDeleteId(k.id)} disabled={busy} title="削除" className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {k.memo && <p className="text-sm text-zinc-300 mt-2 whitespace-pre-wrap break-words">{k.memo}</p>}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mt-3 text-xs text-zinc-400">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-zinc-500 flex-shrink-0">使う人:</span>
                        {m?.avatar_url && <img src={m.avatar_url} alt="" className="w-4 h-4 rounded-full" />}
                        <span className="truncate">{m ? m.display_name : membersLoading ? '…' : `ID ${k.user_id}`}</span>
                      </div>
                      <div><span className="text-zinc-500">有効期限:</span> {k.expires_at ? fmtDate(k.expires_at) : '無制限'}</div>
                      <div><span className="text-zinc-500">最終使用:</span> {k.last_used_at ? fmtDate(k.last_used_at) : 'まだ使われていません'}</div>
                      <div><span className="text-zinc-500">発行:</span> {fmtDate(k.created_at)}{k.created_by ? `（${k.created_by}）` : ''}</div>
                    </div>
                    {confirmDeleteId === k.id && (
                      <div className="mt-3 rounded-lg bg-red-950/40 border border-red-900/60 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                        <p className="text-sm flex-1">「{k.name}」を削除します。このキーを使っているアプリは使えなくなり、元に戻せません。</p>
                        <div className="flex gap-2">
                          <button onClick={() => setConfirmDeleteId(null)} className="rounded-lg bg-zinc-800 border border-zinc-700 text-sm px-3 py-1.5">やめる</button>
                          <button onClick={() => remove(k.id)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-bold px-3 py-1.5">
                            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} 削除する
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
