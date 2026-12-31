'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import {
  ExternalLink,
  Gift,
  Hammer,
  Loader2,
  Megaphone,
  Package,
  Store,
  RotateCcw,
  Save,
  ScrollText,
  Settings2,
  Shield,
  Sparkles,
  Swords,
  UserRound,
  Users,
  Zap,
} from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import FactionRoles, { type GuildRole } from './FactionRoles';
import FactionSpellsPanel from './FactionSpellsPanel';
import LegendarySettingsEditor from './LegendarySettingsEditor';
import { DEFAULT_RPG_INTRO, DEFAULT_RPG_SETTINGS, RPG_MILESTONES, RpgSettings } from '@/lib/rpg/shared';
import { RPG_STAT_KEYS, RPG_STAT_LABELS } from '@/lib/rpg/stats';

const DIFFICULTIES: { key: RpgSettings['difficulty']; label: string; desc: string }[] = [
  { key: 'easy', label: 'やさしい', desc: '敵が弱め（×0.75）' },
  { key: 'normal', label: 'ふつう', desc: '標準' },
  { key: 'hard', label: 'むずかしい', desc: '敵が強め（×1.35）' },
];

function Section({ icon: Icon, title, children }: { icon: typeof Gift; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-neutral-900/80 border border-violet-900/40 mecha-clip p-5 md:p-6">
      <h2 className="font-mecha text-base font-bold text-white flex items-center gap-2 mb-4">
        <Icon className="w-4 h-4 text-violet-300" /> {title}
      </h2>
      {children}
    </section>
  );
}

const inputBase = 'bg-black/50 border border-zinc-700 focus:border-violet-500 outline-none rounded-lg px-3 py-2 text-sm text-white font-tech';
const input = `w-full ${inputBase}`;

