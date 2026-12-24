'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { EyeOff, Loader2, Package, Pencil, Plus, Save, X } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import {
  ITEM_ID_RE,
  SPELL_LIMITS,
  RPG_ITEM_TYPES,
  RPG_ITEM_TYPE_LABELS,
  RPG_RANKS,
  RPG_RANK_LABELS,
  consumableSummary,
  isGearType,
  type RpgConsumableEffect,
  type RpgItemDef,
  type RpgItemType,
  type RpgSpellSpec,
} from '@/lib/rpg/items';
import { EMPTY_ALLOC, RPG_STAT_KEYS, RPG_STAT_LABELS } from '@/lib/rpg/stats';
import { Section, adminApi, btnGhost, btnPrimary, input } from '../ui';

const blank = (): RpgItemDef => ({
  id: '',
  name: '',
  type: 'weapon',
  desc: '',
  color: '#c9b8ff',
  stats: { ...EMPTY_ALLOC },
  min_rank: 'none',
  is_active: true,
});
const isGear = (t: RpgItemType) => isGearType(t);

const DEFAULT_SPELL: RpgSpellSpec = { name: '', mp: 5, kind: 'attack', target: 'one', power: 20, desc: '', color: '#9ad8ff' };

const spellText = (sp: RpgSpellSpec) =>
  `魔法「${sp.name}」${sp.kind === 'heal' ? '回復' : sp.target === 'all' ? '全体攻撃' : '攻撃'} 威力${sp.power} MP${sp.mp}`;

const statText = (it: RpgItemDef) => {
  if (it.type === 'consumable' && it.effect) return consumableSummary(it.effect);
  const parts = RPG_STAT_KEYS.filter((k) => it.stats[k]).map((k) => `${RPG_STAT_LABELS[k]}${it.stats[k] > 0 ? '+' : ''}${it.stats[k]}`);
  if (it.spd) parts.push(`速${it.spd > 0 ? '+' : ''}${it.spd}`);
  return parts.join(' ');
};

