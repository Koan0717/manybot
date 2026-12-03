'use client';

import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { memberFetch } from '@/lib/memberClient';
import { RouletteWheelHandle } from './RouletteWheel';
import { RaceData } from './HorseRace';
import HighLow, { HlResponse, HlView } from './HighLow';
import { ResultBox, StatsCard } from './CasinoParts';
import { BetInput, BlackjackPanel, CasinoStatusBar, ChinchiroPanel, CoinflipPanel, HorsePanel, RoulettePanel, SlotPanel } from './CasinoGames';
import { fmt, GAME_ICON, sleep, type BjView, type CasinoInfo, type GameKey, type GameStat, type Outcome } from './casinoTypes';

export type { CasinoInfo } from './casinoTypes';

export default function Casino({
  guildId,
  info,
  onPlayed,
}: {
  guildId: string;
  info: CasinoInfo;
  onPlayed: (next: { balance: number; plays_today?: number; bet_delta?: number }) => void;
}) {
  const [game, setGame] = useState<GameKey>(info.active_blackjack ? 'blackjack' : info.active_highlow ? 'highlow' : info.games[0].key);
  const [betText, setBetText] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // ゲームごとの表示状態
  const [coin, setCoin] = useState<{ side: string; spinning: boolean } | null>(null);
  const [reels, setReels] = useState<string[]>(['🍒', '🍋', '🔔']);
  const [rouletteType, setRouletteType] = useState<string>('red');
  const [rouletteNumber, setRouletteNumber] = useState('7');
  const [rouletteShown, setRouletteShown] = useState<number | null>(null);
  const wheelRef = useRef<RouletteWheelHandle>(null);
  const [bj, setBj] = useState<BjView | null>(info.active_blackjack);
  const [hl, setHl] = useState<HlView | null>(info.active_highlow ?? null);
  const [chin, setChin] = useState<any>(null);
  const [chinShown, setChinShown] = useState({ player: 0, npc: 0 });
  // お椀に今見せている出目（転がっている最中は rolling）
  const [bowl, setBowl] = useState<{ caption: string; dice: number[] | null; rolling: boolean; hand: string | null }>({
    caption: 'サイコロを振ってください',
    dice: null,
    rolling: false,
    hand: null,
  });
  const [horseNum, setHorseNum] = useState(1);
  const [horseType, setHorseType] = useState<'tan' | 'fuku'>('tan');
  const [race, setRace] = useState<{ id: number; data: RaceData; horse: number; win: boolean } | null>(null);
  const raceDone = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // 戦績（遊ぶたびに取り直す）。ギャンブル設定で戦績表示がOFFのゲームは返ってこない
  const [stats, setStats] = useState<Partial<Record<GameKey, GameStat>>>({});
  const [statsKey, setStatsKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/casino/stats`);
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setStats(data.stats ?? {});
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [guildId, statsKey]);

  const cur = info.currency_name;
  const { balance, plays_today, bet_today } = info.status;
  const { max_bet, max_plays, daily_limit, tax_rate } = info.limits;
  const bet = Number(betText);
  const maxAllowed = Math.min(max_bet, balance, daily_limit > 0 ? Math.max(0, daily_limit - bet_today) : Infinity);
  const betValid = Number.isInteger(bet) && bet >= 1 && bet <= maxAllowed;
  const playsLeft = max_plays > 0 ? Math.max(0, max_plays - plays_today) : null;
  const canPlay = betValid && playsLeft !== 0;
  const taxNote = (tax: number | undefined) => (tax ? `\n※ カジノ手数料 ${(tax_rate * 100).toFixed(1)}% として ${fmt(tax)} ${cur} が引かれました` : '');

  const switchGame = (g: GameKey) => {
    if (busy || (bj && !bj.finished) || (hl && !hl.finished)) return;
    setGame(g);
    setOutcome(null);
  };

  /** POST して結果を返す。エラーはトーストで出して null */
  const post = async (path: GameKey, body: object): Promise<any | null> => {
    const res = await memberFetch(`/api/member/guilds/${guildId}/casino/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      toast.error(data.error || 'ゲームを開始できませんでした');
      return null;
    }
    return data;
  };

  const played = (data: any, betAmount: number) => {
    onPlayed({ balance: data.balance, plays_today: data.playNumber, bet_delta: betAmount });
    setStatsKey((k) => k + 1);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setOutcome(null);
    try {
      await fn();
    } catch {
      toast.error('サーバーに接続できませんでした');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // ---------- 各ゲーム ----------

  const playCoinflip = (choice: 'heads' | 'tails') =>
    run(async () => {
      setCoin({ side: '', spinning: true });
      const [data] = await Promise.all([post('coinflip', { bet, choice }), sleep(900)]);
      if (!data) return setCoin(null);
      setCoin({ side: data.result === 'heads' ? '表' : '裏', spinning: false });
      played(data, data.bet);
      setOutcome(
        data.win
          ? { tone: 'win', title: `🏆 当たり！ +${fmt(data.payout)} ${cur}`, detail: `結果: ${data.result === 'heads' ? '表' : '裏'}${taxNote(data.tax)}` }
          : { tone: 'lose', title: `💀 外れ… ${fmt(data.bet)} ${cur} 没収`, detail: `結果: ${data.result === 'heads' ? '表' : '裏'}` }
      );
    });

  const playSlot = () =>
    run(async () => {
      const symbols = ['🍒', '🍋', '🍉', '🔔', '⭐', '7️⃣', '💎', '🍀'];
      let spinning = true;
      const spin = (async () => {
        while (spinning && alive.current) {
          setReels([0, 1, 2].map(() => symbols[Math.floor(Math.random() * symbols.length)]));
          await sleep(80);
        }
      })();
      const [data] = await Promise.all([post('slot', { bet }), sleep(1200)]);
      spinning = false;
      await spin;
      if (!data) return;
      setReels(data.reels);
      played(data, data.bet);
      setOutcome(
        data.win
          ? { tone: 'win', title: `🏆 当たり！ +${fmt(data.payout)} ${cur}`, detail: `倍率 ${data.mul}倍${taxNote(data.tax)}` }
          : { tone: 'lose', title: `💀 ハズレ… ${fmt(data.bet)} ${cur} 没収`, detail: '' }
      );
    });

  const playRoulette = () =>
    run(async () => {
      const body: any = { bet, bet_type: rouletteType };
      if (rouletteType === 'number') body.number = Number(rouletteNumber);
      setRouletteShown(null);
      // 結果を待つあいだ盤を回し、届いたらその数字で止まるように減速させる
      wheelRef.current?.startSpin();
      const data = await post('roulette', body);
      if (!data) {
        wheelRef.current?.stop();
        return;
      }
      await wheelRef.current?.spinTo(data.number);
      if (!alive.current) return;
      setRouletteShown(data.number);
      played(data, data.bet);
      setOutcome(
        data.win
          ? { tone: 'win', title: `🏆 的中！ +${fmt(data.payout)} ${cur}`, detail: `倍率 ${data.mul}倍${taxNote(data.tax)}` }
          : { tone: 'lose', title: `💀 ハズレ… ${fmt(data.bet)} ${cur} 没収`, detail: '' }
      );
    });

  const bjResult = (data: any) => {
    const map: Record<string, Outcome> = {
      bj: { tone: 'win', title: `🃏 ブラックジャック！ +${fmt(data.payout)} ${cur}`, detail: taxNote(data.tax).trim() },
      push: { tone: 'draw', title: '🤝 引き分け（双方ブラックジャック）', detail: `${fmt(data.bet)} ${cur} が戻りました` },
      bust: { tone: 'lose', title: '💀 バスト！', detail: `手札が21を超えました。${fmt(data.bet)} ${cur} 没収` },
      win: { tone: 'win', title: `🏆 勝ち！ +${fmt(data.payout)} ${cur}`, detail: `ディーラーを上回りました${taxNote(data.tax)}` },
      dealer_bust: { tone: 'win', title: `🏆 勝ち！ +${fmt(data.payout)} ${cur}`, detail: `ディーラーがバストしました${taxNote(data.tax)}` },
      lose: { tone: 'lose', title: '💀 負け…', detail: `${fmt(data.bet)} ${cur} 没収` },
      draw: { tone: 'draw', title: '🤝 引き分け', detail: `${fmt(data.bet)} ${cur} が戻りました` },
    };
    setOutcome(map[data.outcome] ?? null);
  };

  const bjAction = (action: 'start' | 'hit' | 'stand') =>
    run(async () => {
      const data = await post('blackjack', action === 'start' ? { action, bet } : { action, id: bj?.id });
      if (!data) {
        if (action !== 'start') setBj(null);
        return;
      }
      setBj(data);
      if (action === 'start' && !data.resumed) played(data, data.bet);
      else onPlayed({ balance: data.balance });
      if (data.resumed) toast('進行中のゲームの続きです');
      if (data.finished) {
        bjResult(data);
        setStatsKey((k) => k + 1);
      }
    });

  // High & Low（めくる・受け取るのアニメーションは HighLow.tsx）
  const hlStart = () =>
    run(async () => {
      const data: HlResponse | null = await post('highlow', { action: 'start', bet });
      if (!data) return;
      setHl(data);
      if (!data.resumed) played(data, data.bet);
      else {
        onPlayed({ balance: data.balance });
        toast('進行中のゲームの続きです');
      }
    });

  const hlAction = async (action: 'guess' | 'cashout', guess?: 'high' | 'low'): Promise<HlResponse | null> => {
    setOutcome(null);
    try {
      const data: HlResponse | null = await post('highlow', { action, guess, id: hl?.id });
      if (!data) {
        setHl(null);
        return null;
      }
      onPlayed({ balance: data.balance });
      return data;
    } catch {
      toast.error('サーバーに接続できませんでした');
      return null;
    }
  };

  const hlFinished = (data: HlResponse) => {
    setHl(data);
    setStatsKey((k) => k + 1);
    const r = data.result;
    if (!r) return;
    if (r.isWin) {
      setOutcome({
        tone: 'win',
        title: `🎉 ${data.streak}連勝で受け取り！ +${fmt(r.payout - data.bet)} ${cur}`,
        detail: `${fmt(r.payout)} ${cur} を受け取りました${r.reason === 'max' ? '（最大連勝達成）' : ''}${taxNote(r.tax)}`,
      });
    } else if (r.isDraw) {
      setOutcome({ tone: 'draw', title: '🤝 引き分け', detail: `${fmt(r.payout)} ${cur} が戻りました` });
    } else {
      setOutcome({ tone: 'lose', title: `💀 ハズレ… ${fmt(data.bet)} ${cur} 没収`, detail: data.streak > 0 ? `${data.streak}連勝で止まりました` : '' });
    }
  };

  const playChinchiro = () =>
    run(async () => {
      const data = await post('chinchiro', { bet });
      if (!data) return;
      setChin(data);
      setChinShown({ player: 0, npc: 0 });
      setBowl({ caption: '👤 あなたの番（1回目）', dice: null, rolling: false, hand: null });
    });

  /** お椀でサイコロを転がし、決まった出目で止める */
  const rollBowl = async (caption: string, roll: { dice: number[]; name: string }) => {
    setBowl({ caption, dice: roll.dice, rolling: true, hand: null });
    await sleep(1200);
    if (!alive.current) return false;
    setBowl({ caption, dice: roll.dice, rolling: false, hand: roll.name });
    await sleep(700);
    return alive.current;
  };

  /** プレイヤーの出目を1回ずつ見せる。役が決まったらBotの番を自動で見せて結果を出す */
  const rollChinchiro = async () => {
    if (!chin || busy) return;
    setBusy(true);
    const shown = chinShown.player + 1;
    if (!(await rollBowl(`👤 あなたの番（${shown}回目）`, chin.player[shown - 1]))) return;
    setChinShown({ player: shown, npc: 0 });
    if (shown >= chin.player.length) {
      for (let i = 1; i <= chin.npc.length; i++) {
        await sleep(400);
        if (!(await rollBowl(`🤖 Botの番（${i}回目）`, chin.npc[i - 1]))) return;
        setChinShown({ player: shown, npc: i });
      }
      await sleep(300);
      played(chin, chin.bet);
      const vs = `あなた: ${chin.playerHand.name} ／ Bot: ${chin.npcHand.name}`;
      setOutcome(
        chin.status === 'player_win'
          ? { tone: 'win', title: `🏆 勝ち！ +${fmt(chin.winAmount)} ${cur}`, detail: `${vs}${taxNote(chin.tax)}` }
          : chin.status === 'draw'
            ? { tone: 'draw', title: '🤝 引き分け', detail: `${vs}\n${fmt(chin.bet)} ${cur} が戻りました` }
            : { tone: 'lose', title: `💀 負け… ${fmt(chin.loss)} ${cur} 没収`, detail: vs }
      );
    } else {
      setBowl((b) => ({ ...b, caption: `👤 あなたの番（${shown + 1}回目）` }));
    }
    if (alive.current) setBusy(false);
  };
  const chinDone = chin && chinShown.player >= chin.player.length && chinShown.npc >= chin.npc.length;

  const playHorse = () =>
    run(async () => {
      const data = await post('horse', { bet, horse: horseNum, bet_type: horseType });
      if (!data) return;
      await new Promise<void>((resolve) => {
        raceDone.current = resolve;
        setRace({ id: Date.now(), data, horse: horseNum, win: !!data.win });
      });
      raceDone.current = null;
      if (!alive.current) return;
      played(data, data.bet);
      const h = info.horses.find((x) => x.num === horseNum)!;
      setOutcome(
        data.win
          ? { tone: 'win', title: `🎉 的中！ +${fmt(data.payout)} ${cur}`, detail: `${h.name} は ${data.rank}着（倍率 ${data.mul}倍）${taxNote(data.tax)}` }
          : { tone: 'lose', title: `💀 不的中… ${fmt(data.bet)} ${cur} 没収`, detail: `${h.name} は ${data.rank}着でした` }
      );
    });

  // ---------- 画面 ----------

  const inGame =
    (bj && !bj.finished && game === 'blackjack') || (chin && !chinDone && game === 'chinchiro') || (hl && !hl.finished && game === 'highlow');
  const m = info.multipliers;

  return (
    <div className="space-y-4">
      <CasinoStatusBar status={info.status} limits={info.limits} />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {info.games.map((g) => (
          <button
            key={g.key}
            onClick={() => switchGame(g.key)}
            className={`flex-shrink-0 px-3 py-2 rounded-xl text-sm font-semibold border transition-all ${
              game === g.key ? 'bg-red-600/20 border-red-700/60 text-white' : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            {GAME_ICON[g.key]} {g.label}
          </button>
        ))}
      </div>

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
        {!inGame && (
          <BetInput
            betText={betText}
            setBetText={setBetText}
            cur={cur}
            max_bet={max_bet}
            maxAllowed={maxAllowed}
            betValid={betValid}
            playsLeft={playsLeft}
          />
        )}

        {game === 'coinflip' && <CoinflipPanel coin={coin} m={m} busy={busy} canPlay={canPlay} playCoinflip={playCoinflip} />}

        {game === 'slot' && <SlotPanel reels={reels} m={m} busy={busy} canPlay={canPlay} playSlot={playSlot} />}

        {game === 'roulette' && (
          <RoulettePanel
            wheelRef={wheelRef}
            rouletteShown={rouletteShown}
            m={m}
            rouletteType={rouletteType}
            setRouletteType={setRouletteType}
            rouletteNumber={rouletteNumber}
            setRouletteNumber={setRouletteNumber}
            busy={busy}
            canPlay={canPlay}
            playRoulette={playRoulette}
          />
        )}

        {game === 'blackjack' && <BlackjackPanel bj={bj} setBj={setBj} cur={cur} m={m} busy={busy} canPlay={canPlay} bjAction={bjAction} />}

        {game === 'chinchiro' && (
          <ChinchiroPanel
            chin={chin}
            bowl={bowl}
            chinShown={chinShown}
            chinDone={!!chinDone}
            busy={busy}
            canPlay={canPlay}
            rollChinchiro={rollChinchiro}
            playChinchiro={playChinchiro}
          />
        )}

        {game === 'horse' && (
          <HorsePanel
            race={race}
            horses={info.horses}
            raceDone={raceDone}
            horseNum={horseNum}
            setHorseNum={setHorseNum}
            horseType={horseType}
            setHorseType={setHorseType}
            m={m}
            busy={busy}
            canPlay={canPlay}
            playHorse={playHorse}
          />
        )}

        {game === 'highlow' && (
          <HighLow
            session={hl}
            cur={cur}
            mul={m.highlow?.mul ?? 1.8}
            muls={m.highlow?.muls ?? []}
            maxStreak={m.highlow?.max_streak ?? 5}
            canStart={canPlay}
            busy={busy}
            onStart={hlStart}
            onAction={hlAction}
            onFinished={hlFinished}
          />
        )}

        <ResultBox outcome={outcome} />
      </div>

      {stats[game] && (
        <StatsCard game={game} label={info.games.find((g) => g.key === game)?.label ?? ''} stat={stats[game]!} cur={cur} />
      )}
    </div>
  );
}
