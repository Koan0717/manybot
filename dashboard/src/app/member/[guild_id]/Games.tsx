'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Bot, Loader2, Search, Swords, Users } from 'lucide-react';
import { getActivityContext } from '@/lib/memberClient';
import BoardGameScreen from './BoardGameScreen';
import { AI_BET_MIN_LEVEL, BoardGameView, GAME_META, GameKey, GamesInfo, LEVELS, Player, api, fmt } from './boardgameShared';
import Poker, { PokerView } from './Poker';

export type { BoardGameView, GamesInfo } from './boardgameShared';

// ---------------- 一覧・新しい対局 ----------------

export default function Games({
  guildId,
  info,
  onChanged,
  openGameId,
  onOpened,
}: {
  guildId: string;
  info: GamesInfo;
  onChanged: () => void;
  openGameId?: string | null;
  onOpened?: () => void;
}) {
  const [game, setGame] = useState<GameKey | 'poker'>(
    info.poker?.active || (!info.games.length && info.poker) ? 'poker' : info.games[0]?.key ?? 'othello'
  );
  // ポーカーの対戦中は他のゲームに切り替えられないようにする
  const [pokerLock, setPokerLock] = useState(false);
  // 開いたときに進行中だった対戦。終わったら、戻ってきたときに古い卓を出さないよう消す
  const [pokerResume, setPokerResume] = useState<PokerView | null>(info.poker?.active ?? null);
  const [pokerBalance, setPokerBalance] = useState(info.poker?.balance ?? 0);
  const onPokerLock = useCallback((locked: boolean) => {
    setPokerLock(locked);
    if (!locked) setPokerResume(null);
  }, []);
  const [mine, setMine] = useState<BoardGameView[]>(info.mine);
  const [open, setOpen] = useState<BoardGameView | null>(null);
  const [level, setLevel] = useState(3);
  const [betText, setBetText] = useState('');
  // 対人戦の賭け金（空欄なら既定の金額）
  const [pvpBetText, setPvpBetText] = useState('');
  const [peers, setPeers] = useState<Player[]>(info.voice_peers ?? []);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ id: string; display_name: string; avatar_url: string; is_bot: boolean }[]>([]);
  const g = info.games.find((x) => x.key === game);
  // 空欄・0 は賭けなし（申し込む人が決め、受ける人も同じ額を賭ける）
  const pvpBet = g?.bet_enabled && pvpBetText !== '' ? Number(pvpBetText) : 0;
  // AI対戦で賭けられるのはレベル4以上。勝つと設定の倍率で戻る
  const aiBetOk = !!g?.bet_enabled && level >= AI_BET_MIN_LEVEL;
  const aiMult = g?.ai_mult?.[String(level)] ?? 2;
  const aiMaxBet = g?.ai_max_bet?.[String(level)] ?? 0;
  // ゲームを切り替えたら賭け金の入力は空に戻す（金額は申し込む人が毎回決める）
  useEffect(() => {
    setBetText('');
    setPvpBetText('');
  }, [g?.key]);

  const reload = useCallback(async () => {
    try {
      const ctx = getActivityContext();
      const data = await api(`/api/member/guilds/${guildId}/boardgames${ctx?.channelId ? `?channel_id=${ctx.channelId}` : ''}`);
      if (data.enabled) {
        setMine(data.mine);
        setPeers(data.voice_peers ?? []);
      }
    } catch {}
  }, [guildId]);

  // 招待から来たとき・お知らせの「参加する」を押したときは、その対局をすぐ開く
  useEffect(() => {
    if (!openGameId) return;
    (async () => {
      try {
        const data = await api(`/api/member/guilds/${guildId}/boardgames/${openGameId}`);
        setOpen(data.game);
      } catch (e: any) {
        toast.error(e.message);
      } finally {
        onOpened?.();
      }
    })();
  }, [openGameId, guildId, onOpened]);

  // 一覧を開いているあいだは招待・相手の手を数秒ごとに確認する
  useEffect(() => {
    if (open) return;
    const timer = setInterval(reload, 6000);
    return () => clearInterval(timer);
  }, [open, reload]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const data = await api(`/api/member/guilds/${guildId}/members?q=${encodeURIComponent(q)}`);
        if (!cancelled) setResults((data.members ?? []).filter((m: any) => !m.is_bot));
      } catch {}
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, guildId]);

  const create = async (body: object) => {
    setBusy(true);
    try {
      const data = await api(`/api/member/guilds/${guildId}/boardgames`, { game, ...body });
      setOpen(data.game);
      onChanged();
      reload();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (open) {
    return (
      <BoardGameScreen
        key={open.id}
        guildId={guildId}
        initial={open}
        onBack={() => {
          setOpen(null);
          reload();
        }}
        onFinished={onChanged}
      />
    );
  }

  const incoming = mine.filter((m) => m.status === 'invited' && m.inviter_id !== (m.you === 1 ? m.first?.id : m.second?.id));
  const others = mine.filter((m) => !incoming.includes(m));
  const describe = (m: BoardGameView) => {
    const opp = m.mode === 'ai' ? `AI Lv${m.ai_level}` : (m.you === 1 ? m.second : m.first)?.name ?? '相手';
    if (m.status === 'invited') return { opp, text: '返事待ち', tone: 'text-zinc-400' };
    if (m.status === 'active') return { opp, text: m.my_turn ? 'あなたの番' : '相手の番', tone: m.my_turn ? 'text-amber-300 font-bold' : 'text-zinc-400' };
    if (m.status === 'finished') return { opp, text: m.winner === 0 ? '引き分け' : m.winner === m.you ? '勝ち' : '負け', tone: m.winner === m.you ? 'text-emerald-300' : 'text-zinc-500' };
    return { opp, text: m.status === 'declined' ? '断られました' : '取り消し', tone: 'text-zinc-500' };
  };

  return (
    <div className="space-y-4">
      {/* 届いた招待 */}
      {incoming.map((m) => (
        <button
          key={m.id}
          onClick={() => setOpen(m)}
          className="w-full text-left bg-amber-950/40 border border-amber-600/60 rounded-2xl p-4 flex items-center gap-3 animate-pulse"
        >
          <span className="text-2xl">{GAME_META[m.game].icon}</span>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold">{(m.you === 1 ? m.second : m.first)?.name} さんから {GAME_META[m.game].label} の申し込み！</div>
            <div className="text-xs text-amber-200/80">タップして受ける・断る</div>
          </div>
        </button>
      ))}

      {/* ゲームを選ぶ */}
      {info.games.length + (info.poker ? 1 : 0) > 1 && (
        <div className={`grid gap-2 ${info.games.length + (info.poker ? 1 : 0) >= 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {info.games.map((x) => (
            <button
              key={x.key}
              onClick={() => !pokerLock && setGame(x.key)}
              className={`rounded-2xl border p-3 flex flex-col items-center gap-1 transition-all bg-gradient-to-br ${
                game === x.key ? `${GAME_META[x.key].color} ring-2 ring-white/40` : 'from-zinc-900 to-zinc-900 border-zinc-800 opacity-70'
              }`}
            >
              <span className="text-3xl leading-none">{GAME_META[x.key].icon}</span>
              <span className="text-sm font-bold">{x.label}</span>
            </button>
          ))}
          {info.poker && (
            <button
              onClick={() => setGame('poker')}
              className={`rounded-2xl border p-3 flex flex-col items-center gap-1 transition-all bg-gradient-to-br ${
                game === 'poker' ? 'from-green-700/40 to-emerald-950/40 border-green-700/60 ring-2 ring-white/40' : 'from-zinc-900 to-zinc-900 border-zinc-800 opacity-70'
              }`}
            >
              <span className="text-3xl leading-none">♠️</span>
              <span className="text-sm font-bold">ポーカー</span>
            </button>
          )}
        </div>
      )}

      {game === 'poker' && info.poker && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
          <Poker
            guildId={guildId}
            info={info.poker.info}
            initial={pokerResume}
            cur={info.currency_name}
            balance={pokerBalance}
            onBalance={setPokerBalance}
            onFinished={onChanged}
            onLock={onPokerLock}
          />
        </div>
      )}

      {g && game !== 'poker' && (
        <>
          {/* AI対戦 */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="font-semibold flex items-center gap-2"><Bot className="w-4 h-4" /> AIと対戦</div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {LEVELS.map((name, i) => (
                <button
                  key={name}
                  onClick={() => setLevel(i + 1)}
                  className={`py-2 rounded-lg text-xs font-bold border ${level === i + 1 ? 'bg-red-600/30 border-red-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-400'}`}
                >
                  Lv{i + 1}
                  <div className="text-[10px] font-normal">{name}</div>
                </button>
              ))}
            </div>
            {aiBetOk && (
              <div className="flex items-center gap-2">
                <input
                  value={betText}
                  onChange={(e) => setBetText(e.target.value.replace(/[^\d]/g, ''))}
                  inputMode="numeric"
                  placeholder={aiMaxBet > 0 ? `賭け金（上限 ${fmt(aiMaxBet)}・空欄で賭けなし）` : '賭け金（空欄・0 で賭けなし）'}
                  className="flex-1 min-w-0 px-3 py-2.5 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-sm"
                />
                <span className="text-xs text-zinc-400">{info.currency_name}</span>
              </div>
            )}
            <button
              onClick={() => create({ action: 'ai', level, bet: aiBetOk && betText ? Number(betText) : 0 })}
              disabled={busy}
              className="w-full py-3 rounded-xl font-bold bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Swords className="w-4 h-4" />} AI対戦を始める
            </button>
            {aiBetOk && aiMaxBet > 0 && Number(betText) > aiMaxBet && (
              <p className="text-[11px] text-red-400 text-center">レベル{level}の賭け金の上限は {fmt(aiMaxBet)} です</p>
            )}
            {aiBetOk && Number(betText) > 0 && (Number(betText) <= aiMaxBet || aiMaxBet === 0) && (
              <p className="text-[11px] text-zinc-500 text-center">
                勝つと {fmt(Math.floor(Number(betText) * aiMult))}（賭け金の{aiMult}倍）、引き分けは返金、負けると没収です
              </p>
            )}
            {g.bet_enabled && !aiBetOk && (
              <p className="text-[11px] text-zinc-500 text-center">
                AI対戦で賭けられるのはレベル{AI_BET_MIN_LEVEL}以上です（Lv4 ×{g.ai_mult?.['4'] ?? 2}・Lv5 ×{g.ai_mult?.['5'] ?? 3}・Lv6 ×{g.ai_mult?.['6'] ?? 5}）
              </p>
            )}
          </div>

          {/* 対人戦 */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="font-semibold flex items-center gap-2"><Users className="w-4 h-4" /> メンバーと対戦</div>
            {g.bet_enabled && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-400 flex-shrink-0">賭け金（各自）</span>
                <input
                  value={pvpBetText}
                  onChange={(e) => setPvpBetText(e.target.value.replace(/[^\d]/g, ''))}
                  inputMode="numeric"
                  placeholder="金額を入力（空欄・0 で賭けなし）"
                  className="flex-1 min-w-0 px-3 py-2 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-sm"
                />
                <span className="text-xs text-zinc-400">{info.currency_name}</span>
              </div>
            )}
            {/* 同じ通話にいる人（アクティビティを通話で開いているとき） */}
            {peers.length > 0 && (
              <div className="bg-indigo-950/40 border border-indigo-700/60 rounded-xl p-3 space-y-2">
                <div className="font-semibold text-sm">🎧 この通話にいる人と対戦</div>
                {peers.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 bg-zinc-900/60 rounded-xl px-3 py-2">
                    {p.avatar_url ? <img src={p.avatar_url} alt="" className="w-7 h-7 rounded-full" /> : <span className="w-7 h-7 rounded-full bg-zinc-700" />}
                    <span className="flex-1 min-w-0 truncate text-sm">{p.name}</span>
                    <button
                      onClick={() => create({ action: 'invite', opponent_id: p.id, bet: pvpBet })}
                      disabled={busy}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-bold"
                    >
                      {GAME_META[game].label}を申し込む
                    </button>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-400">相手がこの通話でアクティビティを開いていれば、すぐ「参加する」のお知らせが出ます。</p>
              </div>
            )}

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="名前で検索して申し込む"
                className="w-full pl-9 pr-3 py-2.5 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-sm"
              />
            </div>
            {results.map((m) => (
              <div key={m.id} className="flex items-center gap-2 bg-zinc-800/50 rounded-xl px-3 py-2">
                <img src={m.avatar_url} alt="" className="w-7 h-7 rounded-full" />
                <span className="flex-1 min-w-0 truncate text-sm">{m.display_name}</span>
                <button
                  onClick={() => {
                    setQuery('');
                    create({ action: 'invite', opponent_id: m.id, bet: pvpBet });
                  }}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
                >
                  申し込む
                </button>
              </div>
            ))}
            <p className="text-[11px] text-zinc-500">
              相手にはDiscordのDMでお知らせが届きます。先手はランダムで決まります。{pvpBet > 0 ? `賭け金は各自 ${fmt(pvpBet)} ${info.currency_name}（相手も同じ額を賭けます。勝った人が ${fmt(pvpBet * 2)} を受け取ります）。` : ''}
            </p>
          </div>
        </>
      )}

      {/* 自分の対局 */}
      {others.length > 0 && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
          <div className="font-semibold mb-2">📋 あなたの対局</div>
          <div className="space-y-1.5">
            {others.map((m) => {
              const d = describe(m);
              return (
                <button key={m.id} onClick={() => setOpen(m)} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-zinc-800/50 hover:bg-zinc-800 text-left">
                  <span className="text-xl w-7 text-center">{GAME_META[m.game].icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">vs {d.opp}</div>
                    <div className="text-[11px] text-zinc-500">{GAME_META[m.game].label}{m.bet ? ` ・ 賭け ${fmt(m.bet)}` : ''}</div>
                  </div>
                  <span className={`text-xs ${d.tone}`}>{d.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
