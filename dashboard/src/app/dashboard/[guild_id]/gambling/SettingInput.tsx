'use client';

import { Percent } from 'lucide-react';
import NumberField from './NumberField';
import type { SettingsProps } from './settings';

/** 設定1つ分の数字の入力欄。isPercent なら 0〜1 の値を % で表示・入力する。 */
export default function SettingInput({ label, settingKey, isPercent = false, step = '0.01', settings, updateSetting }: SettingsProps & {
  label: string;
  settingKey: string;
  isPercent?: boolean;
  step?: string;
}) {
  const updateRate = (key: string, percentStr: string) => {
    const val = parseFloat(percentStr) / 100;
    updateSetting(key, isNaN(val) ? 0 : val);
  };
  return (
    <div className="flex flex-col space-y-2 bg-gray-800/40 p-4 rounded-lg border border-gray-700/50 hover:border-purple-500/30 transition-colors">
      <label className="text-sm text-gray-300 font-medium">{label}</label>
      <div className="relative">
        <NumberField
          step={step}
          value={isPercent ? Number(((Number(settings[settingKey]) || 0) * 100).toFixed(4)) : settings[settingKey]}
          onChange={(text) => (isPercent ? updateRate(settingKey, text) : updateSetting(settingKey, parseFloat(text) || 0))}
          className="w-full bg-gray-900 border border-gray-600 rounded px-3 py-2 pr-8 text-white focus:outline-none focus:border-purple-500 transition-colors"
        />
        {isPercent && <Percent size={14} className="absolute right-3 top-3 text-gray-400 pointer-events-none" />}
      </div>
    </div>
  );
}
