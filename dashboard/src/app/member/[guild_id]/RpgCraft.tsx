'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Hammer, Loader2 } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import type { RpgRecipe } from '@/lib/rpg/crafting';
import { RPG_RANK_LABELS, rankAtLeast, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';

interface CraftData {
  recipes: RpgRecipe[];
  items: Record<string, RpgItemDef>;
  have: Record<string, number>;
  rank: RpgRank;
  balance: number;
  currency_name: string;
}

/**
 * RPG の「工房」。素材を使ってレシピで品物を作る。
 * reloadKey が変わったら読み直す（素材が増えた・減ったとき）。作れたら onCrafted を呼ぶ。
 */
export default function RpgCraft({ guildId, reloadKey, onCrafted }: { guildId: string; reloadKey?: number; onCrafted?: () => void }) {
  const [data, setData] = useState<CraftData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/craft`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setData(d);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`工房を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const name = (id: string) => data?.items[id]?.name ?? id;

  const make = async (r: RpgRecipe) => {
    if (!data) return;
    const costText = r.cost > 0 ? `（${r.cost.toLocaleString('ja-JP')} ${data.currency_name} かかります）` : '';
    if (!confirm(`${name(r.output.item_id)}を作りますか？${costText}`)) return;
    setBusy(r.id);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/craft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipe_id: r.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(d.item?.type === 'tome' ? `${d.item.name}ができました。持ち物から使って魔法を覚えられます` : `${d.item?.name ?? '品物'}ができました`);
      onCrafted?.();
    } catch (e: any) {
      toast.error(e.message);
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Hammer className="w-4 h-4 text-orange-300" /> 工房（素材から作る）
        </div>
        {data && (
          <div className="text-xs text-zinc-400">
            所持 <span className="text-white font-bold">{data.balance.toLocaleString('ja-JP')}</span> {data.currency_name}
          </div>
        )}
      </div>
      {error && !data ? (
        <div className="flex items-center justify-between gap-2 text-xs text-rose-300 py-2">
          <span>読み込めませんでした: {error}</span>
          <button type="button" onClick={load} className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold">
            再読み込み
          </button>
        </div>
      ) : !data ? (
        <div className="flex justify-center py-4 text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : data.recipes.length === 0 ? (
        <p className="text-xs text-zinc-400">今は作れるレシピがありません。</p>
      ) : (
        <ul className="space-y-2">
          {data.recipes.map((r) => {
            const enough = r.inputs.every((i) => (data.have[i.item_id] ?? 0) >= i.qty);
            const rankOk = rankAtLeast(data.rank, r.min_rank);
            const reason = !rankOk
              ? `${RPG_RANK_LABELS[r.min_rank]}以上で作れます`
              : !enough
                ? '素材が足りません'
                : data.balance < r.cost
                  ? '通貨が足りません'
                  : '';
            const out = data.items[r.output.item_id];
            return (
              <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: out?.color ?? '#888' }} />
                    <span className="truncate">
                      {name(r.output.item_id)}
                      {r.output.qty > 1 ? ` ×${r.output.qty}` : ''}
                    </span>
                  </span>
                  <span className="block text-[11px] text-zinc-400">
                    {r.inputs.map((i) => {
                      const h = data.have[i.item_id] ?? 0;
                      return (
                        <span key={i.item_id} className={`mr-2 ${h >= i.qty ? 'text-emerald-300' : 'text-zinc-500'}`}>
                          {name(i.item_id)} {h}/{i.qty}
                        </span>
                      );
                    })}
                    {r.cost > 0 && (
                      <span className="text-amber-200">
                        {r.cost.toLocaleString('ja-JP')} {data.currency_name}
                      </span>
                    )}
                  </span>
                  {reason && <span className="block text-[11px] text-zinc-500">{reason}</span>}
                </span>
                <button
                  onClick={() => make(r)}
                  disabled={!!reason || busy !== null}
                  aria-label={`${name(r.output.item_id)}を作る`}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white"
                >
                  {busy === r.id && <Loader2 className="w-3 h-3 animate-spin" />} 作る
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
