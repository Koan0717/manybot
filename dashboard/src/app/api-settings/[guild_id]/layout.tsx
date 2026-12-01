'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { ArrowLeft, BellRing, BookOpen, KeyRound } from 'lucide-react';

/**
 * API設定ダッシュボード。サーバーごとに APIキーの発行と API通知の既定を設定する。
 * キーは発行したサーバーでしか使えない（lib/apiKeys.ts の requireApiKey）。
 */
export default function ApiSettingsLayout({ children }: { children: React.ReactNode }) {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const pathname = usePathname();
  const [guild, setGuild] = useState<{ name: string; icon: string | null } | null>(null);

  useEffect(() => {
    fetch('/api/guilds')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        const g = Array.isArray(list) ? list.find((x: any) => String(x.id) === guildId) : null;
        if (g) setGuild({ name: g.name, icon: g.icon });
      })
      .catch(() => {});
  }, [guildId]);

  const nav = [
    { href: `/api-settings/${guildId}`, label: 'APIキー', icon: KeyRound },
    { href: `/api-settings/${guildId}/notify`, label: 'API通知', icon: BellRing },
    { href: `/api-settings/${guildId}/docs`, label: '使い方', icon: BookOpen },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(167,139,250,0.10),transparent_60%)]" />

      <header className="relative z-10 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 md:px-6 h-16 flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white rounded-md px-2 py-1.5 hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">サーバー選択</span>
          </Link>
          <div className="w-px h-6 bg-zinc-800" />
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-700 flex items-center justify-center shadow-lg shadow-violet-900/40 flex-shrink-0">
            <KeyRound className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] tracking-[0.2em] text-violet-400/80 uppercase">API Settings</div>
            <div className="font-bold text-sm truncate">API設定</div>
          </div>
          {guild && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 min-w-0">
              {guild.icon ? (
                <img src={`https://cdn.discordapp.com/icons/${guildId}/${guild.icon}.png`} alt="" className="w-6 h-6 rounded-full" />
              ) : (
                <div className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center text-[10px] font-bold">{guild.name.charAt(0)}</div>
              )}
              <span className="truncate max-w-[140px] sm:max-w-[220px]">{guild.name}</span>
            </div>
          )}
        </div>
      </header>

      <div className="relative z-10 max-w-6xl mx-auto px-4 md:px-6 py-6 md:py-8 flex flex-col md:flex-row gap-6">
        <nav className="md:w-56 flex-shrink-0">
          <div className="flex md:flex-col gap-1.5 overflow-x-auto md:sticky md:top-6">
            {nav.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-violet-500/15 text-violet-200 ring-1 ring-violet-500/40'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/70'
                  }`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
                </Link>
              );
            })}
          </div>
          <p className="hidden md:block text-[11px] text-zinc-500 leading-relaxed mt-4 px-1">
            ここで発行したAPIキーは、このサーバーでだけ使えます。別のサーバーのキーは使えません。
          </p>
        </nav>
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
