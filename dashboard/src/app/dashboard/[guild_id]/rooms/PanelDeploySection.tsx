import type { Dispatch, SetStateAction } from 'react';
import ChannelSelect from '@/components/ChannelSelect';
import type { RoomToggles } from './roomSettings';

/** 部屋作成パネルの設置（遠隔操作）と、パネルごとの利用者・作成先カテゴリーの設定。 */
export default function PanelDeploySection({ panelConfigs, setPanelConfigs, expandedPanels, setExpandedPanels, selectedChannels, setSelectedChannels, deploying, textChannels, categoryChannels, toggles, setToggles, saving, handleSavePrices, handleDeployPanel }: {
  panelConfigs: any;
  setPanelConfigs: Dispatch<SetStateAction<any>>;
  expandedPanels: { [key: string]: boolean };
  setExpandedPanels: Dispatch<SetStateAction<{ [key: string]: boolean }>>;
  selectedChannels: { [key: string]: string };
  setSelectedChannels: Dispatch<SetStateAction<{ [key: string]: string }>>;
  deploying: { [key: string]: boolean };
  textChannels: any[];
  categoryChannels: any[];
  toggles: RoomToggles;
  setToggles: Dispatch<SetStateAction<RoomToggles>>;
  saving: boolean;
  handleSavePrices: () => void;
  handleDeployPanel: (panelType: string) => void;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl">
      <h2 className="text-xl font-bold mb-6 border-b border-zinc-700 pb-2 text-white">パネル設置 (遠隔操作)</h2>
      <p className="text-sm text-zinc-400 mb-6">
        ダッシュボードからDiscordの指定したチャンネルに、部屋作成パネルを設置します。<br/>
        設置したいパネルの種類を選び、チャンネルを指定して「設置」ボタンを押してください。
      </p>

      <div className="space-y-4">
        {[
          { id: 'inn', name: '一般宿作成パネル', desc: '一般宿単独の作成パネル' },
          { id: 'inn_combined', name: '一般宿・高級宿セットパネル', desc: '宿と高級宿の両方のボタンがあるパネル' },
          { id: 'main_inn', name: '本準メン専用の宿パネル', desc: '本/準メンバー専用の一般宿(無料)を作成するパネル' },
          { id: 'main_luxury_inn', name: '本準メン専用の高級宿パネル', desc: '本/準メンバー専用の高級宿を作成するパネル' },
          { id: 'luxury_inn_single', name: '高級宿単体のパネル', desc: '高級宿単独の作成パネル' },
          { id: 'game_vc', name: 'ゲームVC作成パネル', desc: 'ゲームVCを作成するパネル' },
          { id: 'gamble_vc', name: '賭博VC作成パネル', desc: '賭博VCを作成するパネル' },
          { id: 'custom_vc', name: 'カスタムVC作成パネル', desc: '任意の名前・人数のカスタムVCを作成するパネル' },
        ].map(panel => (
          <div key={panel.id} className="bg-zinc-900 rounded border border-zinc-700">
            <div className="flex flex-col md:flex-row items-center justify-between p-4 gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-white text-lg">{panel.name}</h3>
                  {(panelConfigs[panel.id] || panel.id === 'game_vc') && (
                    <button
                      onClick={() => setExpandedPanels(prev => ({ ...prev, [panel.id]: !prev[panel.id] }))}
                      className="text-xs bg-zinc-700 hover:bg-zinc-600 px-2 py-1 rounded text-white transition-colors"
                    >
                      {expandedPanels[panel.id] ? '設定を閉じる' : '設定を開く'}
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-400 mt-1">{panel.desc}</p>
              </div>
            <div className="w-full md:w-64">
              <ChannelSelect
                label="設置先チャンネル"
                placeholder="設置先チャンネル..."
                channels={textChannels}
                value={selectedChannels[panel.id] || ''}
                onChange={(val: any) => setSelectedChannels(prev => ({ ...prev, [panel.id]: val || '' }))}
                multiple={false}
              />
            </div>
              <button
                onClick={() => handleDeployPanel(panel.id)}
                disabled={deploying[panel.id] || !selectedChannels[panel.id]}
                className="w-full md:w-auto bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-700 disabled:text-zinc-500 text-white px-4 py-2 rounded font-bold shadow transition-colors whitespace-nowrap"
              >
                {deploying[panel.id] ? 'リクエスト中...' : 'パネルを設置'}
              </button>
            </div>
            
            {expandedPanels[panel.id] && panelConfigs[panel.id] && (
              <div className="bg-zinc-800/50 p-4 border-t border-zinc-700">
                <h4 className="font-bold text-white mb-4 text-sm">■ {panel.name} の設定</h4>
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-zinc-800 p-3 rounded border border-zinc-700">
                    <span className="text-sm text-white font-bold">仮メンバーの利用を許可</span>
                    <label className="flex items-center cursor-pointer">
                      <div className="relative">
                        <input type="checkbox" className="sr-only" 
                          checked={panelConfigs[panel.id].allowTemp}
                          onChange={(e) => setPanelConfigs((prev: any) => ({ ...prev, [panel.id]: { ...prev[panel.id], allowTemp: e.target.checked } }))}
                        />
                        <div className={`block w-12 h-7 rounded-full transition-colors ${panelConfigs[panel.id].allowTemp ? 'bg-red-500' : 'bg-zinc-600'}`}></div>
                        <div className={`dot absolute left-1 top-1 bg-white w-5 h-5 rounded-full transition-transform ${panelConfigs[panel.id].allowTemp ? 'transform translate-x-5' : ''}`}></div>
                      </div>
                    </label>
                  </div>

                  <div className="flex items-center justify-between bg-zinc-800 p-3 rounded border border-zinc-700">
                    <span className="text-sm text-white font-bold">本・準メンバーの利用を許可</span>
                    <label className="flex items-center cursor-pointer">
                      <div className="relative">
                        <input type="checkbox" className="sr-only" 
                          checked={panelConfigs[panel.id].allowMainSub}
                          onChange={(e) => setPanelConfigs((prev: any) => ({ ...prev, [panel.id]: { ...prev[panel.id], allowMainSub: e.target.checked } }))}
                        />
                        <div className={`block w-12 h-7 rounded-full transition-colors ${panelConfigs[panel.id].allowMainSub ? 'bg-red-500' : 'bg-zinc-600'}`}></div>
                        <div className={`dot absolute left-1 top-1 bg-white w-5 h-5 rounded-full transition-transform ${panelConfigs[panel.id].allowMainSub ? 'transform translate-x-5' : ''}`}></div>
                      </div>
                    </label>
                  </div>

                  <div className="bg-zinc-800 p-3 rounded border border-zinc-700">
                    <span className="block text-sm text-white font-bold mb-2">作成先のカテゴリー</span>
                    <p className="text-xs text-zinc-400 mb-2">指定しない場合は、パネルと同じカテゴリーに部屋が作られます。</p>
                    <ChannelSelect
                      label="作成先のカテゴリー"
                      placeholder="指定なし (パネルと同じカテゴリー)"
                      channels={categoryChannels}
                      value={panelConfigs[panel.id].categoryId || ''}
                      onChange={(val: any) => setPanelConfigs((prev: any) => ({ ...prev, [panel.id]: { ...prev[panel.id], categoryId: val || '' } }))}
                      multiple={false}
                    />
                  </div>
                  
                  <div className="flex justify-end mt-2">
                    <button
                      onClick={handleSavePrices}
                      disabled={saving}
                      className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-50 text-white px-4 py-2 rounded font-bold shadow transition-colors text-sm"
                    >
                      {saving ? '保存中...' : '設定を保存'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {expandedPanels[panel.id] && panel.id === 'game_vc' && (
              <div className="bg-zinc-800/50 p-4 border-t border-zinc-700">
                <h4 className="font-bold text-white mb-4 text-sm">■ {panel.name} の設定</h4>
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-zinc-800 p-3 rounded border border-zinc-700">
                    <div className="pr-4">
                      <span className="text-sm text-white font-bold block">時間指定作成 (1時間単位) を有効化</span>
                      <p className="text-xs text-zinc-400 mt-1">
                        有効にすると、選択画面に「⏱ 時間指定で通話作成」ボタンが表示され、通話名と利用時間（時間単位）を自由入力してVCを作成できるようになります。料金は12時間料金から1時間あたりの単価を算出して計算されます。OFFにすると、いつも通り6時間/12時間ボタンのみの表示に戻ります。
                      </p>
                    </div>
                    <label className="flex items-center cursor-pointer shrink-0">
                      <div className="relative">
                        <input type="checkbox" className="sr-only"
                          checked={toggles.ENABLE_GAME_VC_HOURLY}
                          onChange={(e) => setToggles({ ...toggles, ENABLE_GAME_VC_HOURLY: e.target.checked })}
                        />
                        <div className={`block w-12 h-7 rounded-full transition-colors ${toggles.ENABLE_GAME_VC_HOURLY ? 'bg-red-500' : 'bg-zinc-600'}`}></div>
                        <div className={`dot absolute left-1 top-1 bg-white w-5 h-5 rounded-full transition-transform ${toggles.ENABLE_GAME_VC_HOURLY ? 'transform translate-x-5' : ''}`}></div>
                      </div>
                    </label>
                  </div>

                  <div className="flex justify-end mt-2">
                    <button
                      onClick={handleSavePrices}
                      disabled={saving}
                      className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-50 text-white px-4 py-2 rounded font-bold shadow transition-colors text-sm"
                    >
                      {saving ? '保存中...' : '設定を保存'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
