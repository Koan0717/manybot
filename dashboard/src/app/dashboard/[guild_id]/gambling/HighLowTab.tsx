'use client';

import GameTabHeader from './GameTabHeader';
import NumberField from './NumberField';
import SettingInput from './SettingInput';
import type { SettingsProps } from './settings';

/** High & Low の確率・倍率と、連勝ごとの受け取り倍率・当たり確率の表。 */
export default function HighLowTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  // High & Low の連勝ごとの受け取り倍率（空欄の連勝数は、前の連勝の倍率に「1回当てるごとの倍率」を掛けた値）
  const hlMaxStreak = Math.min(30, Math.max(1, Math.floor(Number(settings.GAMBLE_HIGHLOW_MAX_STREAK) || 1)));
  const hlStep = Number(settings.GAMBLE_HIGHLOW_MUL) || 0;
  const splitRaw = (v: unknown) => (v === undefined || v === null || v === '' ? [] : String(v).split(',').map((x) => x.trim()));
  const hlRaw = splitRaw(settings.GAMBLE_HIGHLOW_STREAK_MULS);
  const hlMulCustom = (i: number) => {
    const n = Number(hlRaw[i]);
    return hlRaw[i] !== undefined && hlRaw[i] !== '' && Number.isFinite(n) && n > 0 ? n : null;
  };
  const hlMulAt = (n: number) => {
    let v = 1;
    for (let k = 1; k <= n; k++) v = hlMulCustom(k - 1) ?? v * hlStep;
    return Math.round(v * 100) / 100;
  };
  const hlAnyMulCustom = Array.from({ length: hlMaxStreak }, (_, i) => hlMulCustom(i) !== null).some(Boolean);
  const setHlMulAt = (n: number, text: string) => {
    const next = Array.from({ length: hlMaxStreak }, (_, i) => hlRaw[i] ?? '');
    next[n - 1] = text.trim();
    updateSetting('GAMBLE_HIGHLOW_STREAK_MULS', next.every((x) => x === '') ? '' : next.join(','));
  };

  // High & Low の連勝ごとの当たり確率（i 番目 = i 連勝中にめくって当てる確率。空欄は共通の当たり確率）
  const hlWinRaw = splitRaw(settings.GAMBLE_HIGHLOW_STREAK_WIN_RATES);
  const hlBaseWin = Number(settings.GAMBLE_HIGHLOW_RATE_WIN) || 0;
  const hlBaseDraw = Number(settings.GAMBLE_HIGHLOW_RATE_DRAW) || 0;
  const hlBaseLose = Number(settings.GAMBLE_HIGHLOW_RATE_LOSE) || 0;
  const hlWinCustom = (i: number) => {
    const n = Number(hlWinRaw[i]);
    return hlWinRaw[i] !== undefined && hlWinRaw[i] !== '' && Number.isFinite(n) && n >= 0 ? Math.min(1, n) : null;
  };
  // Bot の highlow_rates と同じ
  const hlRatesAt = (streak: number) => {
    const win = hlWinCustom(streak);
    if (win !== null) {
      const draw = Math.min(hlBaseDraw, Math.max(0, 1 - win));
      return { win, draw, lose: Math.max(0, 1 - win - draw) };
    }
    return { win: hlBaseWin, draw: hlBaseDraw, lose: hlBaseLose };
  };
  const setHlWinAt = (streak: number, percent: string) => {
    const next = Array.from({ length: hlMaxStreak }, (_, i) => hlWinRaw[i] ?? '');
    const v = parseFloat(percent);
    next[streak] = isNaN(v) ? '' : String(Math.round((Math.min(100, Math.max(0, v)) / 100) * 10000) / 10000);
    updateSetting('GAMBLE_HIGHLOW_STREAK_WIN_RATES', next.every((x) => x === '') ? '' : next.join(','));
  };
  // n 連勝までたどり着く確率（引き分けはやり直しなので、当たり ÷ (当たり + ハズレ) を掛けていく）
  const hlReach = (n: number) => {
    let p = 1;
    for (let i = 0; i < n; i++) {
      const r = hlRatesAt(i);
      p *= r.win + r.lose > 0 ? r.win / (r.win + r.lose) : 0;
    }
    return p;
  };

  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="High & Low 設定" statsKey="GAMBLE_HIGHLOW_SHOW_STATS" />

      <div className="text-sm text-gray-400 bg-gray-800/40 border border-gray-700/50 rounded-lg p-4 leading-relaxed">
        次のカードが今のカードより大きい（High）か小さい（Low）かを当てるゲームです。A が一番小さく K が一番大きく、同じ数字は引き分け（そのまま続行）です。
        連勝するほど受け取れる額が増え（下の「連勝ごとの受け取り倍率」で連勝数ごとに決められます）、いつでも受け取って勝ち逃げできます。外れると賭け金は没収です。
      </div>

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%) ※1回めくるごと</h4>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <SettingInput {...field} label="当たり確率" settingKey="GAMBLE_HIGHLOW_RATE_WIN" isPercent />
        <SettingInput {...field} label="引き分け確率 (同じ数字)" settingKey="GAMBLE_HIGHLOW_RATE_DRAW" isPercent />
        <SettingInput {...field} label="ハズレ確率" settingKey="GAMBLE_HIGHLOW_RATE_LOSE" isPercent />
        <div className="text-xs text-gray-500 col-span-2 md:col-span-3">
          ※ ありえない結果（K で High を選んだときの当たりなど）はハズレ、A で High のときのハズレは引き分けになります。
        </div>
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率・連勝設定</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="1回当てるごとの倍率 (倍)" settingKey="GAMBLE_HIGHLOW_MUL" step="0.1" />
        <SettingInput {...field} label="最大連勝数 (到達で自動受け取り)" settingKey="GAMBLE_HIGHLOW_MAX_STREAK" step="1" />
      </div>
      <div className="bg-gray-800/40 border border-gray-700/50 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <div className="text-sm text-gray-200 font-semibold">連勝ごとの当たり確率 (%)</div>
            <div className="text-xs text-gray-500 mt-0.5">
              「n連勝目」を当てる確率です（例: 8連勝目を 10% にすると、7連勝中の人が次を当てる確率が10%になります）。引き分けは上の共通の確率で、残りがハズレになります。
            </div>
          </div>
          <button
            type="button"
            onClick={() => updateSetting('GAMBLE_HIGHLOW_STREAK_WIN_RATES', '')}
            className="px-3 py-1.5 text-xs rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-bold"
          >
            全部 共通の当たり確率（{(hlBaseWin * 100).toFixed(1)}%）に戻す
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {Array.from({ length: hlMaxStreak }, (_, i) => {
            const r = hlRatesAt(i);
            const custom = hlWinCustom(i) !== null;
            return (
              <label key={i} className="flex flex-col gap-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2">
                <span className="text-xs text-gray-400">{i + 1}連勝目を当てる</span>
                <div className="flex items-center gap-1">
                  <NumberField
                    step="0.1"
                    min="0"
                    max="100"
                    value={Number((r.win * 100).toFixed(2))}
                    onChange={(text) => setHlWinAt(i, text)}
                    className={`w-full min-w-0 bg-transparent text-base font-bold focus:outline-none ${custom ? 'text-emerald-300' : 'text-gray-300'}`}
                  />
                  <span className="text-xs text-gray-500">%</span>
                </div>
                <span className="text-[10px] text-gray-500">
                  引き分け {(r.draw * 100).toFixed(1)}% / ハズレ {(r.lose * 100).toFixed(1)}%
                </span>
              </label>
            );
          })}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-gray-300">
            <thead>
              <tr className="text-gray-500">
                <th className="text-left font-medium py-1">連勝</th>
                <th className="text-right font-medium py-1">たどり着く確率</th>
                <th className="text-right font-medium py-1">受け取り倍率</th>
                <th className="text-right font-medium py-1">そこで受け取ったときの期待値</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: hlMaxStreak }, (_, i) => {
                const reach = hlReach(i + 1);
                const ev = reach * (hlMulAt(i + 1) || 0);
                return (
                  <tr key={i} className="border-t border-gray-800">
                    <td className="py-1">{i + 1}連勝</td>
                    <td className="text-right py-1">{reach >= 0.001 ? `${(reach * 100).toFixed(2)}%` : `${(reach * 100).toFixed(4)}%`}</td>
                    <td className="text-right py-1">×{hlMulAt(i + 1)}</td>
                    <td className={`text-right py-1 font-bold ${ev > 1 ? 'text-red-400' : 'text-emerald-300'}`}>{ev.toFixed(2)}倍</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="text-[11px] text-gray-500 mt-1">
            期待値は「賭け金の何倍が戻ってくるか」の平均です。1倍を超える（赤字）と、そこまで狙う人がいるほどサーバー全体のお金が増えます。
          </div>
        </div>
      </div>

      <div className="bg-gray-800/40 border border-gray-700/50 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <div className="text-sm text-gray-200 font-semibold">連勝ごとの受け取り倍率 (賭け金の何倍を受け取れるか)</div>
            <div className="text-xs text-gray-500 mt-0.5">
              例: 8連勝を ×100 にすると、8連勝した人は賭け金の100倍を受け取れます。最大連勝数を増やすと欄が増えます。
            </div>
          </div>
          <button
            type="button"
            onClick={() => updateSetting('GAMBLE_HIGHLOW_STREAK_MULS', '')}
            className="px-3 py-1.5 text-xs rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-bold"
          >
            自動（1回ごとの倍率 ×{hlStep} を掛ける）に戻す
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {Array.from({ length: hlMaxStreak }, (_, i) => (
            <label key={i} className="flex flex-col gap-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2">
              <span className="text-xs text-gray-400">{i + 1}連勝で ×</span>
              <NumberField
                step="0.1"
                min="0"
                value={hlMulAt(i + 1)}
                onChange={(text) => setHlMulAt(i + 1, text)}
                className={`w-full min-w-0 bg-transparent text-base font-bold focus:outline-none ${hlMulCustom(i) !== null ? 'text-amber-300' : 'text-gray-300'}`}
              />
            </label>
          ))}
        </div>
        <div className="text-xs text-gray-500">
          {hlAnyMulCustom ? '黄色の数字が設定した倍率です（白は自動）。' : '今は自動（1回当てるごとの倍率を掛けていく）です。数字を変えるとその値で保存されます。'}
          賭け金 1,000 で {hlMaxStreak}連勝すると {Math.trunc(1000 * (hlMulAt(hlMaxStreak) || 0)).toLocaleString()} を受け取れます。
        </div>
      </div>
    </div>
  );
}
