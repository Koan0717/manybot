'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { Loader2, Pencil, Plus, Save, Store, Trash2, X } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import { RPG_ITEM_TYPE_LABELS, RPG_RANKS, RPG_RANK_LABELS, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';
import { FACTION_DEFS, RPG_FACTIONS, type RpgFaction } from '@/lib/rpg/factions';
import type { RpgShopListing } from '@/lib/rpg/shop';
import { PURCHASE_SHOP_IDS, SHOP_DEFS, defaultShopIdForItemType, type RpgShopId } from '@/lib/rpg/shops';
import { Section, adminApi, btnGhost, btnPrimary, input, loadCurrencyName } from '../ui';

interface Form {
  id: string | null;
  item_id: string;
  shop_id: RpgShopId;
  faction_only: RpgFaction | '';
  price: string;
  /** 空欄 = 無制限 */
  stock: string;
  min_rank: RpgRank;
  sort: string;
  is_active: boolean;
}

const toForm = (l: RpgShopListing): Form => ({
  id: l.id,
  item_id: l.item.id,
  shop_id: l.shop_id ?? defaultShopIdForItemType(l.item.type),
  faction_only: l.faction_only ?? '',
  price: String(l.price),
  stock: l.stock === null ? '' : String(l.stock),
  min_rank: l.min_rank,
  sort: String(l.sort),
  is_active: l.is_active,
});

