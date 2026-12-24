'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, ChevronLeft, ChevronRight, ClipboardList, LayoutGrid, List, Loader2, Pencil, Store, Trash2, Wrench, X } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import { FACTION_DEFS } from '@/lib/rpg/factions';
import { RPG_ITEM_TYPE_LABELS } from '@/lib/rpg/items';
import type { RpgShopListing } from '@/lib/rpg/shop';
import { PURCHASE_SHOP_IDS, SHOP_DEFS, defaultShopIdForItemType, type RpgShopId } from '@/lib/rpg/shops';
import type { StaffView } from '@/lib/rpg/staff';

const PAGE_SIZE = 12;
const yen = (n: number) => n.toLocaleString('ja-JP');
const when = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS_LABELS: Record<string, string> = {
  active: '出品中',
  sold: '売れた',
  cancelled: '取り下げ（本人）',
  expired: '期限切れ',
  removed: '取り下げ（従業員）',
  reverted: '取り消し',
};
const ACTION_LABELS: Record<string, string> = {
  list: '出品',
  buy: '購入',
  cancel: '取り下げ（本人）',
  expire: '期限切れ',
  remove: '取り下げ（従業員）',
  revert: '取引の取り消し',
};

const card = 'rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3';
const input = 'bg-black/50 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-white';
const btn = 'px-2.5 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50';

/**
 * メンバーページの「ショップ管理」タブ（ショップ従業員・統括だけ）。
 * マス目表示と行表示を切り替え、各アイテムの「編集」からモーダルで編集・削除できる。
 */
