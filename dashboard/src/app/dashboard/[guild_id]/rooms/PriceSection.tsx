
/** 部屋の種類・利用時間ごとの基本料金。 */
export default function PriceSection({ prices, saving, handleSavePrices, handlePriceChange }: {
  prices: any;
  saving: boolean;
  handleSavePrices: () => void;
  handlePriceChange: (roomType: string, duration: string, newPrice: string) => void;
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
    </div>
  );
}
