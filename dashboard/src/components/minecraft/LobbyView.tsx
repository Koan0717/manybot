'use client';

import type React from 'react';
import { Info } from 'lucide-react';
import { type McForm, type SetForm, Toggle } from './settingsShared';

/** ロビーへのテレポートの行き先 */
export default function LobbyView({
  form,
  setForm,
  saveButton,
}: {
  form: McForm;
  setForm: SetForm;
  saveButton: React.ReactNode;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 space-y-6">
      <div className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-4 text-xs text-zinc-400 space-y-1 leading-relaxed">
        <p className="font-bold text-zinc-200 flex items-center gap-1.5">
          <Info className="w-4 h-4 text-cyan-400" /> ロビーについて
        </p>
        <p>情報端末（/manybot:terminal でもらえる）の「ロビーへテレポート」と、コマンド <code className="text-cyan-300">/manybot:lobby</code> の行き先です。</p>
        <p>座標はゲーム内で F3（統合版は設定の「座標を表示」）で確認できます。ブロックの真ん中に立たせたいときは X・Z に .5 を付けてください（例: 100.5）。</p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-bold text-zinc-200">ロビーへのテレポートを使う</div>
          <div className="font-tech text-xs text-zinc-500">OFFにすると、情報端末に「ロビーへテレポート」が出ません</div>
        </div>
        <Toggle checked={form.lobby_enabled} onChange={(v) => setForm({ ...form, lobby_enabled: v })} />
      </div>
      <div className={`grid grid-cols-1 sm:grid-cols-4 gap-3 ${form.lobby_enabled ? '' : 'opacity-40 pointer-events-none'}`}>
        {(['x', 'y', 'z'] as const).map((k) => (
          <label key={k} className="block">
            <span className="block font-tech text-xs text-zinc-400 mb-1">{k.toUpperCase()} 座標</span>
            <input
              value={form[`lobby_${k}`]}
              onChange={(e) => setForm({ ...form, [`lobby_${k}`]: e.target.value.replace(/[^\d.\-]/g, '') })}
              inputMode="decimal"
              placeholder={k === 'y' ? '64' : '0.5'}
              className="w-full bg-black/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
            />
          </label>
        ))}
        <label className="block">
          <span className="block font-tech text-xs text-zinc-400 mb-1">ディメンション</span>
          <select
            value={form.lobby_dimension}
            onChange={(e) => setForm({ ...form, lobby_dimension: e.target.value })}
            className="w-full bg-black/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
          >
            <option value="minecraft:overworld">オーバーワールド</option>
            <option value="minecraft:nether">ネザー</option>
            <option value="minecraft:the_end">ジ・エンド</option>
          </select>
        </label>
      </div>
      {saveButton}
    </div>
  );
}
