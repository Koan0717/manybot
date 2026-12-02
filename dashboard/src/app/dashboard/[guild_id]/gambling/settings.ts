/** ギャンブル設定の値の扱い（API から読んだ値の既定値・保存する形・確率グラフのデータ）。 */

export type Settings = Record<string, any>;

/** 設定を表示・変更する部品が受け取るもの。 */
export interface SettingsProps {
  settings: Settings;
  updateSetting: (key: string, value: any) => void;
}

export type RouletteChartType = '2x' | '3x' | '36x';
export type HorseChartType = 'tan' | 'fuku';

export const COLORS = ['#8b5cf6', '#ec4899', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#6366f1'];

/** API から読んだ設定に、未設定の項目の既定値を補う。 */
export function settingsFromApi(data: any): Settings {
  return {
    GAMBLE_CHINCHIRO_PANEL_CHANNEL: data.GAMBLE_CHINCHIRO_PANEL_CHANNEL ?? '',
    GAMBLE_COINFLIP_PANEL_CHANNEL: data.GAMBLE_COINFLIP_PANEL_CHANNEL ?? '',
    GAMBLE_SLOT_PANEL_CHANNEL: data.GAMBLE_SLOT_PANEL_CHANNEL ?? '',
    GAMBLE_BLACKJACK_PANEL_CHANNEL: data.GAMBLE_BLACKJACK_PANEL_CHANNEL ?? '',
    GAMBLE_ROULETTE_PANEL_CHANNEL: data.GAMBLE_ROULETTE_PANEL_CHANNEL ?? '',
    GAMBLE_HORSE_PANEL_CHANNEL: data.GAMBLE_HORSE_PANEL_CHANNEL ?? '',
    GAMBLE_MAX_PLAYS: data.GAMBLE_MAX_PLAYS ?? 10,
    GAMBLE_DAILY_LIMIT: data.GAMBLE_DAILY_LIMIT ?? 0,
    GAMBLE_MAX_BET: data.GAMBLE_MAX_BET ?? 100000,
    GAMBLE_TAX_ENABLED: data.GAMBLE_TAX_ENABLED ?? false,
    GAMBLE_TAX_RATE: data.GAMBLE_TAX_RATE ?? 0.05,
    
    GAMBLE_SHOW_STATS: data.GAMBLE_SHOW_STATS ?? true,
    GAMBLE_CHINCHIRO_SHOW_STATS: data.GAMBLE_CHINCHIRO_SHOW_STATS ?? true,
    GAMBLE_COINFLIP_SHOW_STATS: data.GAMBLE_COINFLIP_SHOW_STATS ?? true,
    GAMBLE_SLOT_SHOW_STATS: data.GAMBLE_SLOT_SHOW_STATS ?? true,
    GAMBLE_BLACKJACK_SHOW_STATS: data.GAMBLE_BLACKJACK_SHOW_STATS ?? true,
    GAMBLE_ROULETTE_SHOW_STATS: data.GAMBLE_ROULETTE_SHOW_STATS ?? true,
    GAMBLE_HORSE_SHOW_STATS: data.GAMBLE_HORSE_SHOW_STATS ?? true,
    GAMBLE_HIGHLOW_SHOW_STATS: data.GAMBLE_HIGHLOW_SHOW_STATS ?? true,
    
    GAMBLE_CHINCHIRO_RATE_PINZORO: data.GAMBLE_CHINCHIRO_RATE_PINZORO ?? 0.02,
    GAMBLE_CHINCHIRO_RATE_ARASHI: data.GAMBLE_CHINCHIRO_RATE_ARASHI ?? 0.05,
    GAMBLE_CHINCHIRO_RATE_SHIGORO: data.GAMBLE_CHINCHIRO_RATE_SHIGORO ?? 0.08,
    GAMBLE_CHINCHIRO_RATE_NORMAL_WIN: data.GAMBLE_CHINCHIRO_RATE_NORMAL_WIN ?? 0.295,
    GAMBLE_CHINCHIRO_RATE_HIFUMI: data.GAMBLE_CHINCHIRO_RATE_HIFUMI ?? 0.11,
    GAMBLE_CHINCHIRO_RATE_LOSE: data.GAMBLE_CHINCHIRO_RATE_LOSE ?? 0.445,
    
    GAMBLE_CHINCHIRO_MUL_PINZORO: data.GAMBLE_CHINCHIRO_MUL_PINZORO ?? 5.0,
    GAMBLE_CHINCHIRO_MUL_ARASHI: data.GAMBLE_CHINCHIRO_MUL_ARASHI ?? 3.0,
    GAMBLE_CHINCHIRO_MUL_SHIGORO: data.GAMBLE_CHINCHIRO_MUL_SHIGORO ?? 2.0,
    GAMBLE_CHINCHIRO_MUL_HIFUMI: data.GAMBLE_CHINCHIRO_MUL_HIFUMI ?? -2.0,
    GAMBLE_CHINCHIRO_MUL_NORMAL: data.GAMBLE_CHINCHIRO_MUL_NORMAL ?? 1.0,
    
    GAMBLE_COINFLIP_RATE_WIN: data.GAMBLE_COINFLIP_RATE_WIN ?? 0.475,
    GAMBLE_COINFLIP_RATE_LOSE: data.GAMBLE_COINFLIP_RATE_LOSE ?? 0.525,
    GAMBLE_COINFLIP_MUL: data.GAMBLE_COINFLIP_MUL ?? 2.0,
    
    GAMBLE_SLOT_RATE_7: data.GAMBLE_SLOT_RATE_7 ?? 0.002,
    GAMBLE_SLOT_RATE_STAR: data.GAMBLE_SLOT_RATE_STAR ?? 0.002,
    GAMBLE_SLOT_RATE_THREE: data.GAMBLE_SLOT_RATE_THREE ?? 0.012,
    GAMBLE_SLOT_RATE_TWO: data.GAMBLE_SLOT_RATE_TWO ?? 0.328,
    GAMBLE_SLOT_MUL_7: data.GAMBLE_SLOT_MUL_7 ?? 10.0,
    GAMBLE_SLOT_MUL_STAR: data.GAMBLE_SLOT_MUL_STAR ?? 5.0,
    GAMBLE_SLOT_MUL_THREE: data.GAMBLE_SLOT_MUL_THREE ?? 3.0,
    GAMBLE_SLOT_MUL_TWO: data.GAMBLE_SLOT_MUL_TWO ?? 1.5,
    
    GAMBLE_BLACKJACK_RATE_NORMAL_WIN: data.GAMBLE_BLACKJACK_RATE_NORMAL_WIN ?? 0.38,
    GAMBLE_BLACKJACK_RATE_BJ_WIN: data.GAMBLE_BLACKJACK_RATE_BJ_WIN ?? 0.05,
    GAMBLE_BLACKJACK_RATE_DRAW: data.GAMBLE_BLACKJACK_RATE_DRAW ?? 0.09,
    GAMBLE_BLACKJACK_RATE_LOSE: data.GAMBLE_BLACKJACK_RATE_LOSE ?? 0.48,
    GAMBLE_BLACKJACK_MUL_NORMAL: data.GAMBLE_BLACKJACK_MUL_NORMAL ?? 2.0,
    GAMBLE_BLACKJACK_MUL_BJ: data.GAMBLE_BLACKJACK_MUL_BJ ?? 2.5,
    
    GAMBLE_ROULETTE_WIN_RATE_2X: data.GAMBLE_ROULETTE_WIN_RATE_2X ?? 0.475,
    GAMBLE_ROULETTE_WIN_RATE_3X: data.GAMBLE_ROULETTE_WIN_RATE_3X ?? 0.316,
    GAMBLE_ROULETTE_WIN_RATE_36X: data.GAMBLE_ROULETTE_WIN_RATE_36X ?? 0.0264,
    GAMBLE_ROULETTE_MUL_2X: data.GAMBLE_ROULETTE_MUL_2X ?? 2.0,
    GAMBLE_ROULETTE_MUL_3X: data.GAMBLE_ROULETTE_MUL_3X ?? 3.0,
    GAMBLE_ROULETTE_MUL_36X: data.GAMBLE_ROULETTE_MUL_36X ?? 36.0,

    GAMBLE_HORSE_RATE_WIN_TAN: data.GAMBLE_HORSE_RATE_WIN_TAN ?? 0.20,
    GAMBLE_HORSE_RATE_WIN_FUKU: data.GAMBLE_HORSE_RATE_WIN_FUKU ?? 0.60,
    GAMBLE_HORSE_MUL_TAN: data.GAMBLE_HORSE_MUL_TAN ?? 4.5,
    GAMBLE_HORSE_MUL_FUKU: data.GAMBLE_HORSE_MUL_FUKU ?? 1.5,

    GAMBLE_HIGHLOW_RATE_WIN: data.GAMBLE_HIGHLOW_RATE_WIN ?? 0.45,
    GAMBLE_HIGHLOW_RATE_DRAW: data.GAMBLE_HIGHLOW_RATE_DRAW ?? 0.07,
    GAMBLE_HIGHLOW_RATE_LOSE: data.GAMBLE_HIGHLOW_RATE_LOSE ?? 0.48,
    GAMBLE_HIGHLOW_MUL: data.GAMBLE_HIGHLOW_MUL ?? 1.8,
    GAMBLE_HIGHLOW_MAX_STREAK: data.GAMBLE_HIGHLOW_MAX_STREAK ?? 5,
    // 連勝ごとの受け取り倍率（カンマ区切り。空なら「1回当てるごとの倍率」を掛けていく）
    GAMBLE_HIGHLOW_STREAK_MULS: data.GAMBLE_HIGHLOW_STREAK_MULS === undefined || data.GAMBLE_HIGHLOW_STREAK_MULS === null ? '' : String(data.GAMBLE_HIGHLOW_STREAK_MULS),
    // 連勝ごとの当たり確率（0〜1 のカンマ区切り。空なら共通の当たり確率）
    GAMBLE_HIGHLOW_STREAK_WIN_RATES: data.GAMBLE_HIGHLOW_STREAK_WIN_RATES === undefined || data.GAMBLE_HIGHLOW_STREAK_WIN_RATES === null ? '' : String(data.GAMBLE_HIGHLOW_STREAK_WIN_RATES)
  };
}

/** High & Low の連勝ごとの表は、空欄を今の計算値で埋めてから保存する（Bot は先頭から数字が続くところまでを使うため） */
export function settingsForSave(settings: Settings): Settings {
  const out = { ...settings };
  const max = Math.min(30, Math.max(1, Math.floor(Number(settings.GAMBLE_HIGHLOW_MAX_STREAK) || 1)));
  const step = Number(settings.GAMBLE_HIGHLOW_MUL) || 0;
  const split = (v: unknown) => (v === undefined || v === null || v === '' ? [] : String(v).split(',').map((x) => x.trim()));
  const muls = split(settings.GAMBLE_HIGHLOW_STREAK_MULS);
  if (muls.some((x) => Number(x) > 0)) {
    let v = 1;
    out.GAMBLE_HIGHLOW_STREAK_MULS = Array.from({ length: max }, (_, i) => {
      const n = Number(muls[i]);
      v = muls[i] && n > 0 ? n : v * step;
      return String(Math.round(v * 100) / 100);
    }).join(',');
  } else out.GAMBLE_HIGHLOW_STREAK_MULS = '';
  const wins = split(settings.GAMBLE_HIGHLOW_STREAK_WIN_RATES);
  const baseWin = Number(settings.GAMBLE_HIGHLOW_RATE_WIN) || 0;
  if (wins.some((x) => x !== '' && Number.isFinite(Number(x)))) {
    out.GAMBLE_HIGHLOW_STREAK_WIN_RATES = Array.from({ length: max }, (_, i) => {
      const n = Number(wins[i]);
      return String(wins[i] !== undefined && wins[i] !== '' && Number.isFinite(n) && n >= 0 ? Math.min(1, n) : baseWin);
    }).join(',');
  } else out.GAMBLE_HIGHLOW_STREAK_WIN_RATES = '';
  return out;
}

/** 右側の円グラフに渡す、選んでいるゲームの確率。 */
export function buildPieData(activeTab: string, settings: Settings, rouletteChartType: RouletteChartType, horseChartType: HorseChartType) {
  let pieData: any[] = [];
  if (activeTab === 'chinchiro') {
    pieData = [
      { name: 'ピンゾロ', value: settings.GAMBLE_CHINCHIRO_RATE_PINZORO },
      { name: 'アラシ', value: settings.GAMBLE_CHINCHIRO_RATE_ARASHI },
      { name: 'シゴロ', value: settings.GAMBLE_CHINCHIRO_RATE_SHIGORO },
      { name: '通常勝ち', value: settings.GAMBLE_CHINCHIRO_RATE_NORMAL_WIN },
      { name: 'ヒフミ (負け)', value: settings.GAMBLE_CHINCHIRO_RATE_HIFUMI },
      { name: '通常負け', value: settings.GAMBLE_CHINCHIRO_RATE_LOSE },
    ];
  } else if (activeTab === 'coinflip') {
    pieData = [
      { name: '勝ち', value: settings.GAMBLE_COINFLIP_RATE_WIN },
      { name: '負け', value: settings.GAMBLE_COINFLIP_RATE_LOSE },
    ];
  } else if (activeTab === 'slot') {
    const loseRate = Math.max(0, 1 - (settings.GAMBLE_SLOT_RATE_7 + settings.GAMBLE_SLOT_RATE_STAR + settings.GAMBLE_SLOT_RATE_THREE + settings.GAMBLE_SLOT_RATE_TWO));
    pieData = [
      { name: '7揃い', value: settings.GAMBLE_SLOT_RATE_7 },
      { name: '星揃い', value: settings.GAMBLE_SLOT_RATE_STAR },
      { name: '3つ揃い', value: settings.GAMBLE_SLOT_RATE_THREE },
      { name: '2つ揃い', value: settings.GAMBLE_SLOT_RATE_TWO },
      { name: 'ハズレ', value: loseRate },
    ];
  } else if (activeTab === 'blackjack') {
    pieData = [
      { name: '通常勝ち', value: settings.GAMBLE_BLACKJACK_RATE_NORMAL_WIN },
      { name: 'BJ勝ち', value: settings.GAMBLE_BLACKJACK_RATE_BJ_WIN },
      { name: '引き分け', value: settings.GAMBLE_BLACKJACK_RATE_DRAW },
      { name: '負け', value: settings.GAMBLE_BLACKJACK_RATE_LOSE },
    ];
  } else if (activeTab === 'roulette') {
    if (rouletteChartType === '2x') {
      pieData = [
        { name: '2倍賭け当たり', value: settings.GAMBLE_ROULETTE_WIN_RATE_2X },
        { name: '2倍賭けハズレ', value: Math.max(0, 1 - settings.GAMBLE_ROULETTE_WIN_RATE_2X) },
      ];
    } else if (rouletteChartType === '3x') {
      pieData = [
        { name: '3倍賭け当たり', value: settings.GAMBLE_ROULETTE_WIN_RATE_3X },
        { name: '3倍賭けハズレ', value: Math.max(0, 1 - settings.GAMBLE_ROULETTE_WIN_RATE_3X) },
      ];
    } else if (rouletteChartType === '36x') {
      pieData = [
        { name: '1点賭け当たり', value: settings.GAMBLE_ROULETTE_WIN_RATE_36X },
        { name: '1点賭けハズレ', value: Math.max(0, 1 - settings.GAMBLE_ROULETTE_WIN_RATE_36X) },
      ];
    }
  } else if (activeTab === 'horse') {
    if (horseChartType === 'tan') {
      pieData = [
        { name: '単勝的中 (1着)', value: settings.GAMBLE_HORSE_RATE_WIN_TAN },
        { name: '不的中', value: Math.max(0, 1 - settings.GAMBLE_HORSE_RATE_WIN_TAN) },
      ];
    } else if (horseChartType === 'fuku') {
      pieData = [
        { name: '複勝的中 (1〜3着)', value: settings.GAMBLE_HORSE_RATE_WIN_FUKU },
        { name: '不的中', value: Math.max(0, 1 - settings.GAMBLE_HORSE_RATE_WIN_FUKU) },
      ];
    }
  }

  if (activeTab === 'highlow') {
    pieData = [
      { name: '当たり', value: settings.GAMBLE_HIGHLOW_RATE_WIN },
      { name: '引き分け (同じ数字)', value: settings.GAMBLE_HIGHLOW_RATE_DRAW },
      { name: 'ハズレ', value: settings.GAMBLE_HIGHLOW_RATE_LOSE },
    ];
  }
  return pieData;
}
