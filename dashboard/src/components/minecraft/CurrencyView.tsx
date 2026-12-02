'use client';

import type React from 'react';
import { Plus, Trash2, Info } from 'lucide-react';
import { KIND_LABEL, type McData, type McForm, type SetForm, Toggle } from './settingsShared';

/** 通貨: 送金・即売り・マーケットの ON/OFF、売却価格、出品と取引の一覧 */
export default function CurrencyView({
  data,
  form,
  setForm,
  saveButton,
}: {
  data: McData | null;
  form: McForm;
  setForm: SetForm;
  saveButton: React.ReactNode;
}) {
  return (
    <>
      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 space-y-6">
        <div className="font-tech text-xs text-zinc-500">
          マイクラ内の残高はこのサーバーの通貨（{data?.currency_name ?? 'コイン'}）と同じものです。Discordの /pay・Webアクティビティのカジノやショップでもそのまま使えます。
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-center justify-between gap-4 bg-black/30 border border-zinc-800 rounded-lg p-3">
            <div>
              <div className="text-sm text-zinc-200">ゲーム内送金（/manybot:pay）</div>
              <div className="font-tech text-[11px] text-zinc-500">連携済みプレイヤー同士で鯖内通貨を送れます</div>
            </div>
            <Toggle checked={form.allow_pay} onChange={(v) => setForm({ ...form, allow_pay: v })} />
          </div>
          <div className="flex items-center justify-between gap-4 bg-black/30 border border-zinc-800 rounded-lg p-3">
            <div>
              <div className="text-sm text-zinc-200">サーバーに即売り（/manybot:sell）</div>
              <div className="font-tech text-[11px] text-zinc-500">下の値段でサーバーがアイテムをすぐ買います</div>
            </div>
            <Toggle checked={form.allow_sell} onChange={(v) => setForm({ ...form, allow_sell: v })} />
          </div>
          <div className="flex items-center justify-between gap-4 bg-black/30 border border-zinc-800 rounded-lg p-3 md:col-span-2">
            <div>
              <div className="text-sm text-zinc-200">マーケット（売却＝出品 / 買取＝購入）</div>
              <div className="font-tech text-[11px] text-zinc-500">
                売却 /manybot:shopsell で出品（何を・何個・1個いくら）、買取 /manybot:shopbuy で出品者を選んで購入。代金は鯖内通貨で出品者に入ります
              </div>
            </div>
            <Toggle checked={form.allow_market} onChange={(v) => setForm({ ...form, allow_market: v })} />
          </div>
        </div>

        <div>
          <div className="text-sm font-bold text-zinc-200 mb-2">サーバー即売りの値段（1個あたり・{data?.currency_name ?? 'コイン'}）</div>
          <div className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-3 mb-3 text-xs text-zinc-400 space-y-1 leading-relaxed">
            <p className="font-bold text-zinc-200 flex items-center gap-1.5">
              <Info className="w-4 h-4 text-cyan-400" /> ゲーム内ショップ
            </p>
            <p>
              <code className="text-cyan-300">/manybot:shop</code> か、専用アイテム「情報端末」の「ショップ」から、ショップのメニュー（売却・買取・自分の出品・サーバーに即売り）が開きます。
              「サーバーに即売り」には、ここに登録したアイテムがこの値段で並びます。
            </p>
            <p>
              情報端末は <code className="text-cyan-300">/manybot:terminal</code> でもらえます。使い方は PC は右クリック、スマホ・タブレットは長押し、Switch・PS・Xbox は使用ボタンです。
            </p>
            <p>「表示名」はサーバーに即売りの画面に表示される名前です（空欄ならゲームの言語のアイテム名）。</p>
          </div>
          <div className="space-y-2">
            {form.sell_prices.map((p, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={p.item}
                  onChange={(e) => {
                    const next = [...form.sell_prices];
                    next[i] = { ...p, item: e.target.value };
                    setForm({ ...form, sell_prices: next });
                  }}
                  placeholder="minecraft:diamond"
                  className="flex-1 min-w-0 bg-black/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                />
                <input
                  value={p.label}
                  onChange={(e) => {
                    const next = [...form.sell_prices];
                    next[i] = { ...p, label: e.target.value };
                    setForm({ ...form, sell_prices: next });
                  }}
                  maxLength={32}
                  placeholder="表示名（例: ダイヤモンド）"
                  className="w-44 min-w-0 bg-black/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
                <input
                  value={p.price}
                  onChange={(e) => {
                    const next = [...form.sell_prices];
                    next[i] = { ...p, price: e.target.value.replace(/[^\d]/g, '') };
                    setForm({ ...form, sell_prices: next });
                  }}
                  inputMode="numeric"
                  placeholder="価格"
                  className="w-28 bg-black/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
                <button
                  onClick={() => setForm({ ...form, sell_prices: form.sell_prices.filter((_, j) => j !== i) })}
                  className="text-zinc-500 hover:text-red-400 px-2"
                  title="削除"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button
              onClick={() => setForm({ ...form, sell_prices: [...form.sell_prices, { item: '', label: '', price: '' }] })}
              className="font-tech text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> アイテムを追加
            </button>
          </div>
        </div>

        {saveButton}
      </div>

      <div className="mecha-clip bg-neutral-900/80 border border-zinc-800/80 p-6">
        <div className="text-sm font-bold text-zinc-200 mb-3">マーケットに出品中（{data?.listings.length ?? 0}件）</div>
        {data && data.listings.length > 0 ? (
          <div className="divide-y divide-zinc-800">
            {data.listings.map((l) => (
              <div key={l.id} className="flex items-center gap-3 py-2 text-xs">
                <span className="text-zinc-200 w-32 truncate">{l.seller_mc_name}</span>
                <span className="font-mono text-zinc-300 flex-1 truncate">{l.item}</span>
                <span className="text-zinc-400">×{l.quantity.toLocaleString()}</span>
                <span className="text-amber-300 w-36 text-right">
                  1個 {l.unit_price.toLocaleString()} {data.currency_name}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="font-tech text-xs text-zinc-500">出品はありません</div>
        )}
      </div>

      <div className="mecha-clip bg-neutral-900/80 border border-zinc-800/80 p-6">
          <div className="text-sm font-bold text-zinc-200 mb-3">直近のマイクラ内取引</div>
          {data && data.transactions.length > 0 ? (
            <div className="space-y-1.5">
              {data.transactions.map((t) => {
                const amount = Number(t.amount);
                return (
                  <div key={t.id} className="flex items-center gap-2 text-xs">
                    <span className="text-zinc-200 truncate flex-1">
                      {t.mc_name}・{KIND_LABEL[t.kind] ?? t.kind}
                      {t.detail && <span className="text-zinc-500">（{t.detail}）</span>}
                    </span>
                    <span className={amount >= 0 ? 'text-green-400' : 'text-amber-400'}>
                      {amount >= 0 ? '+' : ''}
                      {amount.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="font-tech text-xs text-zinc-500">取引はまだありません</div>
          )}
        </div>
    </>
  );
}
