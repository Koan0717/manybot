import type { Dispatch, SetStateAction } from 'react';
import type { RoomToggles } from './roomSettings';

/** 部屋の種類・利用時間ごとの基本料金と、一般宿の人数追加設定。 */
export default function PriceSection({
  prices,
  saving,
  handleSavePrices,
  handlePriceChange,
  toggles,
  setToggles,
  innExtraMemberPrice,
  setInnExtraMemberPrice,
}: {
  prices: any;
  saving: boolean;
  handleSavePrices: () => void;
  handlePriceChange: (roomType: string, duration: string, newPrice: string) => void;
  toggles: RoomToggles;
  setToggles: Dispatch<SetStateAction<RoomToggles>>;
  innExtraMemberPrice: number;
  setInnExtraMemberPrice: Dispatch<SetStateAction<number>>;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
      <div className="flex justify-between items-center mb-6 border-b border-zinc-700 pb-2">
        <h2 className="text-xl font-bold text-white">料金設定 (価格)</h2>
        <button
          onClick={handleSavePrices}
          disabled={saving}
          className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-50 text-white px-6 py-2 rounded font-bold shadow-lg transition-colors"
        >
          {saving ? '保存中...' : '価格設定を保存'}
        </button>
      </div>
      <p className="text-sm text-zinc-400 mb-6">
        各VCルームの利用料金を設定します。ここで設定・保存した価格は即座に反映されます。
      </p>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {Object.entries(prices).map(([roomType, durations]: [string, any]) => (
          <div key={roomType} className="bg-zinc-900 border border-zinc-700 rounded-lg p-4">
            <h3 className="font-bold text-white mb-3 flex items-center">
              <span className="text-red-500 mr-2">■</span> {roomType}
            </h3>
            <div className="space-y-3">
              {Object.entries(durations).map(([dur, data]: [string, any]) => (
                <div key={dur} className="flex items-center justify-between">
                  <span className="text-sm text-zinc-300 w-24">{dur}時間:</span>
                  <div className="flex items-center flex-1">
                    <input 
                      type="number"
                      value={data.price}
                      onChange={e => handlePriceChange(roomType, dur, e.target.value)}
                      className="w-full bg-zinc-800 border border-zinc-600 rounded px-3 py-1.5 text-white focus:outline-none focus:border-red-500 text-right"
                    />
                    <span className="text-sm text-zinc-400 ml-2">通貨</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* --- 一般宿 人数追加設定 --- */}
      <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-4 mt-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-lg text-white">一般宿の人数追加機能</h3>
            <p className="text-sm text-zinc-400 mt-1">
              一般宿（基本2人）に1人追加する際の料金設定です。有効にすると、ロールに関わらず（無料対象ロールを含む）一律で課金されます。
            </p>
          </div>
          <label className="flex items-center cursor-pointer ml-4 shrink-0">
            <div className="relative">
              <input
                type="checkbox"
                className="sr-only"
                checked={toggles.ENABLE_INN_EXTRA_MEMBER}
                onChange={(e) => setToggles({ ...toggles, ENABLE_INN_EXTRA_MEMBER: e.target.checked })}
              />
              <div className={`block w-14 h-8 rounded-full transition-colors ${toggles.ENABLE_INN_EXTRA_MEMBER ? 'bg-green-600' : 'bg-zinc-600'}`}></div>
              <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${toggles.ENABLE_INN_EXTRA_MEMBER ? 'transform translate-x-6' : ''}`}></div>
            </div>
            <div className="ml-3 text-zinc-300 font-medium whitespace-nowrap">
              {toggles.ENABLE_INN_EXTRA_MEMBER ? '有効 (ON)' : '無効 (OFF)'}
            </div>
          </label>
        </div>
        <div className="mt-4 flex items-center justify-between max-w-md">
          <span className="text-sm text-zinc-300">1人追加ごとの料金:</span>
          <div className="flex items-center flex-1 ml-4">
            <input
              type="number"
              min={0}
              value={innExtraMemberPrice}
              onChange={(e) => setInnExtraMemberPrice(Math.max(0, parseInt(e.target.value, 10) || 0))}
              className="w-full bg-zinc-800 border border-zinc-600 rounded px-3 py-1.5 text-white focus:outline-none focus:border-red-500 text-right"
            />
            <span className="text-sm text-zinc-400 ml-2">通貨</span>
          </div>
        </div>
      </div>
    </div>
  );
}
