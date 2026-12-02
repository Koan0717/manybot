'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowDownLeft, ArrowUpRight, History, Loader2, Search, Send, X } from 'lucide-react';
import { isDiscordActivity, memberFetch } from '@/lib/memberClient';
import { fmt, type Profile } from './profile';

interface TransferRecord {
  id: string;
  direction: 'sent' | 'received';
  counterpart: { id: string; display_name: string };
  amount: number;
  source: string;
  created_at: string;
}
interface Candidate { id: string; display_name: string; username: string; avatar_url: string; is_bot: boolean }

const BotBadge = () => (
  <span className="text-[10px] font-bold bg-[#5865F2] text-white rounded px-1.5 py-0.5 flex-shrink-0">BOT</span>
);

const SOURCE_LABEL: Record<string, string> = { pay: '/pay', activity: 'アクティビティ', web: 'Web', minecraft: 'マイクラ' };
/** 対局の賭けの精算（負けた人 → 勝った人）として記録された送金 */
const GAME_LABEL: Record<string, string> = { othello: 'オセロ', chess: 'チェス', shogi: '将棋' };

/** 自分が関わった送金の直近20件。reloadKey が変わるたび（送金した直後など）に取り直す */
function TransferHistory({ guildId, currency, reloadKey }: { guildId: string; currency: string; reloadKey: number }) {
  const [items, setItems] = useState<TransferRecord[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/transfers`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setError(data.error || '送金履歴を取得できませんでした');
        else {
          setError('');
          setItems(data.transfers ?? []);
        }
      } catch {
        if (!cancelled) setError('サーバーに接続できませんでした');
      }
    })();
    return () => { cancelled = true; };
  }, [guildId, reloadKey]);

  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5">
      <div className="flex items-center gap-2 text-sm text-zinc-400 mb-3">
        <History className="w-4 h-4" /> 直近の送金（20件）
      </div>
      {error ? (
        <p className="text-sm text-red-400">{error}</p>
      ) : items === null ? (
        <div className="py-4 flex justify-center text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-500">まだ送金の記録はありません</p>
      ) : (
        <ul className="divide-y divide-zinc-800">
          {items.map((t) => {
            const sent = t.direction === 'sent';
            const game = GAME_LABEL[t.source];
            return (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <span
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    sent ? 'bg-red-950/60 text-red-400' : 'bg-emerald-950/60 text-emerald-400'
                  }`}
                >
                  {sent ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm truncate">
                    <span className="font-semibold">{t.counterpart.display_name}</span>
                    <span className="text-zinc-500">
                      {game ? (sent ? ' に支払い' : ' から受け取り') : sent ? ' へ送金' : ' から受け取り'}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-500">
                    {new Date(t.created_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    {' ・ '}
                    {game ? `${game}の対局で${sent ? '負け' : '勝ち'}` : SOURCE_LABEL[t.source] ?? t.source}
                  </div>
                </div>
                <div className={`text-sm font-bold whitespace-nowrap ${sent ? 'text-red-400' : 'text-emerald-400'}`}>
                  {sent ? '−' : '+'}{fmt(t.amount)} <span className="text-xs font-normal text-zinc-500">{currency}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function TransferPanel({
  guildId,
  profile,
  onBalanceChange,
}: {
  guildId: string;
  profile: Profile;
  onBalanceChange: (balance: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [recipient, setRecipient] = useState<Candidate | null>(null);
  const [amountText, setAmountText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const currency = profile.currency_name;
  const amount = Number(amountText);
  const amountValid = Number.isInteger(amount) && amount >= 1 && amount <= profile.stats.balance;

  useEffect(() => {
    const q = query.trim();
    if (!q || recipient) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/members?q=${encodeURIComponent(q)}`);
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setResults(res.ok ? data.members ?? [] : []);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, recipient, guildId]);

  const send = async () => {
    if (!recipient || !amountValid) return;
    setSending(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: recipient.id, amount, via: isDiscordActivity() ? 'activity' : 'web' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || '送金に失敗しました');
        return;
      }
      toast.success(`${data.to.display_name} に ${fmt(data.amount)} ${data.currency_name} を送金しました`);
      onBalanceChange(data.balance);
      setHistoryKey((k) => k + 1);
      setRecipient(null);
      setAmountText('');
      setQuery('');
    } finally {
      setSending(false);
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5">
        <div className="text-sm text-zinc-500">送金できる残高</div>
        <div className="text-3xl font-bold mt-1">
          {fmt(profile.stats.balance)} <span className="text-base font-normal text-zinc-400">{currency}</span>
        </div>
      </div>

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <div>
          <label className="block text-sm text-zinc-400 mb-2">送金先</label>
          {recipient ? (
            <div className="flex items-center gap-3 bg-zinc-800/60 border border-zinc-700 rounded-xl p-3">
              <img src={recipient.avatar_url} alt="" className="w-9 h-9 rounded-full" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold truncate flex items-center gap-2">
                  <span className="truncate">{recipient.display_name}</span>
                  {recipient.is_bot && <BotBadge />}
                </div>
                <div className="text-xs text-zinc-500 truncate">@{recipient.username}</div>
              </div>
              <button
                onClick={() => { setRecipient(null); setConfirming(false); }}
                className="text-zinc-500 hover:text-white p-1"
                aria-label="送金先を変更"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ユーザー名で検索"
                className="w-full pl-9 pr-3 py-3 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-red-500/50"
              />
              {(searching || results.length > 0 || query.trim()) && (
                <div className="mt-2 bg-zinc-800/60 border border-zinc-700/60 rounded-xl overflow-hidden">
                  {searching ? (
                    <div className="p-3 text-sm text-zinc-500 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> 検索中...
                    </div>
                  ) : results.length === 0 ? (
                    <div className="p-3 text-sm text-zinc-500">該当するメンバーがいません</div>
                  ) : (
                    results.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setRecipient(c)}
                        className="w-full flex items-center gap-3 p-3 text-left hover:bg-zinc-700/50 transition-colors"
                      >
                        <img src={c.avatar_url} alt="" className="w-8 h-8 rounded-full" />
                        <span className="font-medium truncate">{c.display_name}</span>
                        {c.is_bot && <BotBadge />}
                        <span className="text-xs text-zinc-500 truncate">@{c.username}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
          {!profile.allow_bot_transfer && (
            <p className="text-xs text-zinc-500 mt-2">このサーバーではBotへの送金はできません。</p>
          )}
        </div>

        <div>
          <label className="block text-sm text-zinc-400 mb-2">金額</label>
          <div className="flex items-center gap-2">
            <input
              value={amountText}
              onChange={(e) => { setAmountText(e.target.value.replace(/[^\d]/g, '')); setConfirming(false); }}
              inputMode="numeric"
              placeholder="0"
              className="flex-1 px-3 py-3 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-red-500/50"
            />
            <span className="text-zinc-400 text-sm">{currency}</span>
          </div>
          {amountText && !amountValid && (
            <p className="text-xs text-red-400 mt-1.5">
              1〜{fmt(profile.stats.balance)} の整数で入力してください
            </p>
          )}
        </div>

        {confirming && recipient ? (
          <div className="bg-red-950/30 border border-red-900/50 rounded-xl p-4 space-y-3">
            <p className="text-sm">
              <b>{recipient.display_name}</b> に <b>{fmt(amount)} {currency}</b> を送金します。よろしいですか？
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirming(false)}
                disabled={sending}
                className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg text-sm font-semibold"
              >
                キャンセル
              </button>
              <button
                onClick={send}
                disabled={sending}
                className="flex-1 py-2.5 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:opacity-60 rounded-lg text-sm font-semibold flex items-center justify-center gap-2"
              >
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                送金する
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            disabled={!recipient || !amountValid}
            className="w-full py-3 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:from-zinc-700 disabled:to-zinc-700 disabled:text-zinc-500 disabled:cursor-not-allowed rounded-xl font-semibold flex items-center justify-center gap-2 transition-all"
          >
            <Send className="w-4 h-4" /> 確認へ進む
          </button>
        )}
      </div>

      <TransferHistory guildId={guildId} currency={currency} reloadKey={historyKey} />
    </div>
  );
}