/** RPG のサーバーショップ。メンバーが鯖内通貨で買える品物を並べる */
export default function RpgShopAdminPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [listings, setListings] = useState<RpgShopListing[] | null>(null);
  const [items, setItems] = useState<RpgItemDef[]>([]);
  const [currency, setCurrency] = useState('コイン');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, i] = await Promise.all([
        adminApi<{ listings: RpgShopListing[] }>(`/api/guilds/${guildId}/rpg/shop`),
        adminApi<{ items: RpgItemDef[] }>(`/api/guilds/${guildId}/rpg/items`),
      ]);
      setListings(s.listings);
      setItems(i.items);
    } catch (e: any) {
      setListings([]);
      toast.error(`一覧の取得に失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
    loadCurrencyName(guildId).then(setCurrency);
  }, [load, guildId]);

  const newForm = (): Form => {
    const first = items.find((i) => i.is_active);
    return {
      id: null,
      item_id: first?.id ?? '',
      shop_id: first ? defaultShopIdForItemType(first.type) : 'arms_forge',
      faction_only: '',
      price: '100',
      stock: '',
      min_rank: 'none',
      sort: '0',
      is_active: true,
    };
  };

  const intOrNull = (s: string) => (s.trim() === '' ? null : Number(s));
  const save = async () => {
    if (!form) return;
    const price = Number(form.price);
    const stock = intOrNull(form.stock);
    const sort = Number(form.sort || 0);
    if (!Number.isInteger(price) || price < 0) return toast.error('値段は 0 以上の整数にしてください');
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return toast.error('在庫は 0 以上の整数か、空欄（無制限）にしてください');
    if (!Number.isInteger(sort)) return toast.error('並び順は整数にしてください');
    setSaving(true);
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/shop`, 'PUT', {
        id: form.id,
        listing: { item_id: form.item_id, shop_id: form.shop_id, faction_only: form.faction_only || null, price, stock, min_rank: form.min_rank, sort, is_active: form.is_active },
      });
      toast.success('保存しました');
      setForm(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (l: RpgShopListing) => {
    if (!confirm(`「${l.item.name}」をショップから外しますか？\n（買った人の持ち物は残ります）`)) return;
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/shop?id=${l.id}`, 'DELETE');
      toast.success('外しました');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((cur) => (cur ? { ...cur, [k]: v } : cur));
  // 編集中の出品の品物が非表示でも選べるように残す
  const choices = items.filter((i) => i.is_active || i.id === form?.item_id);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader
        icon={Store}
        title="RPG サーバーショップ"
        subtitle={`メンバーが ${currency} で買える品物を並べます`}
        eyebrow="RPG System // Shop"
        tone="cyan"
      />

      {form && (
        <Section icon={Pencil} title={form.id ? '出品を編集' : '出品を追加'}>
          <div className="grid md:grid-cols-3 gap-4">
            <label className="block md:col-span-3">
              <span className="font-tech text-xs text-zinc-400">品物（品物ページで作ったもの）</span>
              <select
                className={input}
                value={form.item_id}
                onChange={(e) => {
                  const id = e.target.value;
                  const found = choices.find((x) => x.id === id);
                  setForm((cur) => (cur ? { ...cur, item_id: id, ...(cur.id === null && found ? { shop_id: defaultShopIdForItemType(found.type) } : {}) } : cur));
                }}
              >
                {choices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}（{RPG_ITEM_TYPE_LABELS[i.type]}）{i.is_active ? '' : ' ※非表示'}
                  </option>
                ))}
              </select>
            </label>
            <label className="block md:col-span-2">
              <span className="font-tech text-xs text-zinc-400">陳列店舗</span>
              <select className={input} value={form.shop_id} onChange={(e) => set('shop_id', e.target.value as RpgShopId)}>
                {PURCHASE_SHOP_IDS.map((sid) => (
                  <option key={sid} value={sid}>
                    {SHOP_DEFS[sid].name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">派閥限定</span>
              <select className={input} value={form.faction_only} onChange={(e) => set('faction_only', e.target.value as RpgFaction | '')}>
                <option value="">全派閥</option>
                {RPG_FACTIONS.map((f) => (
                  <option key={f} value={f}>
                    {FACTION_DEFS[f].name}限定
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">値段（{currency}）</span>
              <input type="number" min={0} className={input} value={form.price} onChange={(e) => set('price', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">在庫（空欄で無制限）</span>
              <input type="number" min={0} className={input} value={form.stock} placeholder="無制限" onChange={(e) => set('stock', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">買えるランク</span>
              <select className={input} value={form.min_rank} onChange={(e) => set('min_rank', e.target.value as RpgRank)}>
                {RPG_RANKS.map((r) => (
                  <option key={r} value={r}>
                    {r === 'none' ? '誰でも' : `${RPG_RANK_LABELS[r]}以上`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">並び順（小さいほど上）</span>
              <input type="number" className={input} value={form.sort} onChange={(e) => set('sort', e.target.value)} />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 md:col-span-2">
              <input type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
              <span className="text-sm text-zinc-300">ショップに出す</span>
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={save} disabled={saving || !form.item_id} className={btnPrimary}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 保存
            </button>
            <button onClick={() => setForm(null)} className={btnGhost}>
              <X className="w-3.5 h-3.5" /> やめる
            </button>
          </div>
        </Section>
      )}

      <Section
        icon={Store}
        title="出品の一覧"
        right={
          <button onClick={() => setForm(newForm())} disabled={!items.length} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" /> 追加
          </button>
        }
      >
        {!listings ? (
          <div className="flex justify-center py-10 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : listings.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">まだ何も並んでいません。「追加」から品物を並べてください。</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {listings.map((l) => (
              <li key={l.id} className={`flex items-center justify-between gap-3 py-2 ${l.is_active ? '' : 'opacity-40'}`}>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: l.item.color }} />
                  <span className="text-white truncate">{l.item.name}</span>
                  <span className="font-tech text-[10px] px-1.5 rounded bg-zinc-800 text-zinc-300">{RPG_ITEM_TYPE_LABELS[l.item.type]}</span>
                  {l.shop_id && SHOP_DEFS[l.shop_id] && (
                    <span className="font-tech text-[10px] px-1.5 rounded bg-cyan-950/70 text-cyan-300">{SHOP_DEFS[l.shop_id].name}</span>
                  )}
                  {l.faction_only && (
                    <span className="font-tech text-[10px] px-1.5 rounded bg-violet-950/70 text-violet-300">{FACTION_DEFS[l.faction_only].shortName}限定</span>
                  )}
                  {l.min_rank !== 'none' && <span className="font-tech text-[10px] text-amber-300">{RPG_RANK_LABELS[l.min_rank]}以上</span>}
                  {!l.is_active && <span className="font-tech text-[10px] text-zinc-400">非表示</span>}
                </span>
                <span className="flex items-center gap-4 shrink-0">
                  <span className="font-tech text-xs text-zinc-400">{l.stock === null ? '在庫 無制限' : `在庫 ${l.stock}`}</span>
                  <span className="font-tech text-sm text-emerald-300 w-28 text-right">
                    {l.price.toLocaleString('ja-JP')} {currency}
                  </span>
                  <button onClick={() => setForm(toForm(l))} className="text-zinc-400 hover:text-white" title="編集">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => remove(l)} className="text-zinc-400 hover:text-red-400" title="ショップから外す">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