/** RPG設定: RPGゲーム（Webのドット絵RPG）の公開・物語の文言・難易度・報酬 */
export default function RpgSettingsPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [s, setS] = useState<RpgSettings>(DEFAULT_RPG_SETTINGS);
  const [currency, setCurrency] = useState('コイン');
  const [canToggleEnabled, setCanToggleEnabled] = useState(false);
  const [roles, setRoles] = useState<GuildRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notifyingRaid, setNotifyingRaid] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/guilds/${guildId}/rpg`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setS(data.settings);
        setCurrency(data.currency_name || 'コイン');
        setCanToggleEnabled(data.can_toggle_enabled === true);
      })
      .catch((e) => setError(`設定の取得に失敗しました: ${e.message}`))
      .finally(() => setLoading(false));
    // 職業の対応に使うサーバーのロール（読めなくても他の設定は使える）
    fetch(`/api/guilds/${guildId}/roles`)
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => setRoles(Array.isArray(list) ? list.map((r: any) => ({ id: String(r.id), name: String(r.name), managed: !!r.managed })) : []))
      .catch(() => setRoles([]));
  }, [guildId]);

  const set = <K extends keyof RpgSettings>(k: K, v: RpgSettings[K]) => setS((p) => ({ ...p, [k]: v }));

  const handleRaidNotify = async () => {
    const channelId = (s.raid_notify_channel_id ?? '').trim();
    if (!/^\d{17,20}$/.test(channelId)) {
      toast.error('有効なチャンネルID（17〜20桁の数字）を入力してください');
      return;
    }
    setNotifyingRaid(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/raid/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_id: channelId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      toast.success('レイド告知を Bot に送信依頼しました！');
    } catch (e: any) {
      toast.error(`告知の送信依頼に失敗しました: ${e.message}`);
    } finally {
      setNotifyingRaid(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setS(data.settings);
      toast.success('RPG設定を保存しました！');
    } catch (e: any) {
      toast.error(`保存に失敗しました: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-500 gap-2 font-tech text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" /> 読み込み中...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      <PageHeader icon={Sparkles} title="RPG設定" subtitle="RPGゲーム（Webで遊べるドット絵RPG）" eyebrow="RPG System // Game" tone="cyan" />

      {error && <div className="bg-red-950/50 border border-red-900/60 text-red-200 rounded-lg p-4 text-sm">{error}</div>}

      <Section icon={Settings2} title={canToggleEnabled ? '公開' : '基本設定'}>
        {canToggleEnabled && (
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-bold text-white">RPGゲームを公開する</div>
              <div className="font-tech text-xs text-zinc-500 mt-0.5">
                ONにすると、Discordログインのメンバー画面（アクティビティ）に「RPG」タブが出て、誰でも遊べます。運営の管理ダッシュボードにもRPGゲームの設定が表示されます。
              </div>
            </div>
            <button
              type="button"
              onClick={() => set('is_enabled', !s.is_enabled)}
              className={`relative w-14 h-7 rounded-full transition-colors flex-shrink-0 ${s.is_enabled ? 'bg-violet-600' : 'bg-zinc-700'}`}
              aria-pressed={s.is_enabled}
            >
              <span className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${s.is_enabled ? 'left-8' : 'left-1'}`} />
            </button>
          </label>
        )}
        <label className={`flex items-center justify-between gap-4 cursor-pointer ${canToggleEnabled ? 'mt-4 pt-4 border-t border-zinc-800' : ''}`}>
          <div>
            <div className="text-sm font-bold text-white">プレイヤーが最初からやり直せる</div>
            <div className="font-tech text-xs text-zinc-500 mt-0.5">受け取り済みの報酬は、やり直しても二度は受け取れません。</div>
          </div>
          <input type="checkbox" checked={s.allow_restart} onChange={(e) => set('allow_restart', e.target.checked)} className="w-5 h-5 accent-violet-500" />
        </label>
        <label className="flex items-center justify-between gap-4 cursor-pointer mt-4 pt-4 border-t border-zinc-800">
          <div>
            <div className="text-sm font-bold text-white">メンバーが自分のキャラ（マイキャラ）を変えられる</div>
            <div className="font-tech text-xs text-zinc-500 mt-0.5">
              見た目の色・髪型の変更や、自分の画像のアップロード。不適切な画像はプレイヤー一覧から消せます。
            </div>
          </div>
          <input
            type="checkbox"
            checked={s.allow_custom_avatar}
            onChange={(e) => set('allow_custom_avatar', e.target.checked)}
            className="w-5 h-5 accent-violet-500"
          />
        </label>
        <label className="flex items-center justify-between gap-4 cursor-pointer mt-4 pt-4 border-t border-zinc-800">
          <div>
            <div className="text-sm font-bold text-white">評価落ちロール所持者には RPG を非表示にする</div>
            <div className="font-tech text-xs text-zinc-500 mt-0.5">
              ON の間、評価落ちロールを持つメンバーには RPG タブが表示されずプレイもできません。
            </div>
          </div>
          <input
            type="checkbox"
            checked={s.hide_rpg_for_downgraded}
            onChange={(e) => set('hide_rpg_for_downgraded', e.target.checked)}
            className="w-5 h-5 accent-violet-500"
          />
        </label>
        <div className="mt-4 pt-4 border-t border-zinc-800 flex flex-wrap gap-2">
          <a
            href={`/member/${guildId}/rpg`}
            target="_blank"
            rel="noreferrer"
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-950/40 border border-violet-800/50 text-violet-200 hover:text-white"
          >
            <ExternalLink className="w-3.5 h-3.5" /> ゲーム画面を開く（Discordログインが必要）
          </a>
          <Link
            href={`/dashboard/${guildId}/rpg/players`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Users className="w-3.5 h-3.5" /> プレイヤー一覧
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/characters`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <UserRound className="w-3.5 h-3.5" /> キャラクター設定
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/items`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Package className="w-3.5 h-3.5" /> 品物
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/shop`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Store className="w-3.5 h-3.5" /> サーバーショップ
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/events`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Gift className="w-3.5 h-3.5" /> イベント報酬
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/recipes`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Hammer className="w-3.5 h-3.5" /> 工房のレシピ
          </Link>
          <Link
            href={`/dashboard/${guildId}/rpg/market`}
            className="font-tech text-xs inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white"
          >
            <Store className="w-3.5 h-3.5" /> 市場と従業員の記録
          </Link>
        </div>
      </Section>

      <Section icon={ScrollText} title="タイトル・物語">
        <div className="grid md:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">タイトル（大きい文字）</span>
            <input className={input} value={s.title} maxLength={40} onChange={(e) => set('title', e.target.value)} />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">サブタイトル</span>
            <input className={input} value={s.subtitle} maxLength={60} onChange={(e) => set('subtitle', e.target.value)} />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">学院長の名前（物語に登場）</span>
            <input className={input} value={s.headmaster_name} maxLength={20} onChange={(e) => set('headmaster_name', e.target.value)} />
          </label>
        </div>
        <label className="block mt-4">
          <span className="font-tech text-xs text-zinc-400 flex items-center justify-between">
            <span>オープニングの文（「はじめから」を選んだあとに流れます。1行が1画面）</span>
            <button type="button" onClick={() => set('intro_text', DEFAULT_RPG_INTRO)} className="flex items-center gap-1 text-violet-300 hover:text-white">
              <RotateCcw className="w-3 h-3" /> 元に戻す
            </button>
          </span>
          <textarea className={`${input} h-56 leading-relaxed`} value={s.intro_text} maxLength={3000} onChange={(e) => set('intro_text', e.target.value)} />
        </label>
      </Section>

      <Section icon={Sparkles} title="難易度・倍率">
        <div className="grid grid-cols-3 gap-2 mb-4">
          {DIFFICULTIES.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => set('difficulty', d.key)}
              className={`rounded-lg border p-3 text-left transition ${
                s.difficulty === d.key ? 'bg-violet-950/50 border-violet-500 text-white' : 'bg-black/40 border-zinc-800 text-zinc-400 hover:border-zinc-600'
              }`}
            >
              <div className="text-sm font-bold">{d.label}</div>
              <div className="font-tech text-[11px] text-zinc-500">{d.desc}</div>
            </button>
          ))}
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">敵の強さの倍率（%）</span>
            <input type="number" min={30} max={300} step={5} className={input} value={s.enemy_rate} onChange={(e) => set('enemy_rate', Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">経験値の倍率（%）</span>
            <input type="number" min={10} max={1000} className={input} value={s.exp_rate} onChange={(e) => set('exp_rate', Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">ゲーム内ゴールドの倍率（%）</span>
            <input type="number" min={10} max={1000} className={input} value={s.gold_rate} onChange={(e) => set('gold_rate', Number(e.target.value))} />
          </label>
        </div>
        <p className="font-tech text-[11px] text-zinc-500 mt-2">
          敵の強さは難易度（やさしい／ふつう／むずかしい）に掛け合わされます（30〜300%、100% が標準。80% にすると少し弱くなります）。ゲーム内ゴールド（G）はRPGの中だけのお金です。サーバーの通貨とは別です。
        </p>
      </Section>

      <Section icon={Hammer} title="素材集め（工房）">
        <p className="font-tech text-xs text-zinc-500 mb-4">
          ストーリーの戦闘に勝つと素材を落とします（何が落ちるかはサーバーが決めます）。森や時計塔などの光っている場所では素材を採集できます。集めた素材は工房のレシピで武器や魔導書になります。
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">戦闘で素材を受け取れる1日の回数（0〜200、0 で落とさない）</span>
            <input
              type="number"
              min={0}
              max={200}
              className={input}
              value={s.drop_daily_limit}
              onChange={(e) => set('drop_daily_limit', Number(e.target.value))}
            />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">同じ採集場所で次に採れるまで（分、5〜1440）</span>
            <input
              type="number"
              min={5}
              max={1440}
              className={input}
              value={s.gather_cooldown_min}
              onChange={(e) => set('gather_cooldown_min', Number(e.target.value))}
            />
          </label>
        </div>
      </Section>

      <Section icon={Megaphone} title="レイド告知（Discord連携）">
        <p className="font-tech text-xs text-zinc-500 mb-4">
          今週のレイドボスのHP・与ダメージ上位・派閥対抗ランキングを、指定した Discord チャンネルへ Bot が告知します。
        </p>
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <label className="block flex-1">
            <span className="font-tech text-xs text-zinc-400">告知先チャンネルID（17〜20桁の数字）</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="例: 123456789012345678"
              className={input}
              value={s.raid_notify_channel_id ?? ''}
              onChange={(e) => set('raid_notify_channel_id', e.target.value.replace(/[^\d]/g, '') || null)}
            />
          </label>
          <button
            type="button"
            onClick={handleRaidNotify}
            disabled={notifyingRaid}
            className="mecha-clip-sm inline-flex items-center justify-center gap-2 bg-rose-700 hover:bg-rose-600 text-white font-mecha font-bold text-sm py-2 px-5 border border-rose-400/30 disabled:opacity-60 whitespace-nowrap"
          >
            {notifyingRaid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Megaphone className="w-4 h-4" />} 今すぐ告知する
          </button>
        </div>
        <p className="font-tech text-[11px] text-zinc-500 mt-2">
          チャンネルIDを記憶させるには、下部の「保存する」ボタンも押してください。
        </p>
      </Section>

      <Section icon={Shield} title="派閥（ロール連動）">
        <FactionRoles guildId={guildId} roles={roles} value={s.faction_roles} onChange={(v) => set('faction_roles', v)} />
      </Section>

      <Section icon={Sparkles} title="派閥魔法一覧（レベル到達で習得）">
        <FactionSpellsPanel />
      </Section>

      <Section icon={Store} title="市場（メンバー同士の売り買い）">
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">手数料（%、0〜50）</span>
            <input type="number" min={0} max={50} className={input} value={s.market_fee_pct} onChange={(e) => set('market_fee_pct', Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">出品の期限（日、1〜30。過ぎたら持ち主に戻る）</span>
            <input type="number" min={1} max={30} className={input} value={s.market_days} onChange={(e) => set('market_days', Number(e.target.value))} />
          </label>
        </div>
      </Section>

      <Section icon={Swords} title="闘技場（PvP）">
        <p className="font-tech text-xs text-zinc-500 mb-4">
          魔法訓練場の奥の闘技場で、メンバー同士が戦えます（相手の動きはコンピューター）。強さは VC
          ポイント・サーバーの装備・魔導書の魔法だけで決まり、勝っても通貨や品物は増えません（戦績とランキングだけ）。
        </p>
        <label className="block max-w-xs">
          <span className="font-tech text-xs text-zinc-400">同じ相手に1日に挑める回数（1〜20）</span>
          <input
            type="number"
            min={1}
            max={20}
            className={input}
            value={s.pvp_daily_per_opponent}
            onChange={(e) => set('pvp_daily_per_opponent', Number(e.target.value))}
          />
        </label>
      </Section>

      <Section icon={Sparkles} title="無限迷宮（エンドコンテンツ）">
        <p className="font-tech text-xs text-zinc-500 mb-4">
          ストーリー第3章クリア後に解放されるダンジョンです。1〜4階層は分岐（戦闘・宝箱・罠・泉）、5階層ごとに守護ボスが登場します。
        </p>
        <div className="grid sm:grid-cols-2 gap-4 max-w-2xl">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">無限迷宮に1日に挑める回数（0〜50、0 で無制限）</span>
            <input
              type="number"
              min={0}
              max={50}
              className={input}
              value={s.labyrinth_daily_limit}
              onChange={(e) => set('labyrinth_daily_limit', Number(e.target.value))}
            />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">討伐戦レイド クリア目標の合計討伐回数（1〜10000）</span>
            <input
              type="number"
              min={1}
              max={10000}
              className={input}
              value={s.raid_target_defeats}
              onChange={(e) => set('raid_target_defeats', Number(e.target.value))}
            />
          </label>
        </div>
      </Section>

      <Section icon={Sparkles} title="エンドコンテンツ公開・伝説武具の精錬設定">
        <LegendarySettingsEditor settings={s} currencyName={currency} onChange={set} />
      </Section>

      <Section icon={Zap} title="VC・RPGレベル連動">
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-bold text-white">VCランク（レベル）とRPGランク（レベル）を同期する</div>
              <div className="font-tech text-xs text-zinc-500 mt-0.5">
                ON にすると、VCレベルとRPGレベルのうち<strong>高い方</strong>を優先して同期し、派閥魔法の習得判定やVCポイントにも反映します。
              </div>
            </div>
            <input
              type="checkbox"
              checked={s.sync_vc_rpg_level}
              onChange={(e) => set('sync_vc_rpg_level', e.target.checked)}
              className="w-5 h-5 accent-violet-500 shrink-0"
            />
          </label>
          <div className="pt-4 border-t border-zinc-800 space-y-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-bold text-white">VC経験値を獲得した際にRPG経験値も付与する</div>
                <div className="font-tech text-xs text-zinc-500 mt-0.5">
                  ON にすると、通話でVC経験値を獲得したときに、下の割合でRPGゲームの経験値も加算されます。
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.vc_exp_to_rpg_enabled}
                onChange={(e) => set('vc_exp_to_rpg_enabled', e.target.checked)}
                className="w-5 h-5 accent-violet-500 shrink-0"
              />
            </label>
            {s.vc_exp_to_rpg_enabled && (
              <label className="block max-w-xs pl-1">
                <span className="font-tech text-xs text-zinc-400">VC経験値に対するRPG経験値の付与率（%、1〜1000）</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  className={input}
                  value={s.vc_exp_to_rpg_pct}
                  onChange={(e) => set('vc_exp_to_rpg_pct', Number(e.target.value))}
                />
              </label>
            )}
          </div>
        </div>
      </Section>

      <Section icon={Zap} title="VCポイント（能力の振り分け）">
        <p className="font-tech text-xs text-zinc-500 mb-4">
          VC（通話）のレベルが1上がるごとにポイントがもらえ、メンバーが自分で 体力・攻撃力・魔力・防御力
          に振り分けます。足すだけなら無料、減らして振り直すときはサーバーの通貨がかかります。強くなった人ほど、ストーリーの敵も強くなります。
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">1レベルあたりのポイント（0〜20）</span>
            <input
              type="number"
              min={0}
              max={20}
              className={input}
              value={s.points_per_level}
              onChange={(e) => set('points_per_level', Number(e.target.value))}
            />
          </label>
          <label className="block">
            <span className="font-tech text-xs text-zinc-400">振り直しの値段（{currency}）</span>
            <input type="number" min={0} className={input} value={s.realloc_cost} onChange={(e) => set('realloc_cost', Number(e.target.value))} />
          </label>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4">
          {RPG_STAT_KEYS.map((k) => (
            <label key={k} className="block">
              <span className="font-tech text-xs text-zinc-400">
                1ptで{RPG_STAT_LABELS[k]}+（{k === 'hp' ? '1〜50' : '1〜10'}）
              </span>
              <input
                type="number"
                min={1}
                max={k === 'hp' ? 50 : 10}
                className={input}
                value={s.stat_gain[k]}
                onChange={(e) => set('stat_gain', { ...s.stat_gain, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
      </Section>

      <Section icon={Gift} title={`節目の報酬（サーバーの通貨: ${currency}）`}>
        <p className="font-tech text-xs text-zinc-500 mb-4">
          物語の節目に到達すると、メンバーの残高に通貨が入ります。1人1回だけで、0 にするとその節目の報酬は出ません。
        </p>
        <div className="space-y-3">
          {RPG_MILESTONES.map((m) => (
            <div key={m.key} className="flex items-center gap-3 bg-black/30 border border-zinc-800 rounded-lg p-3">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-white">{m.label}</div>
                <div className="font-tech text-[11px] text-zinc-500">{m.hint}</div>
              </div>
              <input
                type="number"
                min={0}
                className={`${inputBase} w-32 shrink-0 text-right`}
                value={s.rewards[m.key]}
                onChange={(e) => set('rewards', { ...s.rewards, [m.key]: Math.max(0, Number(e.target.value) || 0) })}
              />
              <span className="font-tech text-xs text-zinc-400 w-12 shrink-0">{currency}</span>
            </div>
          ))}
        </div>
      </Section>

      <div className="sticky bottom-4 flex justify-end">
        <button
          onClick={handleSave}
          disabled={saving}
          className="mecha-btn-sheen mecha-clip-sm inline-flex items-center gap-2 bg-gradient-to-r from-violet-700 to-indigo-700 hover:from-violet-600 hover:to-indigo-600 text-white font-mecha font-bold py-3 px-8 border border-violet-400/30 shadow-lg disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 保存する
        </button>
      </div>
    </div>
  );
}
