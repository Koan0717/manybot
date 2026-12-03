'use client';

import type { Gift } from 'lucide-react';

/** RPG の運営ページで共通に使う見た目と通信 */
export function Section({ icon: Icon, title, children, right }: { icon: typeof Gift; title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="bg-neutral-900/80 border border-violet-900/40 mecha-clip p-5 md:p-6">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="font-mecha text-base font-bold text-white flex items-center gap-2">
          <Icon className="w-4 h-4 text-violet-300" /> {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export const input = 'w-full bg-black/50 border border-zinc-700 focus:border-violet-500 outline-none rounded-lg px-3 py-2 text-sm text-white font-tech';
export const btn = 'font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg disabled:opacity-40';
export const btnPrimary = `${btn} bg-violet-600 hover:bg-violet-500 text-white font-bold`;
export const btnGhost = `${btn} bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white`;

/** 運営 API を呼ぶ。失敗したらサーバーの言葉で例外にする */
export async function adminApi<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

/** 鯖内通貨の名前（RPG設定の GET が返す） */
export async function loadCurrencyName(guildId: string): Promise<string> {
  try {
    const d = await adminApi<{ currency_name?: string }>(`/api/guilds/${guildId}/rpg`);
    return d.currency_name || 'コイン';
  } catch {
    return 'コイン';
  }
}
