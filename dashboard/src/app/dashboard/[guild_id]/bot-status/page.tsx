'use client';

import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { Activity, RefreshCw } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import CoreServices from './CoreServices';
import GuildInfoPanel from './GuildInfoPanel';
import ModuleGrid from './ModuleGrid';
import { StatusData } from './types';

export default function BotStatusPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const [data, setData] = useState<StatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadingBot, setReloadingBot] = useState(false);

  const fetchStatus = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/bot-status`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setData(json);
      if (isManual) {
        toast.success('最新の接続状況を取得しました！');
      }
    } catch (e: any) {
      console.error(e);
      if (isManual) {
        toast.error('接続状況の取得に失敗しました。');
      }
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, [guildId]);

  useEffect(() => {
    fetchStatus();
    // 15秒ごとに自動再診断
    const interval = setInterval(() => fetchStatus(), 15000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  // Bot全キャッシュ強制リロード
  const handleForceReload = async () => {
    setReloadingBot(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        toast.success('Botへ設定の強制再同期リクエストを送信しました！数秒内に反映されます。');
        setTimeout(() => fetchStatus(false), 3000);
      } else {
        toast.error('再同期リクエストの送信に失敗しました。');
      }
    } catch {
      toast.error('通信エラーが発生しました。');
    } finally {
      setReloadingBot(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto pb-28 space-y-8">
      {/* ページヘッダー & 右上の更新ボタン */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageHeader
          icon={Activity}
          title="BOT機能接続状況"
          subtitle="Bot本体・データベース・Discord連携および全設定モジュールの稼働状況を総合診断します"
          eyebrow="System Diagnostics // Bot & Service Connectivity"
          tone="cyan"
        />

        {/* 右上の更新ボタン */}
        <div className="flex items-center gap-3 -mt-4 sm:-mt-8 self-end sm:self-auto">
          <button
            onClick={() => fetchStatus(true)}
            disabled={loading || refreshing}
            className="mecha-btn-sheen font-mecha flex items-center gap-2 bg-gradient-to-r from-cyan-600 to-cyan-800 hover:from-cyan-500 hover:to-cyan-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg font-bold shadow-lg shadow-cyan-900/30 transition-all text-sm border border-cyan-400/30"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? '診断中...' : '状況を再診断・更新'}
          </button>
        </div>
      </div>

      <CoreServices data={data} loading={loading} />

      <GuildInfoPanel guildId={guildId} data={data} reloadingBot={reloadingBot} onForceReload={handleForceReload} />

      <ModuleGrid guildId={guildId} data={data} loading={loading} />

      {/* 画面下部の再診断ボタン（左下） */}
      <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-between">
        <button
          onClick={() => fetchStatus(true)}
          disabled={loading || refreshing}
          className="font-tech flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 px-4 py-2.5 rounded-lg text-xs font-bold border border-zinc-700 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? '接続状況を更新中...' : '接続状況を再更新'}
        </button>

        <span className="font-tech text-xs text-zinc-500">
          ※15秒ごとにバックグラウンドで自動診断されています
        </span>
      </div>
    </div>
  );
}
