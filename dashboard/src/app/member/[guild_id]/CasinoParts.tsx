import { Loader2 } from 'lucide-react';
import { fmt, GAME_ICON, type Card, type GameKey, type GameStat, type Outcome } from './casinoTypes';

export function ResultBox({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return null;
  const tone = {
    win: 'bg-amber-950/40 border-amber-700/60 text-amber-200',
    lose: 'bg-red-950/40 border-red-900/60 text-red-200',
    draw: 'bg-zinc-800/60 border-zinc-700 text-zinc-200',
  }[outcome.tone];
  return (
    <div className={`border rounded-xl p-4 text-sm ${tone}`}>
      <div className="font-bold text-base">{outcome.title}</div>
      {outcome.detail && <div className="mt-1 whitespace-pre-line opacity-90">{outcome.detail}</div>}
    </div>
  );
}

export function PlayButton({ busy, disabled, onClick, children }: { busy: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={busy || disabled}
      className="w-full py-3 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:from-zinc-700 disabled:to-zinc-700 disabled:text-zinc-500 disabled:cursor-not-allowed rounded-xl font-semibold flex items-center justify-center gap-2 transition-all"
    >
      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function CardView({ card }: { card: Card | null }) {
  if (!card) {
    return <div className="w-12 h-16 rounded-lg bg-gradient-to-br from-red-800 to-rose-900 border border-red-700/60 flex items-center justify-center text-lg">?</div>;
  }
  const red = card.suit === '♥️' || card.suit === '♦️';
  return (
    <div className={`w-12 h-16 rounded-lg bg-zinc-100 border border-zinc-300 flex flex-col items-center justify-center font-bold ${red ? 'text-red-600' : 'text-zinc-900'}`}>
      <span className="text-sm leading-none">{card.value}</span>
      <span className="text-base leading-none mt-1">{card.suit.replace('️', '')}</span>
    </div>
  );
}

// helpers.create_game_stats_embed と同じ内訳
const STAT_DETAILS: Partial<Record<GameKey, { title: string; rows: [string, string][] }>> = {
  chinchiro: { title: '🎲 役の履歴', rows: [['pinzoro', 'ピンゾロ'], ['arashi', 'アラシ'], ['shigoro', 'シゴロ'], ['normal', '通常出目'], ['hifumi', 'ヒフミ']] },
  slot: { title: '🎰 当選履歴', rows: [['slot_7', '7️⃣7️⃣7️⃣'], ['slot_star', '⭐⭐⭐'], ['slot_three', '絵柄3つ揃い'], ['slot_two', '絵柄2つ揃い']] },
  blackjack: { title: '🃏 詳細履歴', rows: [['bj_win', 'ブラックジャック勝利'], ['normal_win', '通常勝利'], ['bust', 'バスト']] },
  roulette: { title: '🎡 当選履歴', rows: [['win_36x', '数字1点的中'], ['win_3x', 'ダズン的中'], ['win_2x', '赤黒/偶奇等的中']] },
  horse: { title: '🏇 的中履歴', rows: [['tan_win', '単勝的中 (1着)'], ['fuku_win', '複勝的中 (1〜3着)']] },
  highlow: { title: '🔼 詳細履歴', rows: [['max_streak', '最大連勝で受け取り'], ['cashout', '途中で受け取り'], ['miss', 'ハズレ']] },
};

export function StatsCard({ game, label, stat, cur }: { game: GameKey; label: string; stat: GameStat; cur: string }) {
  const decisive = stat.wins + stat.losses;
  const rate = decisive > 0 ? ((stat.wins / decisive) * 100).toFixed(1) : '0.0';
  const profitColor = stat.net_profit > 0 ? 'text-amber-300' : stat.net_profit < 0 ? 'text-red-400' : 'text-zinc-200';
  const detail = STAT_DETAILS[game];
  const cell = (name: string, value: React.ReactNode, cls = '') => (
    <div className="bg-zinc-800/50 rounded-lg px-3 py-2">
      <div className="text-[11px] text-zinc-500">{name}</div>
      <div className={`font-bold text-sm ${cls}`}>{value}</div>
    </div>
  );
  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3">
      <div className="text-sm text-zinc-400">📊 {GAME_ICON[game]} {label} の戦績</div>
      <div className="grid grid-cols-3 gap-2">
        {cell('🎮 プレイ回数', `${fmt(stat.plays)} 回`)}
        {cell('🏆 勝敗', `${fmt(stat.wins)}勝 ${fmt(stat.losses)}敗${stat.draws > 0 ? ` ${fmt(stat.draws)}分` : ''}`)}
        {cell('📈 勝率', `${rate}%`)}
        {cell('💰 総ベット額', fmt(stat.total_bet))}
        {cell('🎁 総獲得額', fmt(stat.total_payout))}
        {cell('🌟 最高獲得額', fmt(stat.max_win))}
      </div>
      <div className="bg-zinc-800/50 rounded-lg px-3 py-2 flex items-baseline justify-between">
        <span className="text-xs text-zinc-500">純損益</span>
        <span className={`font-bold ${profitColor}`}>
          {stat.net_profit > 0 ? '+' : ''}{fmt(stat.net_profit)} <span className="text-xs font-normal text-zinc-500">{cur}</span>
        </span>
      </div>
      {detail && (
        <div>
          <div className="text-xs text-zinc-500 mb-1">{detail.title}</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
            {detail.rows.map(([key, name]) => (
              <div key={key} className="flex justify-between">
                <span className="text-zinc-400">{name}</span>
                <span>{fmt(Number(stat.extra?.[key]) || 0)} 回</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="text-[11px] text-zinc-600">Discordのパネルで遊んだ分も含みます</p>
    </div>
  );
}
