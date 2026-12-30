'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Compass, Crown, Flame, Loader2, Lock, Shield, Skull, Sparkles, Swords, Trophy } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { STATUS_LABELS } from '@/lib/rpg/endgame';
import { FACTION_DEFS, isRpgFaction } from '@/lib/rpg/factions';
import type { LabyrinthView } from '@/lib/rpg/labyrinthServer';
import type { RaidView } from '@/lib/rpg/raidServer';
import type { ColosseumView } from '@/lib/rpg/colosseumServer';
import type { ExpeditionView } from '@/lib/rpg/expeditionServer';
import type { LegendaryView } from '@/lib/rpg/legendaryServer';

type SubTab = 'labyrinth' | 'raid' | 'colosseum' | 'expedition' | 'legendary';

const TABS: { id: SubTab; label: string; icon: typeof Compass }[] = [
  { id: 'labyrinth', label: '無限迷宮', icon: Compass },
  { id: 'raid', label: '討伐戦レイド', icon: Skull },
  { id: 'colosseum', label: 'コロシアム', icon: Trophy },
  { id: 'expedition', label: '秘境探索', icon: Sparkles },
  { id: 'legendary', label: '伝説武具', icon: Crown },
];

export default function RpgEndgame({
  guildId,
  chapter,
  currencyName,
  endgameSettings,
  reloadKey,
  onChanged,
}: {
  guildId: string;
  chapter: number;
  currencyName: string;
  endgameSettings?: { labyrinth?: boolean; guild?: boolean; forge?: boolean };
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const unlocked = chapter >= 3;
  const visibleTabs = TABS.filter((t) => {
    if (t.id === 'labyrinth' || t.id === 'expedition') return endgameSettings?.labyrinth !== false;
    if (t.id === 'raid' || t.id === 'colosseum') return endgameSettings?.guild !== false;
    if (t.id === 'legendary') return endgameSettings?.forge !== false;
    return true;
  });
  const [tab, setTab] = useState<SubTab>(() => visibleTabs[0]?.id ?? 'labyrinth');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [lab, setLab] = useState<LabyrinthView | null>(null);
  const [raid, setRaid] = useState<RaidView | null>(null);
  const [col, setCol] = useState<ColosseumView | null>(null);
  const [exp, setExp] = useState<ExpeditionView | null>(null);
  const [leg, setLeg] = useState<LegendaryView | null>(null);

  // Sub-controls
  const [useKey, setUseKey] = useState(true);
  const [raidStrategy, setRaidStrategy] = useState<'offense' | 'balanced' | 'guard'>('balanced');
  const [raidItem, setRaidItem] = useState('');
  const [raidLogs, setRaidLogs] = useState<string[]>([]);
  const [colLogs, setColLogs] = useState<string[]>([]);
  const [expArea, setExpArea] = useState('star_valley');
  const [expDur, setExpDur] = useState<2 | 4 | 8>(2);
  const [expStrat, setExpStrat] = useState<'safe' | 'material' | 'rare'>('safe');
  const [expLogs, setExpLogs] = useState<string[]>([]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === tab)) {
      setTab(visibleTabs[0].id);
    }
  }, [tab, visibleTabs]);

  const loadTab = useCallback(
    async (target: SubTab) => {
      if (!unlocked || !visibleTabs.some((t) => t.id === target)) return;
      setLoading(true);
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/${target}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
        if (target === 'labyrinth') setLab(d);
        if (target === 'raid') setRaid(d);
        if (target === 'colosseum') setCol(d);
        if (target === 'expedition') setExp(d);
        if (target === 'legendary') setLeg(d);
      } catch (e: any) {
        toast.error(e.message || '読み込みに失敗しました');
      } finally {
        setLoading(false);
      }
    },
    [guildId, unlocked, visibleTabs.map((t) => t.id).join(',')]
  );

  useEffect(() => {
    loadTab(tab);
  }, [tab, reloadKey, loadTab]);

  const postAction = async (target: SubTab, body: Record<string, any>) => {
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/${target}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (target === 'labyrinth' && d.view) setLab(d.view);
      if (target === 'raid' && d.view) {
        setRaid(d.view);
        if (d.sim?.logs) setRaidLogs(d.sim.logs);
      }
      if (target === 'colosseum' && d.view) {
        setCol(d.view);
        if (d.match?.logs) setColLogs(d.match.logs);
      }
      if (target === 'expedition' && d.view) {
        setExp(d.view);
        if (d.reward?.events) setExpLogs(d.reward.events);
      }
      if (target === 'legendary' && d.view) setLeg(d.view);
      if (d.message) toast.success(d.message);
      onChanged?.();
    } catch (e: any) {
      toast.error(e.message || '処理に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-2">
        <div className="flex items-center gap-2 font-bold text-amber-300">
          <Lock className="w-4 h-4" /> エンドコンテンツ（第3弾）
        </div>
        <p className="text-xs text-zinc-400 leading-relaxed">
          ストーリー第3章（「虚無の魔導士ノクス」撃破）をクリアすると、
          <span className="text-zinc-200 font-semibold"> 無限迷宮・討伐戦レイド・魔導闘技場コロシアム・秘境探索・伝説武具収集 </span>
          の5コンテンツと各派閥の第3弾特権が解放されます（現在: 第{Math.max(1, chapter + 1)}章）。
        </p>
      </div>
    );
  }

  if (visibleTabs.length === 0) {
    return (
      <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-2">
        <div className="flex items-center gap-2 font-bold text-zinc-300">
          <Crown className="w-4 h-4 text-zinc-500" /> エンドコンテンツ
        </div>
        <p className="text-xs text-zinc-400">現在、エンドコンテンツは設定によりすべて無効になっています。</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-violet-700/40 p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 font-bold text-violet-200">
          <Crown className="w-5 h-5 text-amber-300" />
          <span>エンドコンテンツ</span>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
          第3弾解放済み
        </span>
      </div>

      {/* サブタブ */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                active
                  ? 'bg-violet-600 text-white shadow'
                  : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-zinc-400 py-4">
          <Loader2 className="w-4 h-4 animate-spin" /> 読み込み中...
        </div>
      )}

      {/* ① 無限迷宮 */}
      {!loading && tab === 'labyrinth' && lab && (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
            <div>
              最高到達: <span className="font-bold text-amber-300">B{lab.best_floor}F</span> ・ 本日残り挑戦:{' '}
              <span className="font-bold">{lab.daily_limit === 0 ? '無制限' : `${lab.left_today}/${lab.daily_limit}`}</span> ・ 解錠の鍵束: <span className="font-bold">{lab.key_count}</span>
            </div>
            {!lab.run && (
              <div className="flex flex-wrap gap-1.5">
                {lab.resume_floor && lab.resume_floor > 1 && (
                  <button
                    disabled={busy || (lab.daily_limit > 0 && lab.left_today <= 0)}
                    onClick={() => postAction('labyrinth', { action: 'start', mode: 'continue' })}
                    className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-zinc-950 font-black"
                  >
                    続きから挑む（B{lab.resume_floor}Fから）
                  </button>
                )}
                <button
                  disabled={busy || (lab.daily_limit > 0 && lab.left_today <= 0)}
                  onClick={() => postAction('labyrinth', { action: 'start', mode: 'fresh' })}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-900 font-black"
                >
                  {lab.resume_floor && lab.resume_floor > 1 ? '初めから挑む（B1Fから）' : '迷宮へ挑む'}
                </button>
              </div>
            )}
          </div>

          {lab.run && (
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-sky-300">第 {lab.run.floor} 階層</div>
                <div className="flex gap-3">
                  <span>HP: <strong className="text-emerald-300">{lab.run.hp}/{lab.run.maxhp}</strong></span>
                  <span>MP: <strong className="text-sky-300">{lab.run.mp}/{lab.run.maxmp}</strong></span>
                  <span>未確定報酬: <strong className="text-amber-300">{lab.run.pending_currency} {currencyName}</strong></span>
                </div>
              </div>

              {Object.keys(lab.run.status).length > 0 && (
                <div className="flex gap-1.5 flex-wrap">
                  {Object.entries(lab.run.status).map(([k, v]) => (
                    <span key={k} className="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                      {STATUS_LABELS[k as keyof typeof STATUS_LABELS] ?? k}（残り{v}T）
                    </span>
                  ))}
                </div>
              )}

              {/* 派閥特権アクション（光・雷） */}
              <div className="flex flex-wrap gap-2">
                {lab.faction === 'light' && !lab.run.light_heal_used && lab.run.phase !== 'battle' && (
                  <button
                    disabled={busy}
                    onClick={() => postAction('labyrinth', { action: 'light_heal' })}
                    className="px-3 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold hover:bg-amber-500/30"
                  >
                    光の特権: 導きの祈り（HP40%回復）
                  </button>
                )}
                {lab.faction === 'thunder' && lab.run.thunder_extra_left > 0 && lab.run.phase === 'floor_clear' && (
                  <button
                    disabled={busy}
                    onClick={() => postAction('labyrinth', { action: 'thunder_extra' })}
                    className="px-3 py-1 rounded-lg bg-yellow-500/20 border border-yellow-400/40 text-yellow-200 text-xs font-bold hover:bg-yellow-500/30"
                  >
                    雷の特権: 閃光ステップ（残り{lab.run.thunder_extra_left}回）
                  </button>
                )}
              </div>

              {/* ルート選択 */}
              {lab.run.phase === 'choose' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>進むルートを選んでください</span>
                    {lab.key_count > 0 && (
                      <label className="inline-flex items-center gap-1 cursor-pointer text-amber-300">
                        <input type="checkbox" checked={useKey} onChange={(e) => setUseKey(e.target.checked)} />
                        施錠宝箱で鍵束を使う
                      </label>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2">
                    {lab.run.routes.map((rt) => (
                      <button
                        key={rt.id}
                        disabled={busy}
                        onClick={() => postAction('labyrinth', { action: 'choose_route', route_id: rt.id, use_key: useKey })}
                        className={`text-left p-2.5 rounded-xl border transition ${
                          rt.danger_hint
                            ? 'border-rose-500/50 bg-rose-950/30 hover:bg-rose-950/50'
                            : 'border-zinc-700 bg-zinc-900 hover:bg-zinc-800'
                        }`}
                      >
                        <div className="font-bold text-xs flex items-center justify-between">
                          <span>{rt.label}</span>
                          {rt.danger_hint && <span className="text-[10px] text-rose-300">危険</span>}
                        </div>
                        {rt.detail_hint && <div className="text-[11px] text-zinc-400 mt-1">{rt.detail_hint}</div>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 戦闘中 */}
              {lab.run.phase === 'battle' && lab.run.enemy && (
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-800/50 flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-rose-200 flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                          lab.run.enemy.major_boss
                            ? 'bg-fuchsia-500/30 text-fuchsia-200'
                            : lab.run.enemy.boss
                              ? 'bg-amber-500/30 text-amber-200'
                              : 'bg-zinc-800 text-zinc-300'
                        }`}
                      >
                        {lab.run.enemy.major_boss ? '守護ボス戦' : lab.run.enemy.boss ? '階層ボス戦' : '雑魚戦'}
                      </span>
                      {lab.run.enemy.name}
                    </span>
                    <span>
                      HP: <strong>{lab.run.enemy.hp}/{lab.run.enemy.maxhp}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      disabled={busy}
                      onClick={() => postAction('labyrinth', { action: 'battle_move', move_kind: 'attack' })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                    >
                      <Swords className="w-3.5 h-3.5" /> 攻撃
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => postAction('labyrinth', { action: 'battle_move', move_kind: 'guard' })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold"
                    >
                      <Shield className="w-3.5 h-3.5" /> 防御
                    </button>
                    {lab.spells.map((sp) => (
                      <button
                        key={sp.id}
                        disabled={busy || lab.run!.mp < sp.mp}
                        onClick={() => postAction('labyrinth', { action: 'battle_move', move_kind: 'spell', spell_id: sp.id })}
                        className="px-2.5 py-1.5 rounded-lg bg-violet-700/80 hover:bg-violet-600 disabled:opacity-40 text-white text-xs font-bold"
                      >
                        {sp.name} ({sp.mp}MP)
                      </button>
                    ))}
                  </div>
                  {lab.consumables.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {lab.consumables.slice(0, 6).map((it) => (
                        <button
                          key={it.item_id}
                          disabled={busy || (it.boss_only && !lab.run!.enemy?.boss)}
                          onClick={() => postAction('labyrinth', { action: 'battle_move', move_kind: 'item', item_id: it.item_id })}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[11px]"
                        >
                          {it.name} ×{it.qty}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 階層クリア */}
              {lab.run.phase === 'floor_clear' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={busy}
                    onClick={() => postAction('labyrinth', { action: 'next_floor' })}
                    className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-black text-xs"
                  >
                    第 {lab.run.floor + 1} 階層へ進む
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => postAction('labyrinth', { action: 'retreat' })}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                  >
                    安全に帰還（報酬100%持ち帰り）
                  </button>
                </div>
              )}

              {/* ログ */}
              <div className="text-[11px] text-zinc-400 bg-zinc-900/80 rounded-lg p-2 space-y-0.5 max-h-32 overflow-y-auto">
                {lab.run.logs.map((l, idx) => (
                  <div key={idx}>{l}</div>
                ))}
              </div>
            </div>
          )}

          {lab.ranking.length > 0 && (
            <div className="text-xs text-zinc-400">
              <div className="font-bold text-zinc-300 mb-1">最高到達階層ランキング</div>
              <div className="grid sm:grid-cols-2 gap-1">
                {lab.ranking.map((r, i) => (
                  <div key={r.user_id} className="flex justify-between px-2 py-1 rounded bg-zinc-950/50">
                    <span>{i + 1}. {r.name}</span>
                    <span className="font-bold text-amber-300">B{r.best_floor}F</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ② 討伐戦レイド */}
      {!loading && tab === 'raid' && raid && (
        <div className="space-y-3 text-sm">
          <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-3 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {raid.boss.image && (
                  <img
                    src={raid.boss.image}
                    alt={raid.boss.name}
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl border border-zinc-700/80 bg-zinc-900/80 object-contain shrink-0"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-400">{raid.week_key} 週次レイド</div>
                  <div className="font-black text-base" style={{ color: raid.boss.color }}>{raid.boss.name}</div>
                  <div className="text-xs text-zinc-400">{raid.boss.desc}</div>
                </div>
              </div>
              <div className="text-right text-xs">
                <div>残りHP: <strong className="text-rose-300">{raid.cur_hp.toLocaleString('ja-JP')}</strong> / {raid.max_hp.toLocaleString('ja-JP')}</div>
                <div>本日残り出撃: <strong>{raid.left_today}/{raid.daily_limit}</strong></div>
                <div>あなたの累計与ダメ: <strong className="text-amber-300">{raid.my_damage.toLocaleString('ja-JP')}</strong></div>
              </div>
            </div>
            <div className="w-full h-2.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-rose-600 to-amber-500 transition-all"
                style={{ width: `${Math.max(0, Math.min(100, (raid.cur_hp / Math.max(1, raid.max_hp)) * 100))}%` }}
              />
            </div>

            <div className="text-[11px] text-zinc-400">
              支援パーティ: {raid.allies.map((a) => `${a.name}`).join('・')}
            </div>

            {!raid.defeated ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={raidStrategy}
                  onChange={(e) => setRaidStrategy(e.target.value as any)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="offense">全力攻撃</option>
                  <option value="balanced">バランス</option>
                  <option value="guard">耐久支援</option>
                </select>
                <select
                  value={raidItem}
                  onChange={(e) => setRaidItem(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="">持ち込み消耗品なし</option>
                  {raid.consumables.map((c) => (
                    <option key={c.item_id} value={c.item_id}>
                      {c.name} ×{c.qty}{c.boss_only ? '（ボス専用）' : ''}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busy || raid.left_today <= 0}
                  onClick={() => postAction('raid', { action: 'attack', strategy: raidStrategy, item_id: raidItem || undefined })}
                  className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-black text-xs"
                >
                  <Flame className="w-3.5 h-3.5" /> 出撃する
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-bold text-emerald-300">今週のレイドボスを討伐しました！</span>
                {raid.can_claim_defeat && (
                  <button
                    disabled={busy}
                    onClick={() => postAction('raid', { action: 'claim' })}
                    className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-900 font-black text-xs"
                  >
                    討伐報酬を受け取る
                  </button>
                )}
              </div>
            )}

            {raidLogs.length > 0 && (
              <div className="text-[11px] text-zinc-400 bg-zinc-900/80 rounded-lg p-2 space-y-0.5 max-h-32 overflow-y-auto">
                {raidLogs.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
          </div>

          {raid.faction_ranking && raid.faction_ranking.length > 0 && (
            <div className="text-xs text-zinc-400">
              <div className="font-bold text-zinc-300 mb-1">派閥対抗ダメージランキング</div>
              <div className="grid sm:grid-cols-2 gap-1">
                {raid.faction_ranking.map((f, i) => {
                  const def = isRpgFaction(f.faction) ? FACTION_DEFS[f.faction] : null;
                  const label = def ? def.shortName : '未所属';
                  return (
                    <div key={f.faction} className="flex justify-between items-center px-2 py-1 rounded bg-zinc-950/50 border border-zinc-800/60">
                      <span className="flex items-center gap-1.5">
                        <span className="text-zinc-500">{i + 1}.</span>
                        <span style={{ color: def?.color ?? '#d4d4d8' }} className="font-bold">{label}</span>
                        <span className="text-[10px] text-zinc-500">({f.members}人)</span>
                      </span>
                      <span className="font-bold text-amber-300">{f.total_damage.toLocaleString('ja-JP')} dmg</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {raid.ranking.length > 0 && (
            <div className="text-xs text-zinc-400">
              <div className="font-bold text-zinc-300 mb-1">今週の与ダメージランキング</div>
              <div className="grid sm:grid-cols-2 gap-1">
                {raid.ranking.map((r, i) => (
                  <div key={r.user_id} className="flex justify-between px-2 py-1 rounded bg-zinc-950/50">
                    <span>{i + 1}. {r.name}</span>
                    <span className="font-bold text-amber-300">{r.total_damage.toLocaleString('ja-JP')} dmg</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ③ コロシアム */}
      {!loading && tab === 'colosseum' && col && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap justify-between gap-2 text-zinc-300">
            <div>
              現在ランク: <strong className="text-amber-300">{col.ranks[col.rank_idx]?.name}級</strong> ・ 昇格進捗:{' '}
              <strong>{col.streak}/{col.wins_to_promote}勝</strong> ・ ポイント: <strong>{col.points}pt</strong>
            </div>
            <div>本日残り挑戦: <strong>{col.left_today}/{col.daily_limit}</strong></div>
          </div>

          {col.active_battle ? (
            <div className="rounded-xl bg-zinc-950/80 border border-amber-500/40 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-amber-300">
                  手動対決 T{col.active_battle.turn} — {col.ranks[col.active_battle.rank_idx]?.name}級「{col.active_battle.champion_name}」
                </div>
                <span className="text-rose-300 font-bold">
                  敵HP: {col.active_battle.f_hp}/{col.active_battle.f_maxhp}
                </span>
              </div>
              <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all"
                  style={{ width: `${Math.max(0, Math.min(100, (col.active_battle.f_hp / Math.max(1, col.active_battle.f_maxhp)) * 100))}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-zinc-200">
                <span>あなたのHP: <strong className="text-emerald-300">{col.active_battle.p_hp}/{col.active_battle.p_maxhp}</strong></span>
                <span>MP: <strong className="text-sky-300">{col.active_battle.p_mp}/{col.active_battle.p_maxmp}</strong></span>
                {col.active_battle.p_atk_buff > 0 && <span className="text-amber-300">攻UP({col.active_battle.p_atk_buff}T)</span>}
                {col.active_battle.p_def_buff > 0 && <span className="text-sky-300">防UP({col.active_battle.p_def_buff}T)</span>}
                {col.active_battle.f_debuff > 0 && <span className="text-violet-300">敵弱体({col.active_battle.f_debuff}T)</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  disabled={busy}
                  onClick={() => postAction('colosseum', { action: 'move', move_kind: 'attack' })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
                >
                  <Swords className="w-3.5 h-3.5" /> こうげき
                </button>
                <button
                  disabled={busy}
                  onClick={() => postAction('colosseum', { action: 'move', move_kind: 'guard' })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold"
                >
                  <Shield className="w-3.5 h-3.5" /> ぼうぎょ
                </button>
                {(col.spells ?? []).map((sp) => (
                  <button
                    key={sp.id}
                    disabled={busy || col.active_battle!.p_mp < sp.mp}
                    onClick={() => postAction('colosseum', { action: 'move', move_kind: 'spell', spell_id: sp.id })}
                    className="px-2.5 py-1.5 rounded-lg bg-violet-700/80 hover:bg-violet-600 disabled:opacity-40 text-white font-bold"
                  >
                    {sp.name} ({sp.mp}MP)
                  </button>
                ))}
                <button
                  disabled={busy}
                  onClick={() => postAction('colosseum', { action: 'move', move_kind: 'surrender' })}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold"
                >
                  こうさん
                </button>
              </div>
              <div className="text-[11px] text-zinc-400 bg-zinc-900/80 rounded-lg p-2 space-y-0.5 max-h-32 overflow-y-auto">
                {col.active_battle.logs.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2">
              {col.ranks.map((rk, idx) => {
                const locked = idx > col.rank_idx;
                const cleared = col.claimed_ranks.includes(rk.id);
                return (
                  <div key={rk.id} className={`p-3 rounded-xl border ${locked ? 'border-zinc-800 bg-zinc-950/40 opacity-50' : 'border-zinc-700 bg-zinc-950/70'}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold" style={{ color: rk.color }}>{rk.name}級（推奨Lv{rk.rec_lv}）</span>
                      {cleared && <span className="text-[10px] text-emerald-300">初回達成済</span>}
                    </div>
                    <div className="text-zinc-400 mt-0.5">相手: {rk.champion_name}</div>
                    <div className="text-[11px] text-zinc-500 mt-1">
                      勝利: {rk.win_currency} {currencyName} / 初回昇格: 闘技の証×{rk.first_crests}
                    </div>
                    <button
                      disabled={busy || locked || col.left_today <= 0}
                      onClick={() => postAction('colosseum', { action: 'start', rank_idx: idx })}
                      className="mt-2 w-full py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-900 font-black"
                    >
                      {locked ? '未解放' : '挑戦する（手動対決）'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {colLogs.length > 0 && !col.active_battle && (
            <div className="text-[11px] text-zinc-400 bg-zinc-950/70 rounded-lg p-2 space-y-0.5 max-h-32 overflow-y-auto">
              {colLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}

          {col.ranking.length > 0 && (
            <div className="text-zinc-400">
              <div className="font-bold text-zinc-300 mb-1">コロシアムランキング</div>
              <div className="grid sm:grid-cols-2 gap-1">
                {col.ranking.map((r, i) => (
                  <div key={r.user_id} className="flex justify-between px-2 py-1 rounded bg-zinc-950/50">
                    <span>{i + 1}. {r.name}（{r.rank_name}）</span>
                    <span className="font-bold text-amber-300">{r.points}pt</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ④ 秘境探索 */}
      {!loading && tab === 'expedition' && exp && (
        <div className="space-y-3 text-xs">
          <div className="text-zinc-400">
            累計完了回数: <strong className="text-zinc-200">{exp.completed_count}回</strong>
            {exp.faction === 'wind' && <span className="ml-2 text-emerald-300">（風の特権: 探索報酬+25% 発動中）</span>}
            {exp.faction === 'dark' && <span className="ml-2 text-violet-300">（闇の特権: 深淵特殊報酬枠 発動中）</span>}
          </div>

          {exp.active ? (
            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-700 space-y-2">
              <div className="font-bold text-amber-300">探索中: {exp.active.area_name}（{exp.active.duration_hours}時間）</div>
              <div className="text-zinc-400">
                帰還予定: {new Date(exp.active.ends_at).toLocaleString('ja-JP')}
              </div>
              <button
                disabled={busy || !exp.active.ready}
                onClick={() => postAction('expedition', { action: 'claim' })}
                className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-black"
              >
                {exp.active.ready ? '帰還して報酬を受け取る' : '探索中...'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="grid sm:grid-cols-2 gap-2">
                {exp.areas.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => setExpArea(a.id)}
                    className={`text-left p-2.5 rounded-xl border ${
                      expArea === a.id ? 'border-amber-400 bg-amber-950/20' : 'border-zinc-800 bg-zinc-900'
                    }`}
                  >
                    <div className="font-bold" style={{ color: a.color }}>{a.name}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{a.desc}</div>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select value={expDur} onChange={(e) => setExpDur(Number(e.target.value) as 2 | 4 | 8)} className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5">
                  <option value={2}>2時間（秘境の証×1）</option>
                  <option value={4}>4時間（秘境の証×2）</option>
                  <option value={8}>8時間（秘境の証×3）</option>
                </select>
                <select value={expStrat} onChange={(e) => setExpStrat(e.target.value as any)} className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5">
                  <option value="safe">安全重視</option>
                  <option value="material">素材重視</option>
                  <option value="rare">希少狙い</option>
                </select>
                <button
                  disabled={busy}
                  onClick={() => postAction('expedition', { action: 'start', area_id: expArea, duration_hours: expDur, strategy: expStrat })}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-900 font-black"
                >
                  探索に出発する
                </button>
              </div>
            </div>
          )}

          {expLogs.length > 0 && (
            <div className="text-[11px] text-zinc-400 bg-zinc-950/70 rounded-lg p-2 space-y-0.5">
              {expLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ⑤ 伝説武具収集 */}
      {!loading && tab === 'legendary' && leg && (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-amber-950/25 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200">
            ゲーム内の「門前町エリシア → 南東の精錬所」で精錬すると、タイミングゲーム（3打制）の結果で初期レベルが最大Lv.20まで上がります！
          </div>
          <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
            <div className="flex justify-between font-bold">
              <span className="text-amber-300">伝説武具図鑑</span>
              <span>{leg.unlocked_ids.length} / {leg.recipes.length} 種収集済み</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {leg.milestones.map((m) => (
                <button
                  key={m.count}
                  disabled={busy || !m.reached || m.claimed}
                  onClick={() => postAction('legendary', { action: 'claim_milestone', count: m.count })}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                    m.claimed
                      ? 'border-emerald-700/50 bg-emerald-950/30 text-emerald-400'
                      : m.reached
                        ? 'border-amber-400 bg-amber-500 text-zinc-950'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                  }`}
                >
                  {m.count}種: {m.claimed ? '受取済' : m.reached ? '報酬を受け取る' : `${m.currency.toLocaleString('ja-JP')}${currencyName}`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-2">
            {leg.recipes.map((r) => {
              const canForge = r.material_labels.every((m) => m.have >= m.need) && r.required_item_have;
              return (
                <div key={r.item_id} className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold" style={{ color: r.def?.color ?? '#fde047' }}>
                      {r.def?.name ?? r.item_id}
                    </span>
                    {r.unlocked && <span className="text-[10px] text-emerald-300">図鑑登録済</span>}
                  </div>
                  <div className="text-[11px] text-zinc-400">{r.def?.desc}</div>
                  {r.required_item_name && (
                    <div className={`text-[11px] font-bold ${r.required_item_have ? 'text-emerald-300' : 'text-rose-300'}`}>
                      条件アイテム（要所持・消費なし）: {r.required_item_name} {r.required_item_have ? '✓' : '（未所持）'}
                    </div>
                  )}
                  {r.condition_note && <div className="text-[11px] text-amber-200/80">条件メモ: {r.condition_note}</div>}
                  <div className="text-[11px] text-zinc-300">
                    必要: {r.material_labels.map((m) => `${m.name} ${m.have}/${m.need}`).join('・')}・{r.cost_currency.toLocaleString('ja-JP')} {currencyName}
                  </div>
                  <button
                    disabled={busy || !canForge}
                    onClick={() => postAction('legendary', { action: 'forge', item_id: r.item_id })}
                    className="w-full py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold"
                  >
                    鍛造する（初期Lv.1）
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
