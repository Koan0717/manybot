'use client';

import { useState } from 'react';
import ChannelSelect from '@/components/ChannelSelect';
import { toast } from 'react-hot-toast';

/** 指定したチャンネルやフォーラムに、ギャンブルを遊ぶためのパネルを送信する欄。 */
export default function PanelSender({ guildId, channels }: { guildId: string; channels: any[] }) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [selectedGameType, setSelectedGameType] = useState<string>('chinchiro');
  const [sendingPanel, setSendingPanel] = useState(false);

  const sendGamblingPanel = async () => {
    if (!selectedChannelId) {
      toast.success('送信先のチャンネルを選択してください');
      return;
    }
    
    const selectedChannel = channels.find(c => c.id === selectedChannelId);
    
    setSendingPanel(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/gambling/panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          channel_id: selectedChannelId, 
          channel_type: selectedChannel?.type,
          game_type: selectedGameType
        })
      });
      
      if (res.ok) {
        toast.success('ギャンブルパネルを送信しました！');
        setSelectedChannelId('');
      } else {
        const data = await res.json();
        toast.error(`送信に失敗しました: ${data.error || '不明なエラー'}`);
      }
    } catch (e) {
      toast.error('エラーが発生しました');
    } finally {
      setSendingPanel(false);
    }
  };

  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl mt-8 mb-12">
      <h2 className="text-xl font-bold text-white mb-4">ギャンブルパネルの設置</h2>
      <p className="text-zinc-400 mb-6 text-sm">
        指定したチャンネルやフォーラムに、ユーザーがギャンブルを遊ぶためのパネル（ボタン付きメッセージ）を送信します。<br/>
        フォーラムを選択した場合は自動的に新しいスレッドが作成されてパネルが設置されます。
      </p>
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-end">
        <div className="flex-1 w-full max-w-[200px]">
          <label className="block text-sm font-medium text-zinc-400 mb-2">ゲーム種類</label>
          <select
            value={selectedGameType}
            onChange={(e) => setSelectedGameType(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-[11px] text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          >
            <option value="chinchiro">🎲 チンチロリン</option>
            <option value="coinflip">🪙 コイントス</option>
            <option value="slot">🎰 スロット</option>
            <option value="blackjack">🃏 ブラックジャック</option>
            <option value="roulette">🎡 ルーレット</option>
            <option value="horse">🏇 競馬</option>
            <option value="highlow">🃏 High & Low</option>
          </select>
        </div>
        <div className="flex-1 w-full">
          <label className="block text-sm font-medium text-zinc-400 mb-2">送信先チャンネル</label>
          <ChannelSelect
            label="送信先チャンネル"
            placeholder="チャンネルを検索・選択..."
            value={selectedChannelId}
            onChange={(id) => setSelectedChannelId(id || '')}
            channels={channels}
            multiple={false}
          />
        </div>
        <button
          onClick={sendGamblingPanel}
          disabled={sendingPanel || !selectedChannelId}
          className="w-full sm:w-auto bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-2.5 rounded-lg font-bold shadow-lg transition-all"
        >
          {sendingPanel ? '送信中...' : 'パネルを送信'}
        </button>
      </div>
    </div>
  );
}
