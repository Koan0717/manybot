'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Crown, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { BASE_ITEM_DEFS } from '@/lib/rpg/items';
import { LEGENDARY_RECIPES } from '@/lib/rpg/legendary';
import type { LegendaryRecipeOverride, RpgSettings } from '@/lib/rpg/shared';

const itemById = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));
const materialItems = BASE_ITEM_DEFS.filter((d) => d.type === 'material');

const inputCls =
  'w-full bg-black/50 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400';

/** エンドコンテンツON/OFF切替＋伝説武具10種の精錬条件カスタマイズ（追加API通信なし） */
export default function LegendarySettingsEditor({
  settings,
  currencyName,
  onChange,
}: {
  settings: RpgSettings;
  currencyName: string;
  onChange: <K extends keyof RpgSettings>(k: K, v: RpgSettings[K]) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const overrides = useMemo(() => settings.legendary_overrides ?? {}, [settings.legendary_overrides]);

  const setOverride = (itemId: string, next: LegendaryRecipeOverride | null) => {
    const copy = { ...overrides };
    if (next === null) delete copy[itemId];
    else copy[itemId] = next;
    onChange('legendary_overrides', copy);
  };

  const toggles: { key: 'endgame_labyrinth_enabled' | 'endgame_guild_enabled' | 'endgame_forge_enabled'; title: string; desc: string }[] = [
    {
      key: 'endgame_labyrinth_enabled',
      title: '無限迷宮・秘境探索を有効にする',
      desc: '古の迷宮最奥の門番から挑戦できる無限迷宮と、放置型の秘境探索を公開します。',
    },
    {
      key: 'endgame_guild_enabled',
      title: '町のギルド（討伐戦レイド・コロシアム）を有効にする',
      desc: '門前町エリシア南西の冒険者ギルドと、討伐戦レイド・手動コロシアムを公開します。',
    },
    {
      key: 'endgame_forge_enabled',
      title: '町の精錬所（伝説武具）を有効にする',
      desc: '門前町エリシア南東の精錬所と、タイミングゲームによる伝説武具精錬を公開します。',
    },
  ];

  return (
    <div className="space-y-5">
      {/* 3種マスター ON/OFF トグル */}
      <div className="space-y-2.5">
        {toggles.map((t) => {
          const on = settings[t.key];
          return (
            <div key={t.key} className="flex items-center justify-between gap-3 rounded-xl bg-black/30 border border-zinc-800 p-3">
              <div>
                <div className="text-sm font-bold text-white">{t.title}</div>
                <div className="font-tech text-[11px] text-zinc-500">{t.desc}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={t.title}
                onClick={() => onChange(t.key, !on)}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-black border transition ${
                  on
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                }`}
              >
                {on ? 'ON' : 'OFF'}
              </button>
            </div>
          );
        })}
      </div>

      {/* 伝説武具ごとの精錬条件エディタ */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-sm font-bold text-amber-300">
          <Crown className="w-4 h-4" /> 伝説武具ごとの精錬条件・公開設定（全10種）
        </div>
        <p className="font-tech text-[11px] text-zinc-500">
          武具ごとの公開ON/OFF、費用、必要素材、必須所持アイテム（消費されません）、説明メモを調整できます。
        </p>

        <div className="space-y-2">
          {LEGENDARY_RECIPES.map((base) => {
            const def = itemById.get(base.item_id);
            const ov = overrides[base.item_id];
            const enabled = ov?.enabled !== false;
            const cost = ov?.cost_currency ?? base.cost_currency;
            const materials = ov?.materials && ov.materials.length > 0 ? ov.materials : base.materials;
            const conditionNote = ov?.condition_note ?? '';
            const requiredItemId = ov?.required_item_id ?? '';
            const isOpen = openId === base.item_id;

            const patch = (partial: Partial<LegendaryRecipeOverride>) => {
              setOverride(base.item_id, {
                enabled,
                cost_currency: cost,
                materials: materials.map((m) => ({ ...m })),
                condition_note: conditionNote,
                required_item_id: requiredItemId || null,
                ...partial,
              });
            };

            return (
              <div key={base.item_id} className="rounded-xl bg-black/35 border border-zinc-800 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpenId(isOpen ? null : base.item_id)}
                    className="flex items-center gap-2 text-left min-w-0 flex-1"
                  >
                    {isOpen ? <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />}
                    <span className="font-bold text-sm truncate" style={{ color: def?.color ?? '#fde047' }}>
                      {def?.name ?? base.item_id}
                    </span>
                    {!enabled && <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">非公開</span>}
                    {ov && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">カスタム</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ enabled: !enabled })}
                    className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      enabled ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-zinc-900 border-zinc-700 text-zinc-500'
                    }`}
                  >
                    {enabled ? '出す' : '出さない'}
                  </button>
                </div>

                {isOpen && (
                  <div className="px-3 pb-3 pt-2 border-t border-zinc-800/80 space-y-3">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="font-tech text-[11px] text-zinc-400">費用（{currencyName}）</span>
                        <input
                          type="number"
                          min={0}
                          max={9999999}
                          className={inputCls}
                          value={cost}
                          onChange={(e) => patch({ cost_currency: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                        />
                      </label>
                      <label className="block">
                        <span className="font-tech text-[11px] text-zinc-400">必須所持アイテム（任意・消費しません）</span>
                        <select
                          className={inputCls}
                          value={requiredItemId}
                          onChange={(e) => patch({ required_item_id: e.target.value || null })}
                        >
                          <option value="">なし</option>
                          {BASE_ITEM_DEFS.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}（{it.id}）
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="block">
                      <span className="font-tech text-[11px] text-zinc-400">解放条件メモ（プレイヤーに表示）</span>
                      <input
                        type="text"
                        maxLength={120}
                        placeholder="例: 迷宮B10F到達やイベント達成後に精錬"
                        className={inputCls}
                        value={conditionNote}
                        onChange={(e) => patch({ condition_note: e.target.value })}
                      />
                    </label>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-tech text-[11px] text-zinc-400">必要素材（消費されます）</span>
                        <button
                          type="button"
                          onClick={() =>
                            patch({
                              materials: [...materials, { item_id: materialItems[0]?.id ?? 'enhance_crystal', qty: 1 }],
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 font-bold"
                        >
                          <Plus className="w-3 h-3" /> 素材追加
                        </button>
                      </div>
                      {materials.map((m, idx) => (
                        <div key={`${m.item_id}-${idx}`} className="flex items-center gap-2">
                          <select
                            className={inputCls}
                            value={m.item_id}
                            onChange={(e) => {
                              const next = materials.map((x, i) => (i === idx ? { ...x, item_id: e.target.value } : x));
                              patch({ materials: next });
                            }}
                          >
                            {materialItems.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            className="w-20 shrink-0 bg-black/50 border border-zinc-700/80 rounded-lg px-2 py-1.5 text-xs text-white text-center"
                            value={m.qty}
                            onChange={(e) => {
                              const next = materials.map((x, i) =>
                                i === idx ? { ...x, qty: Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))) } : x
                              );
                              patch({ materials: next });
                            }}
                          />
                          <button
                            type="button"
                            disabled={materials.length <= 1}
                            onClick={() => patch({ materials: materials.filter((_, i) => i !== idx) })}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-rose-900/50 text-zinc-400 hover:text-rose-300 disabled:opacity-30"
                            aria-label="素材を削除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {ov && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setOverride(base.item_id, null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300"
                        >
                          <RotateCcw className="w-3 h-3" /> 初期設定に戻す
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
