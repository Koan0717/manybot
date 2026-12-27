import { durationCategories, type RoomToggles } from './roomSettings';

/** 利用可能時間ボタンの表示制限（一般宿 / 高級宿 / ゲームVC / 賭博VC）。 */
export default function DurationButtonsSection({ toggles, saving, handleSavePrices, handleDurationToggle }: {
  toggles: RoomToggles;
  saving: boolean;
  handleSavePrices: () => void;
  handleDurationToggle: (keys: readonly string[], targetKey: string, checked: boolean) => void;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
      <div className="flex justify-between items-center mb-6 border-b border-zinc-700 pb-2">
        <div>
          <h2 className="text-xl font-bold text-white">利用可能時間ボタン設定</h2>
          <p className="text-xs text-zinc-400 mt-1">一般宿・高級宿（12時間/24時間）、ゲームVC（2時間/6時間/12時間）、賭博VC（6時間/12時間）ごとに、購入時・延長時に表示する時間ボタンを個別にON/OFFできます。</p>
        </div>
        <button
          onClick={handleSavePrices}
          disabled={saving}
          className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-50 text-white px-6 py-2 rounded font-bold shadow-lg transition-colors text-sm whitespace-nowrap ml-4"
        >
          {saving ? '保存中...' : '設定を保存'}
        </button>
      </div>

      {durationCategories.map((cat, idx) => {
        const keys = cat.options.map(o => o.key);
        const gridCols = cat.options.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2';
        return (
          <div key={cat.key} className={idx < durationCategories.length - 1 ? 'mb-6' : ''}>
            <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
              <span className={cat.color}>■</span> {cat.label}の時間ボタン設定
            </h3>
            <div className={`grid grid-cols-1 ${gridCols} gap-4`}>
              {cat.options.map(opt => {
                const isOff = Boolean((toggles as any)[opt.key]);
                const durLabel = String(opt.hours);
                const otherLabels = cat.options.filter(o => o.key !== opt.key).map(o => `${o.hours}時間`).join('・');
                return (
                  <div key={opt.key} className="bg-zinc-900 border border-zinc-700 rounded-lg p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-sm text-white flex items-center gap-2 flex-wrap">
                          <span>{durLabel}時間ボタンをOFF</span>
                          {isOff && (
                            <span className="text-xs bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded font-mono">
                              非表示
                            </span>
                          )}
                        </h4>
                        <p className="text-xs text-zinc-400 mt-1">
                          OFF時: {cat.label}購入時に{durLabel}時間が出ず、<strong className="text-zinc-200">{otherLabels}</strong>から選択。
                        </p>
                      </div>
                      <label className="flex items-center cursor-pointer ml-4">
                        <div className="relative">
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={isOff}
                            onChange={(e) => handleDurationToggle(keys, opt.key, e.target.checked)}
                          />
                          <div className={`block w-14 h-8 rounded-full transition-colors ${isOff ? 'bg-amber-500' : 'bg-zinc-600'}`}></div>
                          <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${isOff ? 'transform translate-x-6' : ''}`}></div>
                        </div>
                        <div className="ml-3 text-zinc-300 font-medium whitespace-nowrap text-sm">
                          {isOff ? 'OFF中' : '通常'}
                        </div>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
