'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircuitBoard } from 'lucide-react';
import CircleSection from './_home/CircleSection';
import ConnectionStatus from './_home/ConnectionStatus';
import DoumoriSection from './_home/DoumoriSection';
import GuildList from './_home/GuildList';
import MinecraftSection from './_home/MinecraftSection';
import RpgSection from './_home/RpgSection';
import { ConnStatus, Guild } from './_home/types';

export default function Home() {
  const router = useRouter();
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<{ supabase: ConnStatus; render: ConnStatus; clientId: string | null } | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  useEffect(() => {
    fetch('/api/system/status')
      .then(res => res.json())
      // 認証エラーなどで { error } が返ってきたときは「取得できなかった」扱いにする（そのまま入れると表示で落ちる）
      .then(data => setStatus(data?.supabase && data?.render ? data : null))
      .catch(() => setStatus(null))
      .finally(() => setStatusLoading(false));
  }, []);

  useEffect(() => {
    // Check authentication status to handle sub-account redirection
    fetch('/api/auth/check')
      .then(res => res.json())
      .then(authData => {
        if (authData.authenticated && authData.user && authData.user.guild_id) {
          // It's a sub-account bound to a specific guild / bot, redirect them immediately
          if (authData.user.bot_id) {
            router.push(`/dashboard/bot/${authData.user.bot_id}/${authData.user.guild_id}`);
          } else {
            router.push(`/dashboard/${authData.user.guild_id}`);
          }
          return;
        }

        // Otherwise, it's a super admin, fetch guilds list
        fetch('/api/guilds')
          .then(res => res.json())
          .then(data => {
            if (data.error) {
              setError(data.error);
            } else {
              setGuilds(data);
            }
          })
          .catch(err => {
            setError('サーバー一覧の取得に失敗しました。');
          })
          .finally(() => setLoading(false));
      })
      .catch(() => setLoading(false));
  }, [router]);

  const handleSelectGuild = (guildId: string) => {
    router.push(`/dashboard/${guildId}`);
  };

  return (
    <main className="min-h-screen flex flex-col items-center p-6 md:p-10 bg-zinc-950 text-white relative overflow-hidden mecha-grid-bg">
      {/* Background decoration */}
      <div className="absolute top-[-10%] right-[-5%] w-[500px] h-[500px] bg-red-600/8 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-[500px] h-[500px] bg-cyan-600/8 rounded-full blur-[120px] pointer-events-none" />

      <div className="max-w-4xl w-full mx-auto relative z-10">
        {/* Header */}
        <div className="flex flex-col items-center text-center mb-10 mt-6">
          <div className="inline-flex items-center justify-center w-16 h-16 mecha-clip bg-gradient-to-br from-red-600 to-red-900 shadow-lg shadow-red-900/40 mb-5 border border-red-500/30">
            <CircuitBoard className="w-8 h-8 text-white" />
          </div>
          <div className="flex items-center gap-2 mb-2">
            <span className="mecha-led w-2 h-2 rounded-full bg-red-500 text-red-500"></span>
            <span className="font-tech text-[11px] tracking-[0.25em] text-red-500/80 uppercase">System // Guild Select</span>
          </div>
          <h1 className="font-mecha text-3xl md:text-4xl font-black tracking-tight text-white">Many bot Dashboard</h1>
          <p className="font-tech text-zinc-500 mt-2 text-sm">管理するサーバーを選択してください</p>
        </div>

        <ConnectionStatus status={status} statusLoading={statusLoading} />

        <GuildList guilds={guilds} loading={loading} error={error} onSelect={handleSelectGuild} />

        <MinecraftSection guilds={guilds} />

        <RpgSection guilds={guilds} loading={loading} />

        <CircleSection guilds={guilds} loading={loading} />

        <DoumoriSection guilds={guilds} loading={loading} />
      </div>

    </main>
  );
}