export default function RpgStaff({ guildId, currencyName }: { guildId: string; currencyName: string }) {
  const [view, setView] = useState<StaffView | null>(null);
  const [denied, setDenied] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [banUser, setBanUser] = useState('');
  const [newItem, setNewItem] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newShopId, setNewShopId] = useState<RpgShopId>('arms_forge');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(0);

  // 編集モーダル
  const [editing, setEditing] = useState<RpgShopListing | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editActive, setEditActive] = useState(true);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/staff`);
      const d = await res.json().catch(() => ({}));
      if (res.status === 403) return setDenied(d.error || 'ショップの従業員・統括だけが使えます');
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setView(d);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`ショップ管理を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (key: string, body: Record<string, unknown>, done: string) => {
    setBusy(key);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(done);
      await load();
      return true;
    } catch (e: any) {
      toast.error(e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const openEdit = (l: RpgShopListing) => {
    setEditing(l);
    setEditPrice(String(l.price));
    setEditStock(l.stock === null ? '' : String(l.stock));
    setEditActive(l.is_active);
  };

  if (denied) return <div className={`${card} text-sm text-zinc-400`}>{denied}</div>;
  if (error && !view) {
    return (
      <div className={`${card} flex items-center justify-between gap-2 text-xs text-rose-300`}>
        <span>ショップ管理を読み込めませんでした: {error}</span>
        <button type="button" onClick={load} className={`${btn} shrink-0 bg-zinc-800 hover:bg-zinc-700 text-white`}>
          再読み込み
        </button>
      </div>
    );
  }
  if (!view) return <Loader2 className="w-5 h-5 animate-spin text-zinc-500 mx-auto" />;
  const manager = view.role === 'manager';
  const totalPages = Math.max(1, Math.ceil(view.shop.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageShop = view.shop.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const listingBody = (l: RpgShopListing, overrides?: { price?: number; stock?: number | null; is_active?: boolean }) => ({
    item_id: l.item.id,
    shop_id: l.shop_id ?? defaultShopIdForItemType(l.item.type),
    faction_only: l.faction_only ?? null,
    price: overrides?.price ?? l.price,
    stock: overrides?.stock !== undefined ? overrides.stock : l.stock,
    min_rank: l.min_rank,
    sort: l.sort,
    is_active: overrides?.is_active ?? l.is_active,
  });

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Wrench className="w-4 h-4 text-sky-300" /> ショップ管理（{manager ? '統括' : '従業員'}）
        </div>
        <p className="text-[11px] text-zinc-500">
          ここでの操作はすべて記録され、運営がダッシュボードで見られます。
          {manager ? '統括は取引の取り消しと市場の利用停止もできます。' : ''}
        </p>
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          理由
          <input
            aria-label="理由"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="取り下げ・取り消し・利用停止の理由（記録に残ります）"
            className={`${input} flex-1`}
          />
        </label>
      </div>

      <div className={card}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Store className="w-4 h-4 text-amber-300" /> 運営ショップ
          </div>
          <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                viewMode === 'list' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" /> 行表示
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                viewMode === 'grid' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> マス目表示
            </button>
          </div>
        </div>

        {view.shop.length ? (
          viewMode === 'grid' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                {pageShop.map((l) => (
                  <div
                    key={l.id}
                    className={`flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border text-center ${
                      l.is_active ? 'bg-zinc-950/80 border-zinc-700/80' : 'bg-zinc-950/40 border-zinc-800 opacity-55'
                    }`}
                  >
                    <RpgItemIcon item={l.item} size="md" />
                    <span className="text-xs font-bold text-white leading-tight line-clamp-2 min-h-[2rem] flex items-center">
                      {l.item.name}
                    </span>
                    <span className="text-[11px] font-bold text-amber-300">
                      {yen(l.price)} {currencyName}
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      {!l.is_active ? '非表示' : l.stock === null ? '無制限' : `残り${l.stock}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEdit(l)}
                      className="mt-0.5 w-full inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-white"
                    >
                      <Pencil className="w-3 h-3" /> 編集
                    </button>
                  </div>
                ))}
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={safePage === 0}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                  >
                    <ChevronLeft className="w-4 h-4" /> 前のページ
                  </button>
                  <span className="text-xs font-bold text-zinc-400">
                    {safePage + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={safePage >= totalPages - 1}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                  >
                    次のページ <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {view.shop.map((l) => (
                <li key={l.id} className={`flex items-center justify-between gap-2 py-2 ${l.is_active ? '' : 'opacity-55'}`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RpgItemIcon item={l.item} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm text-white truncate">{l.item.name}</span>
                        {l.shop_id && SHOP_DEFS[l.shop_id] && (
                          <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px]">{SHOP_DEFS[l.shop_id].name}</span>
                        )}
                        {l.faction_only && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">{FACTION_DEFS[l.faction_only].shortName}限定</span>
                        )}
                        {!l.is_active && <span className="text-[10px] text-zinc-400">非表示</span>}
                      </div>
                      <div className="text-xs text-zinc-400">
                        <span className="text-amber-300 font-bold">{yen(l.price)} {currencyName}</span> ・{' '}
                        {l.stock === null ? '在庫 無制限' : `在庫 ${l.stock}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(l)}
                      disabled={!!busy}
                      className={`${btn} inline-flex items-center gap-1 bg-zinc-800 hover:bg-zinc-700 text-white`}
                    >
                      <Pencil className="w-3 h-3" /> 編集
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => act(`d${l.id}`, { action: 'shop_delete', id: l.id }, `${l.item.name} をやめました`)}
                      className={`${btn} bg-zinc-800 hover:bg-rose-800 text-zinc-300 hover:text-white`}
                      title="やめる"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <p className="text-xs text-zinc-500">まだ何も並んでいません。</p>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
          <select
            aria-label="足す品物"
            value={newItem}
            onChange={(e) => {
              const id = e.target.value;
              setNewItem(id);
              const found = view.items.find((x) => x.id === id);
              if (found) setNewShopId(defaultShopIdForItemType(found.type));
            }}
            className={input}
          >
            <option value="">品物を選ぶ</option>
            {view.items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </select>
          <select aria-label="足す店舗" value={newShopId} onChange={(e) => setNewShopId(e.target.value as RpgShopId)} className={input}>
            {PURCHASE_SHOP_IDS.map((sid) => (
              <option key={sid} value={sid}>
                {SHOP_DEFS[sid].name}
              </option>
            ))}
          </select>
          <input
            aria-label="足す品物の値段"
            type="number"
            min={1}
            placeholder="値段"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            className={`${input} w-24`}
          />
          <button
            disabled={!!busy || !newItem}
            onClick={async () => {
              const ok = await act(
                'new',
                {
                  action: 'shop_save',
                  id: null,
                  listing: { item_id: newItem, shop_id: newShopId, faction_only: null, price: Number(newPrice), stock: null, min_rank: 'none', sort: 0, is_active: true },
                },
                '運営ショップに足しました'
              );
              if (ok) {
                setNewItem('');
                setNewPrice('');
              }
            }}
            className={`${btn} bg-emerald-600 hover:bg-emerald-500 text-white`}
          >
            足す
          </button>
        </div>
      </div>

      {/* 編集モーダル */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setEditing(null)}>
          <div
            className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="absolute top-0 right-0 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
              <RpgItemIcon item={editing.item} size="lg" />
              <div className="text-lg font-black text-white text-center">{editing.item.name}</div>
              <div className="flex flex-wrap justify-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-bold">
                  {RPG_ITEM_TYPE_LABELS[editing.item.type]}
                </span>
                {editing.shop_id && SHOP_DEFS[editing.shop_id] && (
                  <span className="px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 text-[10px] font-bold">
                    {SHOP_DEFS[editing.shop_id].name}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-zinc-950/80 border border-zinc-800 p-3 text-xs text-zinc-300 leading-relaxed">
              {editing.item.desc || '説明はありません。'}
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                <span>値段（{currencyName}）</span>
                <input
                  aria-label={`${editing.item.name} の値段`}
                  type="number"
                  min={1}
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className={`${input} w-32 text-right`}
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                <span>在庫（空欄で無制限）</span>
                <input
                  aria-label={`${editing.item.name} の在庫`}
                  type="number"
                  min={0}
                  placeholder="無制限"
                  value={editStock}
                  onChange={(e) => setEditStock(e.target.value)}
                  className={`${input} w-32 text-right`}
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                <span>ショップに並べる</span>
                <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
              </label>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const ok = await act(
                    `s${editing.id}`,
                    {
                      action: 'shop_save',
                      id: editing.id,
                      listing: listingBody(editing, {
                        price: Number(editPrice),
                        stock: editStock === '' ? null : Number(editStock),
                        is_active: editActive,
                      }),
                    },
                    `${editing.item.name} を保存しました`
                  );
                  if (ok) setEditing(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black text-white"
              >
                保存
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const ok = await act(`d${editing.id}`, { action: 'shop_delete', id: editing.id }, `${editing.item.name} をやめました`);
                  if (ok) setEditing(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-50 text-xs font-black text-white"
              >
                やめる
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={card}>
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <ClipboardList className="w-4 h-4 text-emerald-300" /> 市場の出品
        </div>
        {view.listings.length ? (
          <ul className="space-y-2">
            {view.listings.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className="font-bold text-white">{l.item_name}</span>
                  {l.qty > 1 && <span className="text-zinc-400"> ×{l.qty}</span>}
                  <span className="text-amber-300">
                    {' '}
                    {yen(l.price)} {currencyName}
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    #{l.id}・{STATUS_LABELS[l.status] ?? l.status}・出品 {l.seller_name}
                    {l.buyer_name ? `・購入 ${l.buyer_name}` : ''}・{when(l.created_at)}
                  </span>
                </span>
                {l.status === 'active' && (
                  <button
                    disabled={!!busy}
                    onClick={() => act(`r${l.id}`, { action: 'market_remove', id: l.id, reason }, '取り下げました（品物は持ち主に戻りました）')}
                    className={`${btn} bg-zinc-700 hover:bg-zinc-600 text-white`}
                  >
                    取り下げ
                  </button>
                )}
                {l.status === 'sold' && manager && (
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (!confirm(`#${l.id}（${l.item_name}）の取引を取り消しますか？\n品物は売った人に、代金は買った人に戻ります。`)) return;
                      act(`v${l.id}`, { action: 'market_revert', id: l.id, reason }, '取引を取り消しました');
                    }}
                    className={`${btn} bg-rose-700 hover:bg-rose-600 text-white`}
                  >
                    取り消し
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-zinc-500">まだ出品はありません。</p>
        )}
      </div>

      {manager && (
        <div className={card}>
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Ban className="w-4 h-4 text-rose-300" /> 市場の利用停止
          </div>
          {view.bans.length ? (
            <ul className="space-y-2">
              {view.bans.map((b) => (
                <li key={b.user_id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    {b.name}
                    <span className="block text-[11px] text-zinc-500">
                      {b.user_id}・{b.reason || '理由なし'}・{when(b.created_at)}
                    </span>
                  </span>
                  <button
                    disabled={!!busy}
                    onClick={() => act(`u${b.user_id}`, { action: 'unban', user_id: b.user_id }, '利用停止を解除しました')}
                    className={`${btn} bg-zinc-700 text-white`}
                  >
                    解除
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-zinc-500">止めている人はいません。</p>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
            <input
              aria-label="止めるユーザーの ID"
              value={banUser}
              onChange={(e) => setBanUser(e.target.value)}
              placeholder="Discord のユーザー ID"
              className={`${input} w-52`}
            />
            <button
              disabled={!!busy || !banUser.trim()}
              onClick={async () => {
                if (await act('ban', { action: 'ban', user_id: banUser.trim(), reason }, '市場の利用を止めました')) setBanUser('');
              }}
              className={`${btn} bg-rose-700 hover:bg-rose-600 text-white`}
            >
              利用を止める
            </button>
          </div>
        </div>
      )}

      <div className={card}>
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <ClipboardList className="w-4 h-4 text-zinc-300" /> 市場の記録
        </div>
        {view.market_log.length ? (
          <ul className="space-y-1 text-xs">
            {view.market_log.map((g) => (
              <li key={g.id} className="text-zinc-300">
                <span className="text-zinc-500">{when(g.created_at)}</span> {ACTION_LABELS[g.action] ?? g.action}・#{g.listing_id}・
                {g.actor_name ?? g.actor_id ?? '自動'}
                {typeof g.data.price === 'number' ? `・${yen(g.data.price)} ${currencyName}` : ''}
                {typeof g.data.reason === 'string' && g.data.reason ? `・理由: ${g.data.reason}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-zinc-500">まだ記録はありません。</p>
        )}
      </div>
    </div>
  );
}
