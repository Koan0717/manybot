import type React from 'react';
import RouletteWheel, { RouletteWheelHandle } from './RouletteWheel';
import DiceBowl from './DiceBowl';
import HorseRace, { RaceData } from './HorseRace';
import { CardView, PlayButton } from './CasinoParts';
import { fmt, RED, type BjView, type CasinoInfo } from './casinoTypes';

/** 残高・今日のプレイ回数・今日の賭け金 */
export function CasinoStatusBar({ status, limits }: { status: CasinoInfo['status']; limits: CasinoInfo['limits'] }) {
  const { balance, plays_today, bet_today } = status;
  const { max_plays, daily_limit } = limits;
  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 grid grid-cols-3 gap-2 text-center">
      <div>
        <div className="text-xs text-zinc-500">残高</div>
        <div className="font-bold">{fmt(balance)}</div>
      </div>
      <div>
        <div className="text-xs text-zinc-500">今日のプレイ</div>
        <div className="font-bold">{plays_today}{max_plays > 0 ? ` / ${max_plays}` : ''}回</div>
      </div>
      <div>
        <div className="text-xs text-zinc-500">今日の賭け金</div>
        <div className="font-bold">{fmt(bet_today)}{daily_limit > 0 ? ` / ${fmt(daily_limit)}` : ''}</div>
      </div>
    </div>
  );
}

/** 賭け金の入力（金額の追加ボタン・上限の案内つき） */
export function BetInput({
  betText,
  setBetText,
  cur,
  max_bet,
  maxAllowed,
  betValid,
  playsLeft,
}: {
  betText: string;
  setBetText: React.Dispatch<React.SetStateAction<string>>;
  cur: string;
  max_bet: number;
  maxAllowed: number;
  betValid: boolean;
  playsLeft: number | null;
}) {
  return (
    <div>
      <label className="block text-sm text-zinc-400 mb-2">賭け金（1〜{fmt(max_bet)}）</label>
      <div className="flex items-center gap-2">
        <input
          value={betText}
          onChange={(e) => setBetText(e.target.value.replace(/[^\d]/g, ''))}
          inputMode="numeric"
          placeholder="0"
          className="flex-1 min-w-0 px-3 py-3 bg-zinc-800/60 border border-zinc-700/60 rounded-xl text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-red-500/50"
        />
        <span className="text-zinc-400 text-sm">{cur}</span>
      </div>
      <div className="flex gap-2 mt-2">
        {[100, 1000, 10000].map((n) => (
          <button
            key={n}
            onClick={() => setBetText(String(Math.min((Number(betText) || 0) + n, Math.max(0, maxAllowed))))}
            className="flex-1 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg"
          >
            +{fmt(n)}
          </button>
        ))}
        <button
          onClick={() => setBetText(String(Math.max(0, Math.floor(maxAllowed))))}
          className="flex-1 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg"
        >
          最大
        </button>
      </div>
      {betText && !betValid && (
        <p className="text-xs text-red-400 mt-1.5">1〜{fmt(Math.max(0, Math.floor(maxAllowed)))} の整数で入力してください</p>
      )}
      {playsLeft === 0 && <p className="text-xs text-red-400 mt-1.5">本日のプレイ上限に達しました</p>}
    </div>
  );
}

/** コイントス */
export function CoinflipPanel({
  coin,
  m,
  busy,
  canPlay,
  playCoinflip,
}: {
  coin: { side: string; spinning: boolean } | null;
  m: CasinoInfo['multipliers'];
  busy: boolean;
  canPlay: boolean;
  playCoinflip: (choice: 'heads' | 'tails') => void;
}) {
  return (
    <>
      <div className="flex justify-center py-2">
        <div
          className={`w-24 h-24 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 border-4 border-amber-200 flex items-center justify-center text-3xl font-black text-amber-900 ${coin?.spinning ? 'animate-spin' : ''}`}
        >
          {coin?.spinning ? '' : coin?.side || '?'}
        </div>
      </div>
      <p className="text-xs text-zinc-500 text-center">当たると賭け金の {m.coinflip}倍</p>
      <div className="grid grid-cols-2 gap-2">
        <PlayButton busy={busy} disabled={!canPlay} onClick={() => playCoinflip('heads')}>⚪ 表</PlayButton>
        <PlayButton busy={busy} disabled={!canPlay} onClick={() => playCoinflip('tails')}>⚫ 裏</PlayButton>
      </div>
    </>
  );
}

