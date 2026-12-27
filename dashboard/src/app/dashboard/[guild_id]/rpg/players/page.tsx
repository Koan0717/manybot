'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { Heart, ImageOff, Loader2, RefreshCw, Trash2, Users } from 'lucide-react';
import type { RpgCharacter } from '@/lib/rpg/shared';
import PageHeader from '@/components/PageHeader';
import { CHAPTER_LABELS, MAX_RPG_LEVEL, RPG_MILESTONES } from '@/lib/rpg/shared';

interface Player {
  user_id: string;
  display_name: string;
  name: string;
  attr: string;
  level: number;
  chapter: number;
  play_seconds: number;
  bonds: number;
  rewards: { milestone: string; amount: number; at: string }[];
  updated_at: string | null;
}

const ATTR_LABEL: Record<string, string> = { light: '光', fire: '炎', ice: '氷', thunder: '雷', wind: '風', earth: '土', dark: '闇', colorless: '無色', fairy: '妖聖', water: '水' };
const label = (key: string) => RPG_MILESTONES.find((m) => m.key === key)?.label ?? key;

/** RPGのプレイヤー一覧: 進み具合・受け取った報酬。セーブデータを消せる */
export default function RpgPlayersPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [error, setError] = useState('');
  const [avatars, setAvatars] = useState<Record<string, RpgCharacter>>({});
  const [levelDrafts, setLevelDrafts] = useState<Record<string, string>>({});
  const [savingLevelId, setSavingLevelId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/players`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPlayers(data.players);
      setError('');
      const ch = await fetch(`/api/guilds/${guildId}/rpg/characters`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
      setAvatars(ch?.players ?? {});
    } catch (e: any) {
      setError(`一覧の取得に失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  const saveLevel = async (p: Player) => {
    const raw = levelDrafts[p.user_id] ?? String(p.level);
    const lv = Math.floor(Number(raw));
    if (!Number.isFinite(lv) || lv < 1 || lv > MAX_RPG_LEVEL) {
      toast.error(`レベルは 1〜${MAX_RPG_LEVEL} の整数で入力してください`);
      return;
    }
    setSavingLevelId(p.user_id);
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/players`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: p.user_id, level: lv }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const spellCount = Array.isArray(data.unlocked_faction_spells) ? data.unlocked_faction_spells.length : 0;
      toast.success(
        spellCount > 0
          ? `Lv${data.level} に変更しました（派閥魔法 ${spellCount}件 習得済み）`
          : `Lv${data.level} に変更しました`
      );
      setLevelDrafts((prev) => ({ ...prev, [p.user_id]: String(data.level) }));
      load();
    } catch (e: any) {
      toast.error(`レベルの更新に失敗しました: ${e.message}`);
    } finally {
      setSavingLevelId(null);
    }
  };

  const reset = async (p: Player) => {
    if (!confirm(`${p.display_name || p.user_id} さんのセーブデータを消しますか？\n（受け取り済みの報酬の記録は残ります）`)) return;
    const res = await fetch(`/api/guilds/${guildId}/rpg/players?user_id=${p.user_id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.success('セーブデータを消しました');
      load();
    } else toast.error('消せませんでした');
  };

  const removeAvatar = async (p: Player) => {
    if (!confirm(`${p.display_name || p.user_id} さんのマイキャラ（見た目・画像）を消しますか？`)) return;
    const res = await fetch(`/api/guilds/${guildId}/rpg/characters?user_id=${p.user_id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.success('マイキャラを消しました');
      load();
    } else toast.error('消せませんでした');
  };

  const totalPaid = (players ?? []).reduce((a, p) => a + p.rewards.reduce((x, r) => x + r.amount, 0), 0);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader icon={Users} title="RPGプレイヤー一覧" subtitle="RPGゲームの進み具合と、受け取った報酬" eyebrow="RPG System // Players" tone="cyan" />

      <div className="flex items-center justify-between">
        <div className="font-tech text-xs text-zinc-400">{players ? `${players.length}人 ・ 報酬の合計 ${totalPaid.toLocaleString('ja-JP')}` : ''}</div>
        <button
          onClick={load}
          className="font-tech text-xs text-zinc-400 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> 更新
        </button>
      </div>

      {error && <div className="bg-red-950/50 border border-red-900/60 text-red-200 rounded-lg p-4 text-sm">{error}</div>}

      {!players ? (
        <div className="flex justify-center py-16 text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : players.length === 0 ? (
        <div className="text-center py-16 font-tech text-sm text-zinc-500">まだ誰も遊んでいません。</div>
      ) : (
        <div className="overflow-x-auto border border-zinc-800 mecha-clip-sm">
          <table className="w-full text-sm">
            <thead className="bg-black/50 font-tech text-[11px] text-zinc-500 uppercase tracking-wider">
              <tr>
                <th className="text-left px-3 py-2">メンバー</th>
                <th className="text-left px-3 py-2">キャラ</th>
                <th className="text-right px-3 py-2">Lv</th>
                <th className="text-left px-3 py-2">進行</th>
                <th className="text-left px-3 py-2">絆</th>
                <th className="text-left px-3 py-2">報酬</th>
                <th className="text-right px-3 py-2">プレイ時間</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.user_id} className="border-t border-zinc-800 hover:bg-zinc-900/60">
                  <td className="px-3 py-2">
                    <div className="text-white">{p.display_name || '-'}</div>
                    <div className="font-tech text-[10px] text-zinc-600">{p.user_id}</div>
                  </td>
                  <td className="px-3 py-2 text-zinc-300">
                    {p.name}
                    <span className="ml-1 font-tech text-[11px] text-zinc-500">（{ATTR_LABEL[p.attr] ?? '-'}）</span>
                    {avatars[p.user_id] && (
                      <span className="mt-1 flex items-center gap-1.5">
                        {(avatars[p.user_id].portrait || avatars[p.user_id].sprite) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={avatars[p.user_id].portrait || avatars[p.user_id].sprite || ''}
                            alt=""
                            className="w-8 h-8 object-contain rounded bg-zinc-800"
                            style={{ imageRendering: 'pixelated' }}
                          />
                        )}
                        <span className="font-tech text-[10px] text-violet-300">マイキャラ</span>
                        <button onClick={() => removeAvatar(p)} className="text-zinc-500 hover:text-red-400" title="マイキャラを消す">
                          <ImageOff className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1 justify-end">
                      <input
                        type="number"
                        min={1}
                        max={MAX_RPG_LEVEL}
                        aria-label={`${p.display_name || p.user_id} のRPGレベル`}
                        className="w-16 bg-black/50 border border-zinc-700 focus:border-violet-500 outline-none rounded px-1.5 py-0.5 text-xs text-white text-right font-tech"
                        value={levelDrafts[p.user_id] ?? String(p.level)}
                        onChange={(e) => setLevelDrafts((prev) => ({ ...prev, [p.user_id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        onClick={() => saveLevel(p)}
                        disabled={savingLevelId === p.user_id}
                        className="font-tech text-[10px] px-2 py-1 rounded bg-violet-700 hover:bg-violet-600 text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        {savingLevelId === p.user_id ? '...' : '変更'}
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-zinc-300">{CHAPTER_LABELS[p.chapter] ?? '-'}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1 text-pink-300">
                      <Heart className="w-3.5 h-3.5" /> {p.bonds}/9
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {p.rewards.length === 0 && <span className="text-zinc-600 text-xs">-</span>}
                      {p.rewards.map((r) => (
                        <span
                          key={r.milestone}
                          title={new Date(r.at).toLocaleString('ja-JP')}
                          className="font-tech text-[10px] px-1.5 py-0.5 rounded bg-violet-950/60 border border-violet-800/50 text-violet-200"
                        >
                          {label(r.milestone)} {r.amount > 0 ? `+${r.amount.toLocaleString('ja-JP')}` : ''}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-tech text-xs text-zinc-400">
                    {Math.floor(p.play_seconds / 3600)}:{String(Math.floor((p.play_seconds % 3600) / 60)).padStart(2, '0')}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button onClick={() => reset(p)} className="text-zinc-500 hover:text-red-400" title="セーブデータを消す">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
