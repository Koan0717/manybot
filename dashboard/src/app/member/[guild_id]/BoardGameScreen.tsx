import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Flag, Loader2 } from 'lucide-react';
import { ChessBoardView, OthelloBoardView, ShogiBoardView } from './Boards';
import { BoardGameView, GAME_META, LEVELS, api, fmt } from './boardgameShared';
import { previewBoardMove } from '@/lib/boardgames/preview';

// ---------------- 対局画面 ----------------

export default function GameScreen({ guildId, initial, onBack, onFinished }: { guildId: string; initial: BoardGameView; onBack: () => void; onFinished: () => void }) {
  const [g, setG] = useState<BoardGameView>(initial);
  const [sending, setSending] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const finishedRef = useRef(initial.status === 'finished');
  const meta = GAME_META[g.game];
  const base = `/api/member/guilds/${guildId}/boardgames/${g.id}`;

  const update = useCallback(
    (next: BoardGameView) => {
      setG(next);
      if (next.status === 'finished' && !finishedRef.current) {
        finishedRef.current = true;
        onFinished();
      }
    },
    [onFinished]
  );

  // 相手の番・招待中は数秒ごとに最新を取りに行く（自分の手の送信中は楽観的更新を上書きしないよう止める）
  const waiting = !sending && ((g.status === 'active' && !g.my_turn) || g.status === 'invited');
  useEffect(() => {
    if (!waiting) return;
    const poll = async () => {
      try {
        const data = await api(base);
        update(data.game);
      } catch {}
    };
    const timer = setInterval(poll, 2500);
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [waiting, base, update]);

  const act = async (body: { action: string; move?: string }) => {
    const prev = g;
    if (body.action === 'move' && typeof body.move === 'string') {
      const optimistic = previewBoardMove(g, body.move);
      if (optimistic) setG(optimistic);
    }
    setSending(true);
    try {
      const data = await api(base, body);
      update(data.game);
    } catch (e: any) {
      setG(prev);
      toast.error(e.message);
      try {
        update((await api(base)).game);
      } catch {}
    } finally {
      setSending(false);
    }
  };

  const boardProps = {
    state: g.state,
    you: g.you,
    legal: g.legal,
    lastMove: g.last_move,
    disabled: sending || !g.my_turn,
    onMove: (move: string) => act({ action: 'move', move }),
  };
  const opponent = g.you === 1 ? g.second : g.first;
  const oppName = g.mode === 'ai' ? `🤖 AI（Lv${g.ai_level}: ${LEVELS[g.ai_level - 1]}）` : opponent?.name ?? '相手';
  const PlayerBar = ({ side, name, avatar }: { side: 1 | 2; name: string; avatar?: string }) => {
    const turnNow = g.status === 'active' && g.turn === side;
    return (
      <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-all ${turnNow ? 'border-amber-400/80 bg-amber-400/10 shadow-[0_0_12px_rgba(251,191,36,0.3)]' : 'border-zinc-800 bg-zinc-900/60'}`}>
        {avatar ? (
          <img src={avatar} alt="" className="w-7 h-7 rounded-full" />
        ) : (
          <span className="w-7 h-7 rounded-full bg-zinc-700 flex items-center justify-center text-xs">{g.mode === 'ai' && side === 2 ? '🤖' : '👤'}</span>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[10px] text-zinc-400">{meta.sides[side - 1]}</div>
          <div className="text-sm font-bold truncate">{name}</div>
        </div>
        {turnNow && <span className="text-[10px] font-bold text-amber-300 flex items-center gap-1">{sending && g.mode === 'ai' ? <Loader2 className="w-3 h-3 animate-spin" /> : '●'} 手番</span>}
      </div>
    );
  };
  const mySide = (g.you || 1) as 1 | 2;
  const oppSide = (3 - mySide) as 1 | 2;
  const resultText =
    g.status === 'finished'
      ? g.winner === 0
        ? '🤝 引き分け'
        : g.winner === g.you
          ? '🏆 あなたの勝ち！'
          : g.mode === 'ai'
            ? '🤖 AIの勝ち…'
            : `💀 ${oppName} の勝ち`
      : null;

  return (
    <div className="space-y-3">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-zinc-400 hover:text-white">
        <ArrowLeft className="w-4 h-4" /> ゲーム一覧へ
      </button>
      <div className="flex items-center justify-between">
        <div className="font-bold text-lg">{meta.icon} {meta.label}{g.mode === 'ai' ? ' AI対戦' : ' 対局'}</div>
        {g.bet > 0 && <div className="text-xs text-amber-300">💰 賭け金 {fmt(g.bet)}</div>}
      </div>

      {g.status === 'invited' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 text-center space-y-3">
          {g.inviter_id === (g.you === 1 ? g.first?.id : g.second?.id) ? (
            <>
              <div className="text-sm">{oppName} さんの返事を待っています…</div>
              <Loader2 className="w-5 h-5 animate-spin mx-auto text-zinc-500" />
              <button onClick={() => act({ action: 'cancel' })} disabled={sending} className="px-4 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-sm">
                申し込みを取り消す
              </button>
            </>
          ) : (
            <>
              <div className="text-sm">
                <b>{oppName}</b> さんから対局の申し込みです
                {g.bet > 0 && (
                  <div className="mt-2 text-amber-300 font-bold">💰 賭け金 {fmt(g.bet)}（あなたも同じ額を賭けます。勝つと {fmt(g.bet * 2)}）</div>
                )}
              </div>
              <div className="flex gap-2 justify-center">
                <button onClick={() => act({ action: 'accept' })} disabled={sending} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold">
                  受ける
                </button>
                <button onClick={() => act({ action: 'decline' })} disabled={sending} className="px-5 py-2.5 rounded-xl bg-zinc-800 border border-zinc-700">
                  断る
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {(g.status === 'active' || g.status === 'finished') && (
        <>
          <PlayerBar side={oppSide} name={oppName} avatar={g.mode === 'ai' ? undefined : opponent?.avatar_url} />
          <div className="relative">
            {g.game === 'othello' && <OthelloBoardView {...boardProps} />}
            {g.game === 'chess' && <ChessBoardView {...boardProps} />}
            {g.game === 'shogi' && <ShogiBoardView {...boardProps} />}
            {resultText && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="px-6 py-3 rounded-2xl bg-black/75 border border-amber-400/60 text-center" style={{ animation: 'hl-banner 0.4s ease-out' }}>
                  <div className="text-2xl font-black">{resultText}</div>
                  <div className="text-xs text-zinc-300 mt-1">{g.reason}</div>
                  {g.settlement && g.settlement.bet > 0 && (
                    <div className="mt-2 pt-2 border-t border-white/10 text-sm space-y-0.5">
                      {g.settlement.payout > g.settlement.bet ? (
                        <div>
                          💰 元金 <b>{fmt(g.settlement.bet)}</b> → <b className="text-amber-300">{fmt(g.settlement.payout)}</b>
                          <span className="text-emerald-300 font-bold ml-1">（+{fmt(g.settlement.payout - g.settlement.bet)}）</span>
                        </div>
                      ) : g.settlement.payout === g.settlement.bet ? (
                        <div>💰 元金 <b>{fmt(g.settlement.bet)}</b> は返金されました</div>
                      ) : (
                        <div>💸 元金 <b>{fmt(g.settlement.bet)}</b> → <b className="text-red-400">0</b><span className="text-red-400 ml-1">（-{fmt(g.settlement.bet)}）</span></div>
                      )}
                      <div className="text-xs text-zinc-400">所持金: {fmt(g.settlement.balance)}</div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <PlayerBar side={mySide} name={(g.you === 1 ? g.first : g.second)?.name ?? 'あなた'} avatar={(g.you === 1 ? g.first : g.second)?.avatar_url} />
          <style>{`@keyframes hl-banner { 0% { transform: scale(0.5); opacity: 0; } 60% { transform: scale(1.08); opacity: 1; } 100% { transform: scale(1); } }`}</style>
          {g.status === 'active' && (
            <div className="text-center text-sm min-h-[1.5rem]">
              {g.my_turn ? (
                <span className="font-bold text-amber-300">あなたの番です{g.game !== 'othello' ? '（駒をタップ → 移動先をタップ）' : ''}</span>
              ) : (
                <span className="text-zinc-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> {g.mode === 'ai' ? 'AIが考えています…' : `${oppName} さんの番です`}
                </span>
              )}
            </div>
          )}
          {g.notes.length > 0 && <div className="text-xs text-center text-sky-300">{g.notes.join(' / ')}</div>}
          {g.history.length > 0 && (
            <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 text-xs text-zinc-300 max-h-28 overflow-y-auto">
              {g.history.map((t, i) => (
                <span key={i} className="inline-block mr-2">
                  <span className="text-zinc-500">{i + 1}.</span>
                  {t}
                </span>
              ))}
            </div>
          )}
          {g.status === 'active' &&
            (confirmResign ? (
              <div className="flex gap-2">
                <button onClick={() => { setConfirmResign(false); act({ action: 'resign' }); }} className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 font-bold text-sm">
                  本当に投了する
                </button>
                <button onClick={() => setConfirmResign(false)} className="flex-1 py-2.5 rounded-xl bg-zinc-800 border border-zinc-700 text-sm">
                  やめる
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmResign(true)} disabled={sending} className="w-full py-2.5 rounded-xl bg-zinc-800 border border-zinc-700 text-sm text-zinc-300 flex items-center justify-center gap-2">
                <Flag className="w-4 h-4" /> 投了する
              </button>
            ))}
        </>
      )}
    </div>
  );
}