/** スロット */
export function SlotPanel({
  reels,
  m,
  busy,
  canPlay,
  playSlot,
}: {
  reels: string[];
  m: CasinoInfo['multipliers'];
  busy: boolean;
  canPlay: boolean;
  playSlot: () => void;
}) {
  return (
    <>
      <div className="flex justify-center gap-2 py-2">
        {reels.map((r, i) => (
          <div key={i} className="w-20 h-20 rounded-xl bg-zinc-950 border border-zinc-700 flex items-center justify-center text-4xl">{r}</div>
        ))}
      </div>
      <p className="text-xs text-zinc-500 text-center">
        7️⃣そろい {m.slot.seven}倍 ／ ⭐そろい {m.slot.star}倍 ／ 3つそろい {m.slot.three}倍 ／ 2つそろい {m.slot.two}倍
      </p>
      <PlayButton busy={busy} disabled={!canPlay} onClick={playSlot}>🎰 スピン</PlayButton>
    </>
  );
}

/** ルーレット（赤黒などの賭け方と数字1点賭け） */
export function RoulettePanel({
  wheelRef,
  rouletteShown,
  m,
  rouletteType,
  setRouletteType,
  rouletteNumber,
  setRouletteNumber,
  busy,
  canPlay,
  playRoulette,
}: {
  wheelRef: React.RefObject<RouletteWheelHandle>;
  rouletteShown: number | null;
  m: CasinoInfo['multipliers'];
  rouletteType: string;
  setRouletteType: React.Dispatch<React.SetStateAction<string>>;
  rouletteNumber: string;
  setRouletteNumber: React.Dispatch<React.SetStateAction<string>>;
  busy: boolean;
  canPlay: boolean;
  playRoulette: () => void;
}) {
  return (
    <>
      <div className="py-2">
        <RouletteWheel ref={wheelRef} />
        <div className="text-center mt-2 h-8">
          {rouletteShown !== null && (
            <span
              className={`inline-flex items-center justify-center min-w-[3rem] px-3 py-1 rounded-full text-lg font-black border-2 border-amber-500 ${
                rouletteShown === 0 ? 'bg-emerald-700' : RED.has(rouletteShown) ? 'bg-red-700' : 'bg-zinc-950'
              }`}
            >
              {rouletteShown}
            </span>
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[
          ['red', '🔴 赤', m.roulette.two], ['black', '⚫ 黒', m.roulette.two], ['even', '偶数', m.roulette.two],
          ['odd', '奇数', m.roulette.two], ['low', '1-18', m.roulette.two], ['high', '19-36', m.roulette.two],
          ['dozen1', '1-12', m.roulette.three], ['dozen2', '13-24', m.roulette.three], ['dozen3', '25-36', m.roulette.three],
        ].map(([key, label, mul]) => (
          <button
            key={key as string}
            onClick={() => setRouletteType(key as string)}
            className={`py-2 rounded-lg text-sm border ${rouletteType === key ? 'bg-red-600/30 border-red-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-300'}`}
          >
            {label} <span className="text-xs opacity-70">×{mul}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setRouletteType('number')}
          className={`flex-1 py-2 rounded-lg text-sm border ${rouletteType === 'number' ? 'bg-red-600/30 border-red-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-300'}`}
        >
          🎯 数字1点賭け <span className="text-xs opacity-70">×{m.roulette.number}</span>
        </button>
        <select
          value={rouletteNumber}
          onChange={(e) => { setRouletteNumber(e.target.value); setRouletteType('number'); }}
          className="w-20 py-2 px-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm"
        >
          {Array.from({ length: 37 }, (_, i) => <option key={i} value={i}>{i}</option>)}
        </select>
      </div>
      <PlayButton busy={busy} disabled={!canPlay} onClick={playRoulette}>🎡 スピン</PlayButton>
    </>
  );
}

/** ブラックジャック（手札と、配る・引く・勝負のボタン） */
export function BlackjackPanel({
  bj,
  setBj,
  cur,
  m,
  busy,
  canPlay,
  bjAction,
}: {
  bj: BjView | null;
  setBj: React.Dispatch<React.SetStateAction<BjView | null>>;
  cur: string;
  m: CasinoInfo['multipliers'];
  busy: boolean;
  canPlay: boolean;
  bjAction: (action: 'start' | 'hit' | 'stand') => void;
}) {
  return (
    <>
      {bj ? (
        <div className="space-y-3">
          <div>
            <div className="text-xs text-zinc-500 mb-1.5">🤖 ディーラー（{bj.dealer_score}{bj.finished ? '' : ' + ?'}）</div>
            <div className="flex gap-1.5 flex-wrap">{bj.dealer.map((c, i) => <CardView key={i} card={c} />)}</div>
          </div>
          <div>
            <div className="text-xs text-zinc-500 mb-1.5">👤 あなた（{bj.player_score}）・賭け金 {fmt(bj.bet)} {cur}</div>
            <div className="flex gap-1.5 flex-wrap">{bj.player.map((c, i) => <CardView key={i} card={c} />)}</div>
          </div>
        </div>
      ) : (
        <p className="text-xs text-zinc-500 text-center">
          勝つと {m.blackjack.normal}倍・ブラックジャックなら {m.blackjack.bj}倍
        </p>
      )}
      {bj && !bj.finished ? (
        <div className="grid grid-cols-2 gap-2">
          <PlayButton busy={busy} onClick={() => bjAction('hit')}>🃏 カードを引く</PlayButton>
          <PlayButton busy={busy} onClick={() => bjAction('stand')}>🛑 勝負する</PlayButton>
        </div>
      ) : (
        <PlayButton busy={busy} disabled={!canPlay} onClick={() => { setBj(null); bjAction('start'); }}>🃏 カードを配る</PlayButton>
      )}
    </>
  );
}

/** チンチロリン（お椀と、振った出目の一覧） */
export function ChinchiroPanel({
  chin,
  bowl,
  chinShown,
  chinDone,
  busy,
  canPlay,
  rollChinchiro,
  playChinchiro,
}: {
  chin: any;
  bowl: { caption: string; dice: number[] | null; rolling: boolean; hand: string | null };
  chinShown: { player: number; npc: number };
  chinDone: boolean;
  busy: boolean;
  canPlay: boolean;
  rollChinchiro: () => void;
  playChinchiro: () => void;
}) {
  return (
    <>
      {chin && <DiceBowl caption={bowl.caption} dice={bowl.dice} rolling={bowl.rolling} hand={bowl.hand} />}
      {chin && (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="text-xs text-zinc-500 mb-1">👤 あなた</div>
            {chin.player.slice(0, chinShown.player).map((r: any, i: number) => (
              <div key={i} className="font-mono">🎲 {r.dice.join(' ')} <span className="text-zinc-400">{r.name}</span></div>
            ))}
          </div>
          <div>
            <div className="text-xs text-zinc-500 mb-1">🤖 Bot</div>
            {chin.npc.length === 0 && chinShown.player >= chin.player.length && <div className="text-zinc-500">出番なし</div>}
            {chin.npc.slice(0, chinShown.npc).map((r: any, i: number) => (
              <div key={i} className="font-mono">🎲 {r.dice.join(' ')} <span className="text-zinc-400">{r.name}</span></div>
            ))}
          </div>
        </div>
      )}
      {chin && !chinDone ? (
        <PlayButton busy={busy} disabled={chinShown.player >= chin.player.length} onClick={rollChinchiro}>
          🎲 サイコロを振る（残り{3 - chinShown.player}回）
        </PlayButton>
      ) : (
        <PlayButton busy={busy} disabled={!canPlay} onClick={playChinchiro}>🎲 チンチロリンを始める</PlayButton>
      )}
      {!chin && <p className="text-xs text-zinc-500 text-center">役の強さでBotと勝負。ヒフミは負けると損失が増えます</p>}
    </>
  );
}

/** 競馬（馬と賭け方を選んでレースを見る） */
export function HorsePanel({
  race,
  horses,
  raceDone,
  horseNum,
  setHorseNum,
  horseType,
  setHorseType,
  m,
  busy,
  canPlay,
  playHorse,
}: {
  race: { id: number; data: RaceData; horse: number; win: boolean } | null;
  horses: CasinoInfo['horses'];
  raceDone: React.MutableRefObject<(() => void) | null>;
  horseNum: number;
  setHorseNum: React.Dispatch<React.SetStateAction<number>>;
  horseType: 'tan' | 'fuku';
  setHorseType: React.Dispatch<React.SetStateAction<'tan' | 'fuku'>>;
  m: CasinoInfo['multipliers'];
  busy: boolean;
  canPlay: boolean;
  playHorse: () => void;
}) {
  return (
    <>
      {race && (
        <HorseRace
          key={race.id}
          horses={horses}
          race={race.data}
          myHorse={race.horse}
          win={race.win}
          onFinish={() => raceDone.current?.()}
        />
      )}
      <div className="grid grid-cols-1 gap-1.5">
        {horses.map((h) => (
          <button
            key={h.num}
            disabled={busy}
            onClick={() => setHorseNum(h.num)}
            className={`text-left px-3 py-2 rounded-lg text-sm border ${horseNum === h.num ? 'bg-red-600/30 border-red-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-300'}`}
          >
            {h.emoji} {h.num}号馬 {h.name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(['tan', 'fuku'] as const).map((t) => (
          <button
            key={t}
            disabled={busy}
            onClick={() => setHorseType(t)}
            className={`py-2 rounded-lg text-sm border ${horseType === t ? 'bg-red-600/30 border-red-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-300'}`}
          >
            {t === 'tan' ? `🥇 単勝（1着）×${m.horse.tan}` : `🥉 複勝（3着以内）×${m.horse.fuku}`}
          </button>
        ))}
      </div>
      <PlayButton busy={busy} disabled={!canPlay} onClick={playHorse}>🏇 レース開始</PlayButton>
    </>
  );
}
