'use client';

import GameTabHeader from './GameTabHeader';
import SettingInput from './SettingInput';
import type { SettingsProps } from './settings';

/** 共通ルール（1日の上限・最大ベット・手数料・戦績ボタン全体）。 */
export function CommonTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <h3 className="text-xl font-bold text-white border-b border-gray-700 pb-2 mb-4">共通ルール</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SettingInput {...field} label="1日のプレイ回数上限 (0で無制限)" settingKey="GAMBLE_MAX_PLAYS" step="1" />
        <SettingInput {...field} label="1日の合計ベット額上限 (0で無制限)" settingKey="GAMBLE_DAILY_LIMIT" step="1000" />
        <SettingInput {...field} label="1回の最大ベット額" settingKey="GAMBLE_MAX_BET" step="100" />

        <div className="flex flex-col space-y-2 bg-gray-800/40 p-4 rounded-lg border border-gray-700/50">
          <label className="text-sm text-gray-300 font-medium">カジノ手数料徴収</label>
          <button
            onClick={() => updateSetting('GAMBLE_TAX_ENABLED', !settings.GAMBLE_TAX_ENABLED)}
            className={`px-4 py-2 rounded-lg font-bold transition-colors ${settings.GAMBLE_TAX_ENABLED ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-400'}`}
          >
            {settings.GAMBLE_TAX_ENABLED ? '有効 (ON)' : '無効 (OFF)'}
          </button>
        </div>

        {settings.GAMBLE_TAX_ENABLED && <SettingInput {...field} label="手数料率" settingKey="GAMBLE_TAX_RATE" isPercent />}

        <div className="flex flex-col space-y-2 bg-gray-800/40 p-4 rounded-lg border border-gray-700/50">
          <label className="text-sm text-gray-300 font-medium">ギャンブル全体の戦績ボタン表示</label>
          <button
            onClick={() => updateSetting('GAMBLE_SHOW_STATS', !settings.GAMBLE_SHOW_STATS)}
            className={`px-4 py-2 rounded-lg font-bold transition-colors ${settings.GAMBLE_SHOW_STATS ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-400'}`}
          >
            {settings.GAMBLE_SHOW_STATS ? '表示 (ON)' : '非表示 (OFF)'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** チンチロリンの確率と倍率。 */
export function ChinchiroTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="チンチロリン設定" statsKey="GAMBLE_CHINCHIRO_SHOW_STATS" />

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%)</h4>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <SettingInput {...field} label="ピンゾロ確率" settingKey="GAMBLE_CHINCHIRO_RATE_PINZORO" isPercent />
        <SettingInput {...field} label="アラシ確率" settingKey="GAMBLE_CHINCHIRO_RATE_ARASHI" isPercent />
        <SettingInput {...field} label="シゴロ確率" settingKey="GAMBLE_CHINCHIRO_RATE_SHIGORO" isPercent />
        <SettingInput {...field} label="通常勝ち確率" settingKey="GAMBLE_CHINCHIRO_RATE_NORMAL_WIN" isPercent />
        <SettingInput {...field} label="ヒフミ(負け)確率" settingKey="GAMBLE_CHINCHIRO_RATE_HIFUMI" isPercent />
        <SettingInput {...field} label="通常負け確率" settingKey="GAMBLE_CHINCHIRO_RATE_LOSE" isPercent />
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率設定 (倍)</h4>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <SettingInput {...field} label="ピンゾロ倍率" settingKey="GAMBLE_CHINCHIRO_MUL_PINZORO" step="0.1" />
        <SettingInput {...field} label="アラシ倍率" settingKey="GAMBLE_CHINCHIRO_MUL_ARASHI" step="0.1" />
        <SettingInput {...field} label="シゴロ倍率" settingKey="GAMBLE_CHINCHIRO_MUL_SHIGORO" step="0.1" />
        <SettingInput {...field} label="ヒフミ(ペナルティ)倍率" settingKey="GAMBLE_CHINCHIRO_MUL_HIFUMI" step="0.1" />
        <SettingInput {...field} label="通常勝ち倍率" settingKey="GAMBLE_CHINCHIRO_MUL_NORMAL" step="0.1" />
      </div>
    </div>
  );
}

/** コイントスの確率と倍率。 */
export function CoinflipTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="コイントス設定" statsKey="GAMBLE_COINFLIP_SHOW_STATS" />

      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="勝ち確率" settingKey="GAMBLE_COINFLIP_RATE_WIN" isPercent />
        <SettingInput {...field} label="負け確率" settingKey="GAMBLE_COINFLIP_RATE_LOSE" isPercent />
        <SettingInput {...field} label="配当倍率" settingKey="GAMBLE_COINFLIP_MUL" step="0.1" />
      </div>
    </div>
  );
}

