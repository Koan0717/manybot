'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Swords } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import type { PvpOverview } from '@/lib/rpg/pvpServer';

/**
 * RPG の「闘技場」。自分の戦績・ランキングと、「挑戦を受けない」の切りかえ。
 * 対戦そのものはゲームの中（魔法訓練場の奥の闘技場）で行う。
 */
export default function RpgArena({ guildId }: { guildId: string }) {
  const [data, setData] = useState<PvpOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/pvp`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (d && Array.isArray(d.ranking) && d.record) setData(d);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`闘技場を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (value: boolean) => {
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/pvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opt_out: value }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setData((cur) => (cur ? { ...cur, opt_out: value } : cur));
      toast.success(value ? '挑戦を受けないようにしました' : '挑戦を受けるようにしました');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center gap-1.5 text-sm font-bold">
        <Swords className="w-4 h-4 text-rose-300" /> 闘技場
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
      ) : (
        <>
          <p className="text-xs text-zinc-400">
            ゲームの「魔法訓練場」の奥にある闘技場で、ほかのメンバーに AI対戦 / リアルタイム対戦 を選んで挑めます。強さには各プレイヤーのレベル・VCのポイント・装備・魔導書の魔法が反映されます。
          </p>
          {data.incoming && data.incoming.length > 0 && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 space-y-2 text-xs">
              <div className="font-bold text-amber-200">リアルタイム対戦の申し込みが届いています</div>
              {data.incoming.map((inc) => (
                <div key={inc.match_id} className="flex items-center justify-between gap-2">
                  <span className="text-zinc-200 truncate">
                    {inc.name}（Lv.{inc.lv}・強さ{inc.power}）
                  </span>
                  <span className="text-amber-300 shrink-0">ゲーム内の闘技場から応答</span>
                </div>
              ))}
            </div>
          )}
          <div className="text-sm">
            あなたの戦績:{' '}
            <span className="font-bold text-white">
              {data.record.wins}勝 {data.record.losses}敗{data.record.draws ? ` ${data.record.draws}分` : ''}
            </span>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={data.opt_out} disabled={busy} onChange={(e) => toggle(e.target.checked)} aria-label="挑戦を受けない" />
            挑戦を受けない
            <span className="text-[11px] text-zinc-500">（オンの間は相手の一覧に出ず、自分からも挑めません）</span>
          </label>
          <div>
            <div className="text-xs text-zinc-400 mb-1">ランキング（勝ち数）</div>
            {data.ranking.length === 0 ? (
              <p className="text-xs text-zinc-500">まだ誰も戦っていません。</p>
            ) : (
              <ol className="space-y-1 text-sm">
                {data.ranking.map((r, i) => (
                  <li key={r.user_id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {i + 1}. {r.name}
                    </span>
                    <span className="text-zinc-400 shrink-0">
                      {r.wins}勝 {r.losses}敗（{r.rate}%）
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </div>
  );
}
