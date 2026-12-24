'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Hammer, Loader2 } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import type { RpgRecipe } from '@/lib/rpg/crafting';
import { RPG_RANK_LABELS, rankAtLeast, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';

const RECIPE_PAGE_SIZE = 9;
const RADIAL_MAX = 6;

interface CraftData {
  recipes: RpgRecipe[];
  items: Record<string, RpgItemDef>;
  have: Record<string, number>;
  rank: RpgRank;
  balance: number;
  currency_name: string;
}

/**
 * RPG の「工房」。完成品を中央に置き、周囲に必要な素材アイコンを円形配置（7個以上は下グリッドに自動切替）。
 */
export default function RpgCraft({ guildId, reloadKey, onCrafted }: { guildId: string; reloadKey?: number; onCrafted?: () => void }) {
  const [data, setData] = useState<CraftData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/craft`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setData(d);
      setSelectedId((cur) => (d.recipes?.some((r: RpgRecipe) => r.id === cur) ? cur : d.recipes?.[0]?.id ?? ''));
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`工房を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const itemOf = (id: string): RpgItemDef =>
    data?.items[id] ?? {
      id,
      name: id,
      type: 'material',
      desc: '',
      color: '#888888',
      stats: { hp: 0, atk: 0, mag: 0, def: 0 },
      min_rank: 'none',
      is_active: true,
    };

  const make = async (r: RpgRecipe) => {
    if (!data) return;
    const out = itemOf(r.output.item_id);
    const costText = r.cost > 0 ? `（${r.cost.toLocaleString('ja-JP')} ${data.currency_name} かかります）` : '';
    if (!confirm(`${out.name}を作りますか？${costText}`)) return;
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

  const recipes = data?.recipes ?? [];
  const totalPages = Math.max(1, Math.ceil(recipes.length / RECIPE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRecipes = recipes.slice(safePage * RECIPE_PAGE_SIZE, (safePage + 1) * RECIPE_PAGE_SIZE);
  const active = recipes.find((r) => r.id === selectedId) ?? recipes[0] ?? null;

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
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
      ) : recipes.length === 0 || !active ? (
        <p className="text-xs text-zinc-400">今は作れるレシピがありません。</p>
      ) : (
        <div className="space-y-3">
          {/* レシピ選択マス目 */}
          <div className="grid grid-cols-3 gap-2">
            {pageRecipes.map((r) => {
              const out = itemOf(r.output.item_id);
              const isSelected = active.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={`flex items-center gap-2 p-2 rounded-xl border text-left transition ${
                    isSelected
                      ? 'bg-orange-500/15 border-orange-400/70 text-white'
                      : 'bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                  }`}
                >
                  <RpgItemIcon item={out} size="sm" />
                  <span className="text-xs font-bold leading-tight line-clamp-2">
                    {out.name}
                    {r.output.qty > 1 ? ` ×${r.output.qty}` : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> 前のページ
              </button>
              <span className="text-xs font-bold text-zinc-400">
                {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={safePage >= totalPages - 1}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
              >
                次のページ <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 完成品＋周囲の素材ステージ */}
          {(() => {
            const out = itemOf(active.output.item_id);
            const enough = active.inputs.every((i) => (data.have[i.item_id] ?? 0) >= i.qty);
            const rankOk = rankAtLeast(data.rank, active.min_rank);
            const reason = !rankOk
              ? `${RPG_RANK_LABELS[active.min_rank]}以上で作れます`
              : !enough
                ? '素材が足りません'
                : data.balance < active.cost
                  ? '通貨が足りません'
                  : '';

            const useRadial = active.inputs.length <= RADIAL_MAX;
            const cx = 50;
            const cy = 50;
            const rx = 34;
            const ry = 31;
            const startAngle = active.inputs.length === 2 ? Math.PI : -Math.PI / 2;
            const positioned = active.inputs.map((inp, idx) => {
              const angle = startAngle + (2 * Math.PI * idx) / Math.max(1, active.inputs.length);
              return {
                inp,
                item: itemOf(inp.item_id),
                have: data.have[inp.item_id] ?? 0,
                x: cx + Math.cos(angle) * rx,
                y: cy + Math.sin(angle) * ry,
              };
            });

            return (
              <div className="space-y-3">
                {useRadial ? (
                  <div
                    className="relative h-[480px] rounded-2xl border border-zinc-700/70 overflow-hidden"
                    style={{
                      background: 'radial-gradient(circle at center, rgba(245,158,11,0.12) 0%, rgba(9,9,11,0.96) 70%)',
                    }}
                  >
                    <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(245,158,11,0.18)" strokeWidth="0.4" strokeDasharray="1.5 1.5" />
                      {positioned.map((p) => (
                        <line
                          key={p.inp.item_id}
                          x1={cx}
                          y1={cy}
                          x2={p.x}
                          y2={p.y}
                          stroke="rgba(16,185,129,0.65)"
                          strokeWidth="0.6"
                        />
                      ))}
                    </svg>

                    <div
                      className="absolute z-10 flex flex-col items-center gap-1.5 text-center"
                      style={{ left: `${cx}%`, top: `${cy}%`, transform: 'translate(-50%, -50%)' }}
                    >
                      <div className="rounded-2xl bg-zinc-950">
                        <RpgItemIcon item={out} size="lg" />
                      </div>
                      <div className="px-2 py-0.5 rounded bg-zinc-950/95 text-sm font-black text-white">
                        {out.name}
                        {active.output.qty > 1 ? ` ×${active.output.qty}` : ''}
                      </div>
                      {active.cost > 0 ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          費用 {active.cost.toLocaleString('ja-JP')} {data.currency_name}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">完成品</span>
                      )}
                    </div>

                    {positioned.map((p) => {
                      const ok = p.have >= p.inp.qty;
                      return (
                        <div
                          key={p.inp.item_id}
                          className="absolute z-10 flex flex-col items-center gap-1 text-center w-24"
                          style={{ left: `${p.x}%`, top: `${p.y}%`, transform: 'translate(-50%, -50%)' }}
                        >
                          <div className="rounded-xl bg-zinc-950">
                            <RpgItemIcon item={p.item} size="md" />
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-zinc-950/95 text-[11px] font-bold text-white leading-tight">{p.item.name}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black border bg-zinc-950/90 ${
                              ok ? 'text-emerald-300 border-emerald-500/50' : 'text-rose-300 border-rose-500/45'
                            }`}
                          >
                            {p.have}/{p.inp.qty}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-zinc-700/70 bg-zinc-950/80 p-4 space-y-4">
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <RpgItemIcon item={out} size="lg" />
                      <div className="text-sm font-black text-white">
                        {out.name}
                        {active.output.qty > 1 ? ` ×${active.output.qty}` : ''}
                      </div>
                      {active.cost > 0 && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          費用 {active.cost.toLocaleString('ja-JP')} {data.currency_name}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {positioned.map((p) => {
                        const ok = p.have >= p.inp.qty;
                        return (
                          <div key={p.inp.item_id} className="flex flex-col items-center gap-1 p-2 rounded-xl bg-zinc-900/70 border border-zinc-800 text-center">
                            <RpgItemIcon item={p.item} size="sm" />
                            <span className="text-[11px] font-bold text-white leading-tight">{p.item.name}</span>
                            <span className={`text-[10px] font-black ${ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                              {p.have}/{p.inp.qty}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {reason && <p className="text-center text-xs font-bold text-rose-300">{reason}</p>}

                <button
                  type="button"
                  onClick={() => make(active)}
                  disabled={!!reason || busy !== null}
                  aria-label={`${out.name}を作る`}
                  className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-black text-white flex items-center justify-center gap-1.5"
                >
                  {busy === active.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {out.name} を作る
                </button>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