/** スロットの確率と倍率。 */
export function SlotTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="スロット設定" statsKey="GAMBLE_SLOT_SHOW_STATS" />

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="7揃い確率" settingKey="GAMBLE_SLOT_RATE_7" isPercent />
        <SettingInput {...field} label="星揃い確率" settingKey="GAMBLE_SLOT_RATE_STAR" isPercent />
        <SettingInput {...field} label="3つ揃い確率" settingKey="GAMBLE_SLOT_RATE_THREE" isPercent />
        <SettingInput {...field} label="2つ揃い確率" settingKey="GAMBLE_SLOT_RATE_TWO" isPercent />
        <div className="text-xs text-gray-500 col-span-2">※ 残りの確率が自動的にハズレになります。</div>
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率設定 (倍)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="7揃い倍率" settingKey="GAMBLE_SLOT_MUL_7" step="0.1" />
        <SettingInput {...field} label="星揃い倍率" settingKey="GAMBLE_SLOT_MUL_STAR" step="0.1" />
        <SettingInput {...field} label="3つ揃い倍率" settingKey="GAMBLE_SLOT_MUL_THREE" step="0.1" />
        <SettingInput {...field} label="2つ揃い倍率" settingKey="GAMBLE_SLOT_MUL_TWO" step="0.1" />
      </div>
    </div>
  );
}

/** ブラックジャックの確率と倍率。 */
export function BlackjackTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="ブラックジャック設定" statsKey="GAMBLE_BLACKJACK_SHOW_STATS" />

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="通常勝ち確率" settingKey="GAMBLE_BLACKJACK_RATE_NORMAL_WIN" isPercent />
        <SettingInput {...field} label="ブラックジャック勝ち確率" settingKey="GAMBLE_BLACKJACK_RATE_BJ_WIN" isPercent />
        <SettingInput {...field} label="引き分け確率" settingKey="GAMBLE_BLACKJACK_RATE_DRAW" isPercent />
        <SettingInput {...field} label="負け確率" settingKey="GAMBLE_BLACKJACK_RATE_LOSE" isPercent />
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率設定 (倍)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="通常勝ち倍率" settingKey="GAMBLE_BLACKJACK_MUL_NORMAL" step="0.1" />
        <SettingInput {...field} label="BJ勝ち倍率" settingKey="GAMBLE_BLACKJACK_MUL_BJ" step="0.1" />
      </div>
    </div>
  );
}

/** ルーレットの確率と倍率。 */
export function RouletteTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="ルーレット設定" statsKey="GAMBLE_ROULETTE_SHOW_STATS" />

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="2倍賭け当たり確率" settingKey="GAMBLE_ROULETTE_WIN_RATE_2X" isPercent />
        <SettingInput {...field} label="3倍賭け当たり確率" settingKey="GAMBLE_ROULETTE_WIN_RATE_3X" isPercent />
        <SettingInput {...field} label="1点賭け(36倍)当たり確率" settingKey="GAMBLE_ROULETTE_WIN_RATE_36X" isPercent />
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率設定 (倍)</h4>
      <div className="grid grid-cols-3 gap-4">
        <SettingInput {...field} label="2倍賭け配当" settingKey="GAMBLE_ROULETTE_MUL_2X" step="0.1" />
        <SettingInput {...field} label="3倍賭け配当" settingKey="GAMBLE_ROULETTE_MUL_3X" step="0.1" />
        <SettingInput {...field} label="1点賭け配当" settingKey="GAMBLE_ROULETTE_MUL_36X" step="0.1" />
      </div>
    </div>
  );
}

/** 競馬の確率と倍率。 */
export function HorseTab({ settings, updateSetting }: SettingsProps) {
  const field = { settings, updateSetting };
  return (
    <div className="space-y-6">
      <GameTabHeader {...field} title="競馬設定" statsKey="GAMBLE_HORSE_SHOW_STATS" />

      <h4 className="text-lg font-semibold text-gray-200">確率設定 (%)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="🥇 単勝当選確率 (1着)" settingKey="GAMBLE_HORSE_RATE_WIN_TAN" isPercent />
        <SettingInput {...field} label="🥉 複勝当選確率 (1〜3着)" settingKey="GAMBLE_HORSE_RATE_WIN_FUKU" isPercent />
        <div className="text-xs text-gray-500 col-span-2">※ 出走5頭のうち、ユーザーが選んだ馬が1着になる確率（単勝）および1〜3着以内に入る確率（複勝）です。</div>
      </div>

      <h4 className="text-lg font-semibold text-gray-200 mt-8">倍率設定 (倍)</h4>
      <div className="grid grid-cols-2 gap-4">
        <SettingInput {...field} label="🥇 単勝配当倍率" settingKey="GAMBLE_HORSE_MUL_TAN" step="0.1" />
        <SettingInput {...field} label="🥉 複勝配当倍率" settingKey="GAMBLE_HORSE_MUL_FUKU" step="0.1" />
      </div>
    </div>
  );
}
