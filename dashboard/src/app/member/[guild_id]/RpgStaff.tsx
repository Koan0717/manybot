'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Ban, Check, ChevronLeft, ChevronRight, ClipboardList, ExternalLink, LayoutGrid, List, Loader2, Minus, Pencil, Plus, Search, Store, Trash2, Wrench, X } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import { FACTION_DEFS } from '@/lib/rpg/factions';
import { RPG_ITEM_TYPE_LABELS, type RpgItemDef } from '@/lib/rpg/items';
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
  const [openingDashboard, setOpeningDashboard] = useState(false);

  const openShopDashboard = async () => {
    setOpeningDashboard(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/shop-admin`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        toast.error(data.error || 'ショップ設定に入れませんでした');
        setOpeningDashboard(false);
        return;
      }
      try {
        localStorage.setItem('dashboard_session', data.token);
      } catch {}
      const url = new URL(data.redirect || `/dashboard/${guildId}/shop`, window.location.href);
      url.searchParams.set('session_token', data.token);
      window.location.href = url.pathname + url.search;
    } catch {
      toast.error('ショップ設定に入れませんでした');
      setOpeningDashboard(false);
    }
  };
  const [reason, setReason] = useState('');
  const [banUser, setBanUser] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(0);

  // アイテム追加モーダル（マス目から複数選択してまとめて追加）
  type DraftAddItem = { item: RpgItemDef; shop_id: RpgShopId; price: number; stock: number | null };
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addPage, setAddPage] = useState(0);
  const [addDrafts, setAddDrafts] = useState<DraftAddItem[]>([]);
  const [picking, setPicking] = useState<RpgItemDef | null>(null);
  const [pickShopId, setPickShopId] = useState<RpgShopId>('arms_forge');
  const [pickPrice, setPickPrice] = useState('100');
  const [pickUnlimited, setPickUnlimited] = useState(true);
  const [pickStock, setPickStock] = useState('1');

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

  const openAddModal = () => {
    setAddOpen(true);
    setAddQuery('');
    setAddPage(0);
    setPicking(null);
  };

  const openPickItem = (it: RpgItemDef) => {
    const existing = addDrafts.find((d) => d.item.id === it.id);
    setPicking(it);
    setPickShopId(existing?.shop_id ?? defaultShopIdForItemType(it.type));
    setPickPrice(String(existing?.price ?? 100));
    if (existing && existing.stock !== null) {
      setPickUnlimited(false);
      setPickStock(String(existing.stock));
    } else {
      setPickUnlimited(true);
      setPickStock('1');
    }
  };

  const savePickToDraft = () => {
    if (!picking) return;
    const p = Number(pickPrice);
    if (!Number.isInteger(p) || p < 1) {
      toast.error('値段は 1 以上の整数で決めてください');
      return;
    }
    let st: number | null = null;
    if (!pickUnlimited) {
      const s = Number(pickStock);
      if (!Number.isInteger(s) || s < 1) {
        toast.error('個数は 1 以上の整数で決めてください');
        return;
      }
      st = s;
    }
    setAddDrafts((cur) => {
      const idx = cur.findIndex((d) => d.item.id === picking.id);
      const nextItem: DraftAddItem = { item: picking, shop_id: pickShopId, price: p, stock: st };
      if (idx >= 0) {
        const copy = [...cur];
        copy[idx] = nextItem;
        return copy;
      }
      return [...cur, nextItem];
    });
    setPicking(null);
  };

  const submitAddDrafts = async () => {
    if (addDrafts.length === 0) return;
    setBusy('add_batch');
    const failed: DraftAddItem[] = [];
    let okCount = 0;
    try {
      for (const d of addDrafts) {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/staff`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'shop_save',
            id: null,
            listing: {
              item_id: d.item.id,
              shop_id: d.shop_id,
              faction_only: null,
              price: d.price,
              stock: d.stock,
              min_rank: 'none',
              sort: 0,
              is_active: true,
            },
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          failed.push(d);
          toast.error(`${d.item.name}: ${body.error || `HTTP ${res.status}`}`);
        } else {
          okCount++;
        }
      }
      if (okCount > 0) {
        toast.success(`${okCount} 件を運営ショップに追加しました`);
        await load();
      }
      setAddDrafts(failed);
      if (failed.length === 0) {
        setAddOpen(false);
        setPicking(null);
      }
    } catch (e: any) {
      toast.error(e?.message || '追加できませんでした');
    } finally {
      setBusy(null);
    }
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
  const viewer = view.role === 'viewer';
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
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Wrench className="w-4 h-4 text-sky-300" /> ショップ管理（{manager ? '統括' : viewer ? '従業員・閲覧のみ' : '従業員'}）
          </div>
          {manager && (
            <button
              type="button"
              onClick={openShopDashboard}
              disabled={openingDashboard}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50"
            >
              {openingDashboard ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
              ショップダッシュボードを開く
            </button>
          )}
        </div>
        <p className="text-[11px] text-zinc-500">
          {viewer
            ? '閲覧専用モードです。運営ショップのラインナップや市場の記録を確認できます。'
            : `ここでの操作はすべて記録され、運営がダッシュボードで見られます。${manager ? '統括は取引の取り消しと市場の利用停止もできます。' : ''}`}
        </p>
        {!viewer && (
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
        )}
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
                    {!viewer && (
                      <button
                        type="button"
                        onClick={() => openEdit(l)}
                        className="mt-0.5 w-full inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-white"
                      >
                        <Pencil className="w-3 h-3" /> 編集
                      </button>
                    )}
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
                  {!viewer && (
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
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <p className="text-xs text-zinc-500">まだ何も並んでいません。</p>
        )}

        {!viewer && (
          <div className="flex items-center justify-between gap-2 border-t border-zinc-800 pt-3">
            <span className="text-[11px] text-zinc-500">
              {addDrafts.length > 0 ? `未追加の選択中: ${addDrafts.length} 件` : 'マス目から品物を選んで追加できます'}
            </span>
            <button
              type="button"
              disabled={!!busy}
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black text-white transition"
            >
              <Plus className="w-4 h-4" />
              追加する
            </button>
          </div>
        )}
      </div>

      {/* アイテム追加モーダル（マス目表示＋複数選択カート） */}
      {addOpen && (() => {
        const q = addQuery.trim().toLowerCase();
        const candidates = view.items.filter(
          (it) => !q || it.name.toLowerCase().includes(q) || RPG_ITEM_TYPE_LABELS[it.type].toLowerCase().includes(q)
        );
        const addTotalPages = Math.max(1, Math.ceil(candidates.length / PAGE_SIZE));
        const safeAddPage = Math.min(addPage, addTotalPages - 1);
        const pageCandidates = candidates.slice(safeAddPage * PAGE_SIZE, (safeAddPage + 1) * PAGE_SIZE);
        const draftMap = new Map(addDrafts.map((d) => [d.item.id, d]));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setAddOpen(false)}>
            <div
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {picking && (
                    <button
                      type="button"
                      onClick={() => setPicking(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> 戻る
                    </button>
                  )}
                  <h3 className="text-sm font-black text-white">
                    {picking ? `${picking.name} の設定` : '運営ショップにアイテムを追加'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                  aria-label="閉じる"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {picking ? (
                <div className="space-y-4">
                  <div className="flex flex-col items-center gap-2 pt-1">
                    <RpgItemIcon item={picking} size="lg" />
                    <div className="text-lg font-black text-white text-center">{picking.name}</div>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-bold">
                      {RPG_ITEM_TYPE_LABELS[picking.type]}
                    </span>
                    {picking.desc && (
                      <p className="text-xs text-zinc-400 text-center leading-relaxed max-w-sm">{picking.desc}</p>
                    )}
                  </div>

                  <div className="space-y-3 rounded-2xl bg-zinc-950/80 border border-zinc-800 p-4">
                    <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                      <span>店舗</span>
                      <select
                        aria-label="足す店舗"
                        value={pickShopId}
                        onChange={(e) => setPickShopId(e.target.value as RpgShopId)}
                        className={`${input} max-w-[220px]`}
                      >
                        {PURCHASE_SHOP_IDS.map((sid) => (
                          <option key={sid} value={sid}>
                            {SHOP_DEFS[sid].name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                      <span>値段（{currencyName}）</span>
                      <input
                        aria-label="足す品物の値段"
                        type="number"
                        min={1}
                        value={pickPrice}
                        onChange={(e) => setPickPrice(e.target.value)}
                        className={`${input} w-32 text-right`}
                      />
                    </label>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                        <span>個数（在庫）</span>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                          <input
                            type="checkbox"
                            checked={pickUnlimited}
                            onChange={(e) => setPickUnlimited(e.target.checked)}
                          />
                          無制限
                        </label>
                      </div>
                      {!pickUnlimited && (
                        <div className="flex items-center justify-center gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() => setPickStock((s) => String(Math.max(1, (Number(s) || 1) - 1)))}
                            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-white"
                            aria-label="個数を減らす"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            aria-label="足す品物の個数"
                            type="number"
                            min={1}
                            value={pickStock}
                            onChange={(e) => setPickStock(e.target.value)}
                            className={`${input} w-24 text-center font-bold`}
                          />
                          <button
                            type="button"
                            onClick={() => setPickStock((s) => String((Number(s) || 0) + 1))}
                            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-white"
                            aria-label="個数を増やす"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={savePickToDraft}
                    className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black text-white flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    選択リストに入れる
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      aria-label="追加するアイテム検索"
                      value={addQuery}
                      onChange={(e) => {
                        setAddQuery(e.target.value);
                        setAddPage(0);
                      }}
                      placeholder="アイテム名・種類で検索"
                      className="w-full bg-black/50 border border-zinc-700 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500"
                    />
                  </div>

                  {pageCandidates.length === 0 ? (
                    <p className="text-xs text-zinc-500 text-center py-6">該当するアイテムがありません。</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2.5">
                      {pageCandidates.map((it) => {
                        const drafted = draftMap.get(it.id);
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => openPickItem(it)}
                            className={`relative flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border text-center transition active:scale-95 ${
                              drafted
                                ? 'bg-emerald-500/15 border-emerald-400/70'
                                : 'bg-zinc-950/80 border-zinc-700/80 hover:border-emerald-500/60 hover:bg-zinc-900'
                            }`}
                          >
                            {drafted && (
                              <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-200 text-[9px] font-black">
                                {drafted.stock === null ? '選択中' : `${drafted.stock}個`}
                              </span>
                            )}
                            <RpgItemIcon item={it} size="md" />
                            <span className="text-xs font-bold text-white leading-tight line-clamp-2 min-h-[2rem] flex items-center">
                              {it.name}
                            </span>
                            <span className="text-[10px] text-zinc-400">
                              {drafted ? `${yen(drafted.price)} ${currencyName}` : RPG_ITEM_TYPE_LABELS[it.type]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {addTotalPages > 1 && (
                    <div className="flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setAddPage((p) => Math.max(0, p - 1))}
                        disabled={safeAddPage === 0}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" /> 前のページ
                      </button>
                      <span className="text-xs font-bold text-zinc-400">
                        {safeAddPage + 1} / {addTotalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAddPage((p) => Math.min(addTotalPages - 1, p + 1))}
                        disabled={safeAddPage >= addTotalPages - 1}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                      >
                        次のページ <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* 選択済みリスト＆まとめて追加 */}
                  <div className="border-t border-zinc-800 pt-3 space-y-2.5">
                    <div className="text-xs font-bold text-zinc-300">
                      選択中のアイテム（{addDrafts.length} 件）
                    </div>
                    {addDrafts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {addDrafts.map((d) => (
                          <div
                            key={d.item.id}
                            className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-xl bg-zinc-950 border border-emerald-500/40 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() => openPickItem(d.item)}
                              className="inline-flex items-center gap-1.5 text-white hover:text-emerald-200"
                            >
                              <RpgItemIcon item={d.item} size="sm" />
                              <span className="font-bold">{d.item.name}</span>
                              <span className="text-zinc-400">
                                {d.stock === null ? '無制限' : `${d.stock}個`}・{yen(d.price)}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setAddDrafts((cur) => cur.filter((x) => x.item.id !== d.item.id))}
                              className="p-0.5 rounded text-zinc-500 hover:text-rose-300"
                              aria-label={`${d.item.name} を外す`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={addDrafts.length === 0 || !!busy}
                      onClick={submitAddDrafts}
                      className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-black text-white flex items-center justify-center gap-1.5"
                    >
                      {busy === 'add_batch' && <Loader2 className="w-4 h-4 animate-spin" />}
                      {addDrafts.length > 0 ? `追加する（${addDrafts.length} 件）` : 'アイテムを選択してください'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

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
                {l.status === 'active' && !viewer && (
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
