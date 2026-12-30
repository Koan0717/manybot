'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  MAX_STAMP_PRICE_ITEMS,
  STAMP_PRICE_ITEM_PRESETS,
  newStampPriceItem,
  normalizeStampPrice,
  type StampPriceItem,
} from '@/lib/tickets';

interface StampPriceItemsEditorProps {
  items: StampPriceItem[];
  currencyName: string;
  firstFreeEnabled: boolean;
  onChange: (items: StampPriceItem[]) => void;
  onRemoveItem?: (itemId: string) => void;
}

export default function StampPriceItemsEditor({
  items,
  currencyName,
  firstFreeEnabled,
  onChange,
  onRemoveItem,
}: StampPriceItemsEditorProps) {
  const updateItem = (index: number, patch: Partial<StampPriceItem>) => {
    const next = [...items];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  };

  const moveItem = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const removeItem = (index: number) => {
    const removed = items[index];
    onChange(items.filter((_, i) => i !== index));
    if (removed && onRemoveItem) {
      onRemoveItem(removed.id);
    }
  };

  const addItem = (name = '', price = 0) => {
    if (items.length >= MAX_STAMP_PRICE_ITEMS) return;
    onChange([...items, newStampPriceItem(name, price, true)]);
  };

  const existingNames = new Set(items.map((it) => it.name.trim()));
  const availablePresets = STAMP_PRICE_ITEM_PRESETS.filter((p) => !existingNames.has(p.name));

  return (
    <div className="space-y-3 pt-3 border-t border-amber-800/30">
      <div className="flex items-center justify-between">
        <p className="text-xs text-amber-200 font-bold font-tech">
          制作項目・メニュー別の価格（{items.length} / {MAX_STAMP_PRICE_ITEMS}）
        </p>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-zinc-400 font-tech">
          項目未設定の場合は、下の統一料金または担当者ごとの基本料金のみが使われます。「ポスター」「ヘッダー」などを追加すると、依頼時に種類を選べるようになります。
        </p>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {items.map((item, index) => (
            <div
              key={item.id}
              className="bg-zinc-900/90 border border-zinc-700 rounded-lg p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-amber-400 font-bold text-xs w-6 text-center font-mono">
                  #{index + 1}
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={item.name}
                  aria-label={`項目${index + 1}の名前`}
                  placeholder="例: ポスター"
                  onChange={(e) => updateItem(index, { name: e.target.value })}
                  className="flex-1 min-w-[140px] bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1.5 text-sm text-white focus:outline-none focus:border-amber-500 font-tech"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={item.price}
                    aria-label={`項目${index + 1}の基本料金`}
                    onChange={(e) =>
                      updateItem(index, { price: normalizeStampPrice(e.target.value) })
                    }
                    className="w-28 bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1.5 text-sm text-white text-right font-mono focus:outline-none focus:border-amber-500"
                    placeholder="0"
                  />
                  <span className="text-xs text-zinc-400 whitespace-nowrap font-tech">
                    {currencyName}
                  </span>
                </div>
                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    onClick={() => moveItem(index, -1)}
                    disabled={index === 0}
                    className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                    title="上へ"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(index, 1)}
                    disabled={index === items.length - 1}
                    className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                    title="下へ"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    className="p-1 text-zinc-500 hover:text-red-400"
                    title="削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {firstFreeEnabled && (
                <div className="flex items-center gap-2 pl-8">
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer font-tech">
                    <input
                      type="checkbox"
                      checked={item.first_free_eligible !== false}
                      onChange={(e) =>
                        updateItem(index, { first_free_eligible: e.target.checked })
                      }
                    />
                    初回無料の対象にする
                  </label>
                  {item.first_free_eligible === false && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700 font-tech">
                      初回無料対象外
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {items.length < MAX_STAMP_PRICE_ITEMS && (
        <div className="flex flex-wrap gap-2 pt-1">
          {availablePresets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => addItem(preset.name, preset.price)}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold rounded transition-colors font-tech"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" /> {preset.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => addItem('', 0)}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/60 text-amber-200 text-xs font-bold rounded transition-colors font-tech"
          >
            <Plus className="w-3.5 h-3.5" /> 項目を追加
          </button>
        </div>
      )}
    </div>
  );
}
