import Link from 'next/link';
import { moduleCategories } from './moduleCategories';
import { StatusData } from './types';
import { CheckCircle2, XCircle, Loader2, ExternalLink } from 'lucide-react';

/** 全機能モジュールの設定・連携状況（カテゴリ別のカード。押すと各設定画面へ） */
export default function ModuleGrid({ guildId, data, loading }: { guildId: string; data: StatusData | null; loading: boolean }) {
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h2 className="font-mecha text-sm font-bold tracking-wider text-cyan-400 uppercase flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
          全機能モジュールの設定・連携状況 (All Feature Modules)
        </h2>
        <span className="font-tech text-xs text-zinc-500">カードをクリックすると各設定画面を開きます</span>
      </div>

      {moduleCategories(guildId).map((category) => (
        <div key={category.category} className="space-y-3">
          <h3 className="font-mecha text-xs font-bold text-zinc-400 tracking-wider uppercase border-l-2 border-cyan-500 pl-2.5">
            // {category.category}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {category.items.map((mod) => {
              const Icon = mod.icon;
              const status = data?.modules[mod.key];
              const isConfigured = status?.configured ?? false;
              const hasError = !!status?.error;

              return (
                <Link
                  key={mod.key}
                  href={mod.path}
                  className={`mecha-clip-sm hover:bg-neutral-800/90 border hover:border-cyan-500/50 p-4 transition-all duration-200 group flex flex-col justify-between relative overflow-hidden ${
                    hasError
                      ? 'bg-red-950/30 border-red-800/60'
                      : 'bg-neutral-900/90 border-zinc-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                          hasError
                            ? 'bg-red-950/80 border border-red-700/60 text-red-400'
                            : isConfigured
                            ? 'bg-cyan-950/80 border border-cyan-700/60 text-cyan-400'
                            : 'bg-zinc-800 text-zinc-500'
                        }`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <h4 className="font-mecha text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                          {mod.name}
                        </h4>
                      </div>

                      {loading ? (
                        <span className="font-tech text-xs text-zinc-500 flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                        </span>
                      ) : hasError ? (
                        <span className="inline-flex items-center gap-1 font-tech text-xs text-red-400 bg-red-950/60 border border-red-700 px-2 py-0.5 rounded font-bold">
                          <XCircle className="w-3 h-3" /> エラー
                        </span>
                      ) : isConfigured ? (
                        <span className="inline-flex items-center gap-1 font-tech text-xs text-green-400 bg-green-950/60 border border-green-800 px-2 py-0.5 rounded font-bold">
                          <CheckCircle2 className="w-3 h-3" /> 連携中
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-tech text-xs text-zinc-500 bg-zinc-800 border border-zinc-700 px-2 py-0.5 rounded font-medium">
                          未設定
                        </span>
                      )}
                    </div>

                    <p className="font-tech text-xs text-zinc-400 mb-3 leading-relaxed">
                      {mod.desc}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-zinc-800/80 flex items-center justify-between text-xs">
                    <span className={`font-tech truncate pr-2 ${
                      hasError ? 'text-red-400' : 'text-zinc-300'
                    }`} title={hasError ? status?.error : undefined}>
                      {loading ? '読み込み中...' : hasError ? `⚠ ${status?.error || 'エラーが発生しました'}` : (status?.summary || '状態確認済み')}
                    </span>
                    <span className="font-tech text-cyan-400 group-hover:translate-x-0.5 transition-transform flex items-center gap-1 flex-shrink-0 font-bold">
                      設定へ <ExternalLink className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
