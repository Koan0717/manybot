'use client';

import type { SettingsProps } from './settings';

/** 各ゲームのタブの見出しと、戦績ボタンを出すかどうかの切り替え。 */
export default function GameTabHeader({ title, statsKey, settings, updateSetting }: SettingsProps & { title: string; statsKey: string }) {
  return (
    <div className="flex items-center justify-between border-b border-gray-700 pb-2 mb-4">
      <h3 className="text-xl font-bold text-white">{title}</h3>
      <div className="flex items-center space-x-2">
        <span className="text-sm text-gray-300">戦績ボタン表示:</span>
        <button
          onClick={() => updateSetting(statsKey, !settings[statsKey])}
          className={`px-3 py-1 text-sm rounded-lg font-bold transition-colors ${settings[statsKey] ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-400'}`}
        >
          {settings[statsKey] ? 'ON' : 'OFF'}
        </button>
      </div>
    </div>
  );
}
