'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Save, AlertCircle, Settings, Dices, Coins, Cherry, Spade, Disc, Trophy, ArrowUpDown } from 'lucide-react';
import { motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { buildPieData, settingsForSave, settingsFromApi, type HorseChartType, type RouletteChartType } from './settings';
import { BlackjackTab, ChinchiroTab, CoinflipTab, CommonTab, HorseTab, RouletteTab, SlotTab } from './GameTabs';
import HighLowTab from './HighLowTab';
import ProbabilityChart from './ProbabilityChart';
import PanelSender from './PanelSender';

/**
 * ギャンブル設定ページ。タブごとの入力欄は GameTabs・HighLowTab、右側のグラフは ProbabilityChart、
 * パネルの設置は PanelSender、値の既定値や保存する形は settings.ts にある。
 */
export default function GamblingSettingsPage() {
  const params = useParams();
  const guildId = params.guild_id as string;
  
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('common');
  const [rouletteChartType, setRouletteChartType] = useState<RouletteChartType>('2x');
  const [horseChartType, setHorseChartType] = useState<HorseChartType>('tan');
  const [channels, setChannels] = useState<any[]>([]);

  useEffect(() => {
    Promise.all([
      fetch(`/api/guilds/${guildId}/gambling`).then(res => res.ok ? res.json() : { error: true }),
      fetch(`/api/guilds/${guildId}/channels`).then(res => res.ok ? res.json() : [])
    ]).then(([data, channelsData]: [any, any]) => {
        if (!data.error) {
          setSettings(settingsFromApi(data));
        }
        if (!channelsData.error && Array.isArray(channelsData)) {
          setChannels(channelsData.filter((c: any) => [0, 5, 11, 12, 15].includes(c.type)));
        }
      })
      .catch(err => {
        console.error(err);
        setError('データの取得に失敗しました');
      })
      .finally(() => setLoading(false));
  }, [guildId]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/guilds/${guildId}/gambling`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsForSave(settings)),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        const msg = data.error || '保存に失敗しました';
        setError(`設定の保存に失敗しました: ${msg}`);
        toast.error(`保存に失敗しました: ${msg}`);
        return;
      }
      toast.success('設定を保存しました！');
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || String(err);
      setError(`設定の保存に失敗しました: ${msg}`);
      toast.error(`保存に失敗しました: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const updateSetting = (key: string, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64 text-purple-400">Loading...</div>;
  }

  const tabs = [
    { id: 'common', label: '共通設定', icon: Settings },
    { id: 'chinchiro', label: 'チンチロ', icon: Dices },
    { id: 'coinflip', label: 'コイントス', icon: Coins },
    { id: 'slot', label: 'スロット', icon: Cherry },
    { id: 'blackjack', label: 'ブラックジャック', icon: Spade },
    { id: 'roulette', label: 'ルーレット', icon: Disc },
    { id: 'horse', label: '競馬', icon: Trophy },
    { id: 'highlow', label: 'High & Low', icon: ArrowUpDown },
  ];

  const pieData = buildPieData(activeTab, settings, rouletteChartType, horseChartType);
  const field = { settings, updateSetting };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <div className="flex justify-between items-center bg-gray-900/80 p-6 rounded-2xl border border-purple-500/20 backdrop-blur-sm sticky top-0 z-10 shadow-2xl">
        <div>
          <h1 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-600 flex items-center gap-3">
            <Dices className="text-purple-500" size={32} />
            ギャンブル設定
          </h1>
          <p className="text-gray-400 mt-2 text-sm">各ゲームの確率バランスや配当倍率、1日の利用制限をカスタマイズします。</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center space-x-2 px-8 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl shadow-[0_0_15px_rgba(139,92,246,0.5)] transition-all disabled:opacity-50 font-bold"
        >
          <Save size={20} />
          <span>{saving ? '保存中...' : '設定を保存'}</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-4 rounded-xl flex items-center space-x-3">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map(t => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center space-x-2 px-5 py-3 rounded-lg transition-all font-medium ${
                isActive 
                ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30' 
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-200'
              }`}
            >
              <Icon size={18} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Side: Inputs */}
        <div className="lg:col-span-2 space-y-6">
          <motion.div 
            key={activeTab}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-gradient-to-br from-gray-900 to-gray-800 border border-gray-700/50 rounded-2xl p-6 shadow-xl"
          >
            {activeTab === 'common' && <CommonTab {...field} />}
            {activeTab === 'chinchiro' && <ChinchiroTab {...field} />}
            {activeTab === 'coinflip' && <CoinflipTab {...field} />}
            {activeTab === 'slot' && <SlotTab {...field} />}
            {activeTab === 'blackjack' && <BlackjackTab {...field} />}
            {activeTab === 'roulette' && <RouletteTab {...field} />}
            {activeTab === 'horse' && <HorseTab {...field} />}
            {activeTab === 'highlow' && <HighLowTab {...field} />}
          </motion.div>
        </div>

        {/* Right Side: Pie Chart */}
        {activeTab !== 'common' && pieData.length > 0 && (
          <ProbabilityChart
            activeTab={activeTab}
            pieData={pieData}
            rouletteChartType={rouletteChartType}
            setRouletteChartType={setRouletteChartType}
            horseChartType={horseChartType}
            setHorseChartType={setHorseChartType}
          />
        )}
      </div>

      {/* ギャンブルパネルの設置 */}
      <PanelSender guildId={guildId} channels={channels} />
    </div>
  );
}