/** RPG の品物（武器・防具・素材・称号）の定義。ショップやイベント報酬で配る品物はここで作る */
export default function RpgItemsPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [items, setItems] = useState<RpgItemDef[] | null>(null);
  const [filter, setFilter] = useState<RpgItemType | 'all'>('all');
  const [edit, setEdit] = useState<{ item: RpgItemDef; isNew: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await adminApi<{ items: RpgItemDef[] }>(`/api/guilds/${guildId}/rpg/items`)).items);
    } catch (e: any) {
      setItems([]);
      toast.error(`一覧の取得に失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!edit) return;
    const it = edit.item;
    if (edit.isNew && items?.some((x) => x.id === it.id)) return toast.error('同じ ID の品物があります');
    setSaving(true);
    try {
      const item = {
        ...it,
        stats: isGear(it.type) ? it.stats : EMPTY_ALLOC,
        spd: isGear(it.type) ? (it.spd ?? 0) : undefined,
        spell: it.type === 'tome' ? (it.spell ?? DEFAULT_SPELL) : undefined,
        effect: it.type === 'consumable' ? (it.effect ?? { hp: 40 }) : undefined,
      };
      await adminApi(`/api/guilds/${guildId}/rpg/items`, 'PUT', { item });
      toast.success('保存しました');
      setEdit(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const hide = async (it: RpgItemDef) => {
    if (!confirm(`「${it.name}」を非表示にしますか？\n（持っている人の分は残ります。編集で表示に戻せます）`)) return;
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/items?id=${encodeURIComponent(it.id)}`, 'DELETE');
      toast.success('非表示にしました');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const set = <K extends keyof RpgItemDef>(k: K, v: RpgItemDef[K]) => setEdit((cur) => (cur ? { ...cur, item: { ...cur.item, [k]: v } } : cur));
  const idOk = !edit || !edit.isNew || ITEM_ID_RE.test(edit.item.id);
  const shown = (items ?? []).filter((it) => filter === 'all' || it.type === filter);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader
        icon={Package}
        title="RPG 品物"
        subtitle="武器・防具・素材・称号。ショップやイベント報酬で配れます"
        eyebrow="RPG System // Items"
        tone="cyan"
      />

      {edit && (
        <Section icon={Pencil} title={edit.isNew ? '品物を追加' : `「${edit.item.name}」を編集`}>
          <div className="grid md:grid-cols-2 gap-4">
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">ID（半角英小文字・数字・_、あとから変えられません）</span>
              <input
                className={`${input} ${idOk ? '' : 'border-red-600'}`}
                value={edit.item.id}
                maxLength={30}
                disabled={!edit.isNew}
                placeholder="例: fire_sword"
                onChange={(e) => set('id', e.target.value.toLowerCase())}
              />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">名前（20文字まで）</span>
              <input className={input} value={edit.item.name} maxLength={20} onChange={(e) => set('name', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">種類</span>
              <select className={input} value={edit.item.type} onChange={(e) => set('type', e.target.value as RpgItemType)}>
                {RPG_ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {RPG_ITEM_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">装備できる最低ランク</span>
              <select className={input} value={edit.item.min_rank} onChange={(e) => set('min_rank', e.target.value as RpgItemDef['min_rank'])}>
                {RPG_RANKS.map((r) => (
                  <option key={r} value={r}>
                    {r === 'none' ? '誰でも' : `${RPG_RANK_LABELS[r]}以上`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block md:col-span-2">
              <span className="font-tech text-xs text-zinc-400">説明（100文字まで）</span>
              <input className={input} value={edit.item.desc} maxLength={100} onChange={(e) => set('desc', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">アイコンの色</span>
              <div className="flex items-center gap-2">
                <input type="color" value={edit.item.color} onChange={(e) => set('color', e.target.value)} className="h-9 w-12 bg-transparent" />
                <span className="font-tech text-xs text-zinc-400">{edit.item.color}</span>
              </div>
            </label>
            <label className="flex items-center gap-2 self-end pb-2">
              <input type="checkbox" checked={edit.item.is_active} onChange={(e) => set('is_active', e.target.checked)} />
              <span className="text-sm text-zinc-300">表示する（ショップ・報酬で選べる）</span>
            </label>
            {edit.item.type === 'tome' && <SpellFields spell={edit.item.spell ?? DEFAULT_SPELL} onChange={(sp) => set('spell', sp)} />}
            {edit.item.type === 'consumable' && <ConsumableFields effect={edit.item.effect ?? {}} onChange={(eff) => set('effect', eff)} />}
            {isGear(edit.item.type) && (
              <div className="md:col-span-2">
                <span className="font-tech text-xs text-zinc-400">装備したときの上乗せ（マイナスも可）</span>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-1">
                  {RPG_STAT_KEYS.map((k) => (
                    <label key={k} className="block">
                      <span className="text-[11px] text-zinc-500">{RPG_STAT_LABELS[k]}</span>
                      <input
                        type="number"
                        className={input}
                        value={edit.item.stats[k]}
                        min={-999}
                        max={9999}
                        onChange={(e) => set('stats', { ...edit.item.stats, [k]: Math.round(Number(e.target.value) || 0) })}
                      />
                    </label>
                  ))}
                  <label className="block">
                    <span className="text-[11px] text-zinc-500">素早さ</span>
                    <input
                      type="number"
                      className={input}
                      value={edit.item.spd ?? 0}
                      min={-99}
                      max={999}
                      onChange={(e) => set('spd', Math.round(Number(e.target.value) || 0))}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={save} disabled={saving || !idOk || !edit.item.name.trim()} className={btnPrimary}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 保存
            </button>
            <button onClick={() => setEdit(null)} className={btnGhost}>
              <X className="w-3.5 h-3.5" /> やめる
            </button>
          </div>
        </Section>
      )}

      <Section
        icon={Package}
        title="品物の一覧"
        right={
          <button onClick={() => setEdit({ item: blank(), isNew: true })} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" /> 追加
          </button>
        }
      >
        <div className="flex flex-wrap gap-1.5 mb-3">
          {(['all', ...RPG_ITEM_TYPES] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilter(t)}
              className={`font-tech text-xs px-3 py-1.5 rounded-lg border ${filter === t ? 'bg-violet-900/50 border-violet-600 text-white' : 'bg-zinc-900 border-zinc-700 text-zinc-400'}`}
            >
              {t === 'all' ? 'すべて' : RPG_ITEM_TYPE_LABELS[t]}
            </button>
          ))}
        </div>
        {!items ? (
          <div className="flex justify-center py-10 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {shown.map((it) => (
              <li key={it.id} className={`flex items-center justify-between gap-3 py-2 ${it.is_active ? '' : 'opacity-40'}`}>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: it.color }} />
                    <span className="text-white">{it.name}</span>
                    <span className="font-tech text-[10px] text-zinc-500">{it.id}</span>
                    <span className="font-tech text-[10px] px-1.5 rounded bg-zinc-800 text-zinc-300">{RPG_ITEM_TYPE_LABELS[it.type]}</span>
                    {it.min_rank !== 'none' && <span className="font-tech text-[10px] text-amber-300">{RPG_RANK_LABELS[it.min_rank]}以上</span>}
                    {!it.is_active && <span className="font-tech text-[10px] text-zinc-400">非表示</span>}
                  </span>
                  <span className="block text-xs text-zinc-500 truncate">
                    {statText(it) && <span className="text-sky-300 mr-2">{statText(it)}</span>}
                    {it.spell && <span className="text-violet-300 mr-2">{spellText(it.spell)}</span>}
                    {it.desc}
                  </span>
                </span>
                <span className="flex gap-2 shrink-0">
                  <button
                    onClick={() => setEdit({ item: { ...it, stats: { ...it.stats } }, isNew: false })}
                    className="text-zinc-400 hover:text-white"
                    title="編集"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  {it.is_active && (
                    <button onClick={() => hide(it)} className="text-zinc-400 hover:text-red-400" title="非表示にする">
                      <EyeOff className="w-4 h-4" />
                    </button>
                  )}
                </span>
              </li>
            ))}
            {shown.length === 0 && <li className="py-6 text-center text-sm text-zinc-500">この種類の品物はありません。</li>}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** 魔導書で覚える魔法の入力欄。上限はサーバーと同じ（範囲の外は保存で断られる） */
function SpellFields({ spell, onChange }: { spell: RpgSpellSpec; onChange: (sp: RpgSpellSpec) => void }) {
  const set = <K extends keyof RpgSpellSpec>(k: K, v: RpgSpellSpec[K]) => onChange({ ...spell, [k]: v });
  const heal = spell.kind === 'heal';
  const [pMin, pMax] = heal ? SPELL_LIMITS.healPower : SPELL_LIMITS.attackPower;
  return (
    <div className="md:col-span-2 grid md:grid-cols-3 gap-3 border border-violet-900/50 rounded-lg p-3">
      <span className="md:col-span-3 font-tech text-xs text-violet-300">読むと覚える魔法（威力の計算はストーリーの魔法と同じ）</span>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">魔法の名前（{SPELL_LIMITS.name}文字まで）</span>
        <input className={input} value={spell.name} maxLength={SPELL_LIMITS.name} onChange={(e) => set('name', e.target.value)} />
      </label>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">種類</span>
        <select
          className={input}
          value={heal ? 'heal' : spell.target}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'heal') onChange({ ...spell, kind: 'heal', target: 'self', power: Math.min(spell.power, SPELL_LIMITS.healPower[1]) });
            else onChange({ ...spell, kind: 'attack', target: v as 'one' | 'all', power: Math.min(spell.power, SPELL_LIMITS.attackPower[1]) });
          }}
        >
          <option value="one">攻撃（敵1体）</option>
          <option value="all">攻撃（敵全体）</option>
          <option value="heal">回復（自分）</option>
        </select>
      </label>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">色</span>
        <input type="color" value={spell.color} onChange={(e) => set('color', e.target.value)} className="h-9 w-12 bg-transparent block" />
      </label>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">
          消費MP（{SPELL_LIMITS.mp[0]}〜{SPELL_LIMITS.mp[1]}）
        </span>
        <input
          type="number"
          min={SPELL_LIMITS.mp[0]}
          max={SPELL_LIMITS.mp[1]}
          className={input}
          value={spell.mp}
          onChange={(e) => set('mp', Math.round(Number(e.target.value) || 0))}
        />
      </label>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">
          威力（{pMin}〜{pMax}）
        </span>
        <input
          type="number"
          min={pMin}
          max={pMax}
          className={input}
          value={spell.power}
          onChange={(e) => set('power', Math.round(Number(e.target.value) || 0))}
        />
      </label>
      <label className="block">
        <span className="font-tech text-xs text-zinc-400">説明（{SPELL_LIMITS.desc}文字まで）</span>
        <input className={input} value={spell.desc} maxLength={SPELL_LIMITS.desc} onChange={(e) => set('desc', e.target.value)} />
      </label>
    </div>
  );
}

/** 消耗品の効果入力欄 */
function ConsumableFields({ effect, onChange }: { effect: RpgConsumableEffect; onChange: (eff: RpgConsumableEffect) => void }) {
  const num = (k: 'hp' | 'mp' | 'atk_buff' | 'def_buff' | 'spd_buff' | 'dmg' | 'debuff', v: string) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    const next = { ...effect };
    if (n > 0) next[k] = n;
    else delete next[k];
    onChange(next);
  };
  const flag = (k: 'cure' | 'escape' | 'boss_only', v: boolean) => {
    const next = { ...effect };
    if (v) next[k] = true;
    else delete next[k];
    onChange(next);
  };
  return (
    <div className="md:col-span-2 grid md:grid-cols-4 gap-3 border border-emerald-900/50 rounded-lg p-3">
      <span className="md:col-span-4 font-tech text-xs text-emerald-300">消耗品の効果（1つ以上設定してください）</span>
      <label className="block">
        <span className="text-[11px] text-zinc-400">HP回復</span>
        <input type="number" min={0} max={9999} className={input} value={effect.hp ?? 0} onChange={(e) => num('hp', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">MP回復</span>
        <input type="number" min={0} max={999} className={input} value={effect.mp ?? 0} onChange={(e) => num('mp', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">攻撃威力</span>
        <input type="number" min={0} max={999} className={input} value={effect.dmg ?? 0} onChange={(e) => num('dmg', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">攻撃/弱体対象</span>
        <select
          className={input}
          value={effect.dmg_target ?? 'one'}
          onChange={(e) => onChange({ ...effect, dmg_target: e.target.value as 'one' | 'all' })}
        >
          <option value="one">敵単体</option>
          <option value="all">敵全体</option>
        </select>
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">攻魔バフ(T)</span>
        <input type="number" min={0} max={20} className={input} value={effect.atk_buff ?? 0} onChange={(e) => num('atk_buff', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">防御バフ(T)</span>
        <input type="number" min={0} max={20} className={input} value={effect.def_buff ?? 0} onChange={(e) => num('def_buff', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">素早さバフ(T)</span>
        <input type="number" min={0} max={20} className={input} value={effect.spd_buff ?? 0} onChange={(e) => num('spd_buff', e.target.value)} />
      </label>
      <label className="block">
        <span className="text-[11px] text-zinc-400">敵弱体(T)</span>
        <input type="number" min={0} max={20} className={input} value={effect.debuff ?? 0} onChange={(e) => num('debuff', e.target.value)} />
      </label>
      <div className="md:col-span-4 flex flex-wrap gap-4 pt-1 text-xs text-zinc-300">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={!!effect.cure} onChange={(e) => flag('cure', e.target.checked)} /> 状態回復
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={!!effect.escape} onChange={(e) => flag('escape', e.target.checked)} /> 戦闘離脱
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={!!effect.boss_only} onChange={(e) => flag('boss_only', e.target.checked)} /> ボス戦専用
        </label>
      </div>
    </div>
  );
}
