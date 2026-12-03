'use client';

import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, Legend, ResponsiveContainer } from 'recharts';
import { COLORS, type HorseChartType, type RouletteChartType } from './settings';

/** 右側の「現在の確率バランス」の円グラフ（ルーレット・競馬は賭け方を切り替えられる）。 */
export default function ProbabilityChart({ activeTab, pieData, rouletteChartType, setRouletteChartType, horseChartType, setHorseChartType }: {
  activeTab: string;
  pieData: { name: string; value: number }[];
  rouletteChartType: RouletteChartType;
  setRouletteChartType: (t: RouletteChartType) => void;
  horseChartType: HorseChartType;
  setHorseChartType: (t: HorseChartType) => void;
}) {
  return (
    <div className="lg:col-span-1">
      <div className="bg-gradient-to-b from-gray-900 to-gray-950 border border-gray-700/50 rounded-2xl p-6 shadow-2xl sticky top-28">
        <h3 className="text-center text-lg font-bold text-purple-400 mb-2">現在の確率バランス</h3>
        {activeTab === 'roulette' && (
          <div className="flex justify-center gap-2 mb-4">
            {(['2x', '3x', '36x'] as const).map(type => (
              <button
                key={type}
                onClick={() => setRouletteChartType(type)}
                className={`px-3 py-1 text-xs font-bold rounded-full transition-colors ${
                  rouletteChartType === type 
                  ? 'bg-purple-600 text-white' 
                  : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                }`}
              >
                {type === '2x' ? '2倍賭け' : type === '3x' ? '3倍賭け' : '1点賭け'}
              </button>
            ))}
          </div>
        )}
        {activeTab === 'horse' && (
          <div className="flex justify-center gap-2 mb-4">
            {(['tan', 'fuku'] as const).map(type => (
              <button
                key={type}
                onClick={() => setHorseChartType(type)}
                className={`px-3 py-1 text-xs font-bold rounded-full transition-colors ${
                  horseChartType === type 
                  ? 'bg-purple-600 text-white' 
                  : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                }`}
              >
                {type === 'tan' ? '🥇 単勝' : '🥉 複勝'}
              </button>
            ))}
          </div>
        )}
        <p className="text-center text-xs text-gray-500 mb-6">設定値の合計が100%になるように調整してください。</p>

        <div className="h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={2}
                dataKey="value"
                stroke="none"
                animationDuration={800}
              >
                {pieData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <RechartsTooltip 
                formatter={(value: any) => [`${(Number(value) * 100).toFixed(2)}%`, '確率']}
                contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '8px', color: '#fff' }}
              />
              <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '12px', color: '#9ca3af' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-4 pt-4 border-t border-gray-800">
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-400">合計確率:</span>
            <span className={`font-bold ${pieData.reduce((a, b) => a + b.value, 0) > 1.01 || pieData.reduce((a, b) => a + b.value, 0) < 0.99 ? 'text-red-400' : 'text-green-400'}`}>
              {(pieData.reduce((a, b) => a + b.value, 0) * 100).toFixed(2)}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
