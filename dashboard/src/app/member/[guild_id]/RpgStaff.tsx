'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, ClipboardList, Loader2, Store, Wrench } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { FACTION_DEFS } from '@/lib/rpg/factions';
import type { RpgShopListing } from '@/lib/rpg/shop';
import { PURCHASE_SHOP_IDS, SHOP_DEFS, defaultShopIdForItemType, type RpgShopId } from '@/lib/rpg/shops';
import type { StaffView } from '@/lib/rpg/staff';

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
const input = 'bg-black/50 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-white';
const btn = 'px-2 py-1 rounded-lg text-xs font-bold disabled:opacity-50';

/** 運営ショップの1行（値段・在庫・並べるかを直して保存） */
function ShopRow({ l, busy, onSave, onDelete }: { l: RpgShopListing; busy: boolean; onSave: (l: RpgShopListing) => void; onDelete: () => void }) {
  const [price, setPrice] = useState(String(l.price));
  const [stock, setStock] = useState(l.stock === null ? '' : String(l.stock));
  const [active, setActive] = useState(l.is_active);
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-bold text-white min-w-[6rem]">{l.item.name}</span>
      {l.shop_id && SHOP_DEFS[l.shop_id] && (
        <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px]">{SHOP_DEFS[l.shop_id].name}</span>
      )}
      {l.faction_only && (
        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">{FACTION_DEFS[l.faction_only].shortName}限定</span>
      )}
      <input aria-label={`${l.item.name} の値段`} type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} className={`${input} w-24`} />
      <input
        aria-label={`${l.item.name} の在庫`}
        type="number"
        min={0}
        placeholder="無制限"
        value={stock}
        onChange={(e) => setStock(e.target.value)}
        className={`${input} w-20`}
      />
      <label className="flex items-center gap-1 text-xs text-zinc-300">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> 並べる
      </label>
      <button
        disabled={busy}
        onClick={() => onSave({ ...l, price: Number(price), stock: stock === '' ? null : Number(stock), is_active: active })}
        className={`${btn} bg-emerald-600 hover:bg-emerald-500`}
      >
        保存
      </button>
      <button disabled={busy} onClick={onDelete} className={`${btn} bg-zinc-700 hover:bg-zinc-600`}>
        やめる
      </button>
    </li>
  );
}

/**
 * メンバーページの「ショップ管理」タブ（ショップ従業員・統括だけ）。
 * 従業員: 運営ショップの出品の追加・編集・やめる、市場の記録、出品の取り下げ。統括: さらに取引の取り消しと市場の利用停止。
 * できるかどうかはサーバーが毎回ロールで確かめる（ここで隠すのは見た目だけ）。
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
  const listingBody = (l: RpgShopListing) => ({
    item_id: l.item.id,
    shop_id: l.shop_id ?? defaultShopIdForItemType(l.item.type),
    faction_only: l.faction_only ?? null,
    price: l.price,
    stock: l.stock,
    min_rank: l.min_rank,
    sort: l.sort,
    is_active: l.is_active,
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
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Store className="w-4 h-4 text-amber-300" /> 運営ショップ
        </div>
        {view.shop.length ? (
          <ul className="space-y-2">
            {view.shop.map((l) => (
              <ShopRow
                key={l.id}
                l={l}
                busy={!!busy}
                onSave={(next) => act(`s${l.id}`, { action: 'shop_save', id: l.id, listing: listingBody(next) }, `${l.item.name} を保存しました`)}
                onDelete={() => act(`d${l.id}`, { action: 'shop_delete', id: l.id }, `${l.item.name} をやめました`)}
              />
            ))}
          </ul>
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
            className={`${btn} bg-emerald-600 hover:bg-emerald-500`}
          >
            足す
          </button>
        </div>
      </div>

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
                    className={`${btn} bg-zinc-700 hover:bg-zinc-600`}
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
                    className={`${btn} bg-rose-700 hover:bg-rose-600`}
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
                    className={`${btn} bg-zinc-700`}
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
              className={`${btn} bg-rose-700 hover:bg-rose-600`}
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
