import type { Dispatch, SetStateAction } from 'react';
import type { RoomToggles } from './roomSettings';

/** ロール別の特別料金と、本・準メンバーの宿無料化・画面共有・評価落ちの書き込みのスイッチ。 */
export default function RolePriceSection({ toggles, setToggles, rolePrices, handleRolePriceChange }: {
  toggles: RoomToggles;
  setToggles: Dispatch<SetStateAction<RoomToggles>>;
  rolePrices: any;
  handleRolePriceChange: (roleKey: string, roomType: string, duration: string, newPrice: string) => void;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mb-8">
      <h2 className="text-xl font-bold text-white mb-6 border-b border-zinc-700 pb-2">ロール別特別料金設定</h2>
      <p className="text-sm text-zinc-400 mb-6">
        特定のロールを持っているユーザーに対して、基本料金とは異なる特別料金を適用できます。
        スイッチをオンにしたロールの料金設定が優先して適用されます。
      </p>

      {/* --- 本メン・準メン宿無料化設定 --- */}
      <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-4 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg text-white">本・準メンバーの宿無料化</h3>
            <p className="text-sm text-zinc-400 mt-1">
              これを有効にすると、本メンバー・準メンバーが一般宿を作成・延長する際の料金が0になります。（別々価格より優先されます）
            </p>
          </div>
          <label className="flex items-center cursor-pointer ml-4">
            <div className="relative">
              <input type="checkbox" className="sr-only" 
                checked={toggles.ENABLE_FREE_INN_MAIN_SUB}
                onChange={(e) => setToggles({...toggles, ENABLE_FREE_INN_MAIN_SUB: e.target.checked})}
              />
              <div className={`block w-14 h-8 rounded-full transition-colors ${toggles.ENABLE_FREE_INN_MAIN_SUB ? 'bg-red-500' : 'bg-zinc-600'}`}></div>
              <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${toggles.ENABLE_FREE_INN_MAIN_SUB ? 'transform translate-x-6' : ''}`}></div>
            </div>
            <div className="ml-3 text-zinc-300 font-medium whitespace-nowrap">
              {toggles.ENABLE_FREE_INN_MAIN_SUB ? '有効' : '無効'}
            </div>
          </label>
        </div>
      </div>

      {/* --- 画面共有の許可 --- */}
      <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-4 mb-6">
        <h3 className="font-bold text-lg text-white">画面共有の許可</h3>
        <p className="text-sm text-zinc-400 mt-1 mb-4">
          部屋のVCで画面共有できるかどうかを設定します。（ON: 画面共有できる / OFF: 作成者も含めて画面共有できない）
          部屋の中のパネルに「画面共有: できます / できません」と表示されます。変更は、これから作られる部屋から反映されます。
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { key: 'ROOM_STREAM_INN', label: '宿' },
            { key: 'ROOM_STREAM_LUXURY_INN', label: '高級宿' },
            { key: 'ROOM_STREAM_GAME_VC', label: 'ゲームVC' },
            { key: 'ROOM_STREAM_GAMBLE_VC', label: '賭博VC' },
            { key: 'ROOM_STREAM_CUSTOM_VC', label: 'カスタムVC' },
          ].map(({ key, label }) => {
            const on = (toggles as any)[key] !== false;
            return (
              <label key={key} className="flex items-center justify-between cursor-pointer bg-zinc-800/60 border border-zinc-700 rounded-lg px-4 py-3">
                <span className="text-white font-medium">{label}</span>
                <span className="flex items-center">
                  <span className="relative">
                    <input type="checkbox" className="sr-only"
                      checked={on}
                      onChange={(e) => setToggles({ ...toggles, [key]: e.target.checked })}
                    />
                    <span className={`block w-14 h-8 rounded-full transition-colors ${on ? 'bg-green-600' : 'bg-zinc-600'}`}></span>
                    <span className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${on ? 'transform translate-x-6' : ''}`}></span>
                  </span>
                  <span className="ml-3 text-zinc-300 font-medium whitespace-nowrap w-20">{on ? '許可 (ON)' : '禁止 (OFF)'}</span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* --- 評価落ちの宿VCテキスト書き込み設定 --- */}
      <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-4 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg text-white">評価落ちの宿VCテキスト書き込み許可</h3>
            <p className="text-sm text-zinc-400 mt-1">
              評価落ちロールを持つメンバーが、宿VC内のテキストチャンネルに文字を書き込めるかどうかを設定します。（ON: 書き込み許可 / OFF: 書き込み制限）
            </p>
          </div>
          <label className="flex items-center cursor-pointer ml-4">
            <div className="relative">
              <input type="checkbox" className="sr-only" 
                checked={toggles.ROOM_ACCESS_LOW_EVAL_INN_TEXT}
                onChange={(e) => setToggles({...toggles, ROOM_ACCESS_LOW_EVAL_INN_TEXT: e.target.checked})}
              />
              <div className={`block w-14 h-8 rounded-full transition-colors ${toggles.ROOM_ACCESS_LOW_EVAL_INN_TEXT ? 'bg-green-600' : 'bg-zinc-600'}`}></div>
              <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${toggles.ROOM_ACCESS_LOW_EVAL_INN_TEXT ? 'transform translate-x-6' : ''}`}></div>
            </div>
            <div className="ml-3 text-zinc-300 font-medium whitespace-nowrap">
              {toggles.ROOM_ACCESS_LOW_EVAL_INN_TEXT ? '許可 (ON)' : '制限 (OFF)'}
            </div>
          </label>
        </div>
      </div>

      <div className="space-y-6">
        {[
          { key: 'ENABLE_PRICE_MAIN_SUB', roleKey: 'MAIN_SUB_MEMBER_ROLE', label: '本・準メンバーロール' },
          { key: 'ENABLE_PRICE_NEW_MEMBER', roleKey: 'NEW_MEMBER_ROLE', label: '仮メンバーロール' },
          { key: 'ENABLE_PRICE_DOWNGRADE', roleKey: 'DOWNGRADE_ROLE', label: '評価落ちロール' },
          { key: 'ENABLE_PRICE_VIOLATOR', roleKey: 'VIOLATOR_ROLE', label: '違反者ロール' },
        ].map(setting => (
          <div key={setting.key} className="bg-zinc-900 border border-zinc-700 rounded-lg p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-white">{setting.label} 特別料金</h3>
              <label className="flex items-center cursor-pointer">
                <div className="relative">
                  <input type="checkbox" className="sr-only" 
                    checked={toggles[setting.key as keyof typeof toggles]}
                    onChange={(e) => setToggles({...toggles, [setting.key]: e.target.checked})}
                  />
                  <div className={`block w-14 h-8 rounded-full transition-colors ${toggles[setting.key as keyof typeof toggles] ? 'bg-red-500' : 'bg-zinc-600'}`}></div>
                  <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${toggles[setting.key as keyof typeof toggles] ? 'transform translate-x-6' : ''}`}></div>
                </div>
                <div className="ml-3 text-zinc-300 font-medium">
                  {toggles[setting.key as keyof typeof toggles] ? '有効' : '無効'}
                </div>
              </label>
            </div>

            {toggles[setting.key as keyof typeof toggles] && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4 pt-4 border-t border-zinc-700">
                {Object.entries(rolePrices[setting.roleKey]).map(([roomType, durations]: [string, any]) => (
                  <div key={roomType} className="bg-zinc-800 rounded p-3">
                    <h4 className="text-sm font-bold text-zinc-300 mb-2">{roomType}</h4>
                    <div className="space-y-2">
                      {Object.entries(durations).map(([dur, data]: [string, any]) => (
                        <div key={dur} className="flex items-center justify-between text-sm">
                          <span className="text-zinc-400">{dur}時間:</span>
                          <div className="flex items-center">
                            <input 
                              type="number"
                              value={data.price}
                              onChange={e => handleRolePriceChange(setting.roleKey, roomType, dur, e.target.value)}
                              className="w-24 bg-zinc-700 border border-zinc-600 rounded px-2 py-1 text-white focus:outline-none focus:border-red-500 text-right"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
