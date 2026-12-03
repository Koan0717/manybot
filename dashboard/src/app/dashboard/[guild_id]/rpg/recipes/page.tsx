'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { EyeOff, Hammer, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import { ITEM_ID_RE, RPG_ITEM_TYPE_LABELS, RPG_RANKS, RPG_RANK_LABELS, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';
import { MAX_RECIPE_INPUTS, type RpgRecipe } from '@/lib/rpg/crafting';
import { Section, adminApi, btnGhost, btnPrimary, input, loadCurrencyName } from '../ui';

interface Form {
  isNew: boolean;
  id: string;
  output: string;
  outQty: string;
  rows: { item_id: string; qty: string }[];
  cost: string;
  min_rank: RpgRank;
  sort: string;
  is_active: boolean;
}

const toForm = (r: RpgRecipe): Form => ({
  isNew: false,
  id: r.id,
  output: r.output.item_id,
  outQty: String(r.output.qty),
  rows: r.inputs.map((i) => ({ item_id: i.item_id, qty: String(i.qty) })),
  cost: String(r.cost),
  min_rank: r.min_rank,
  sort: String(r.sort),
  is_active: r.is_active,
});

/** 工房のレシピ。素材から武器・防具・魔導書・称号を作る */
export default function RpgRecipesPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [recipes, setRecipes] = useState<RpgRecipe[] | null>(null);
  const [items, setItems] = useState<RpgItemDef[]>([]);
  const [currency, setCurrency] = useState('コイン');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, i] = await Promise.all([
        adminApi<{ recipes: RpgRecipe[] }>(`/api/guilds/${guildId}/rpg/recipes`),
        adminApi<{ items: RpgItemDef[] }>(`/api/guilds/${guildId}/rpg/items`),
      ]);
      setRecipes(r.recipes);
      setItems(i.items);
    } catch (e: any) {
      setRecipes([]);
      toast.error(`一覧の取得に失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
    loadCurrencyName(guildId).then(setCurrency);
  }, [load, guildId]);

  const name = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  const materials = items.filter((i) => i.type === 'material');
  const products = items.filter((i) => i.type !== 'material');

  const newForm = (): Form => ({
    isNew: true,
    id: '',
    output: products.find((i) => i.is_active)?.id ?? '',
    outQty: '1',
    rows: materials.length ? [{ item_id: materials.find((m) => m.is_active)?.id ?? materials[0].id, qty: '1' }] : [],
    cost: '0',
    min_rank: 'none',
    sort: '0',
    is_active: true,
  });

  const save = async () => {
    if (!form) return;
    if (form.isNew && recipes?.some((r) => r.id === form.id)) return toast.error('同じ ID のレシピがあります');
    const inputs = form.rows.map((r) => ({ item_id: r.item_id, qty: Number(r.qty) }));
    if (!inputs.length) return toast.error('材料を1つ以上決めてください');
    if (inputs.some((r) => !Number.isInteger(r.qty) || r.qty < 1 || r.qty > 99)) return toast.error('材料の個数は 1〜99 にしてください');
    const outQty = Number(form.outQty);
    if (!Number.isInteger(outQty) || outQty < 1 || outQty > 10) return toast.error('できる数は 1〜10 にしてください');
    const cost = form.cost.trim() === '' ? 0 : Number(form.cost);
    if (!Number.isInteger(cost) || cost < 0) return toast.error(`${currency}は 0 以上の整数にしてください`);
    const sort = Number(form.sort || 0);
    if (!Number.isInteger(sort)) return toast.error('並び順は整数にしてください');
    setSaving(true);
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/recipes`, 'PUT', {
        recipe: { id: form.id, output: { item_id: form.output, qty: outQty }, inputs, cost, min_rank: form.min_rank, sort, is_active: form.is_active },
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

  const hide = async (r: RpgRecipe) => {
    if (!confirm(`「${name(r.output.item_id)}」のレシピを非表示にしますか？\n（作れなくなります。作った品物は残ります。編集で表示に戻せます）`)) return;
    try {
      await adminApi(`/api/guilds/${guildId}/rpg/recipes?id=${encodeURIComponent(r.id)}`, 'DELETE');
      toast.success('非表示にしました');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((cur) => (cur ? { ...cur, [k]: v } : cur));
  const setRow = (i: number, patch: Partial<Form['rows'][number]>) =>
    setForm((cur) => (cur ? { ...cur, rows: cur.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : cur));
  const idOk = !form || !form.isNew || ITEM_ID_RE.test(form.id);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader icon={Hammer} title="RPG 工房のレシピ" subtitle="素材から武器・防具・魔導書を作るレシピ" eyebrow="RPG System // Recipes" tone="cyan" />

      {form && (
        <Section icon={Pencil} title={form.isNew ? 'レシピを追加' : 'レシピを編集'}>
          <div className="grid md:grid-cols-3 gap-4">
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">ID（半角英小文字・数字・_、あとから変えられません）</span>
              <input
                className={`${input} ${idOk ? '' : 'border-red-600'}`}
                value={form.id}
                maxLength={30}
                disabled={!form.isNew}
                placeholder="例: craft_fire_sword"
                onChange={(e) => set('id', e.target.value.toLowerCase())}
              />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">できる物</span>
              <select className={input} value={form.output} onChange={(e) => set('output', e.target.value)}>
                {products
                  .filter((i) => i.is_active || i.id === form.output)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}（{RPG_ITEM_TYPE_LABELS[i.type]}）
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">できる数（1〜10）</span>
              <input type="number" min={1} max={10} className={input} value={form.outQty} onChange={(e) => set('outQty', e.target.value)} />
            </label>
            <div className="md:col-span-3">
              <span className="font-tech text-xs text-zinc-400">材料（素材だけ・{MAX_RECIPE_INPUTS}種類まで）</span>
              <div className="space-y-2 mt-1">
                {form.rows.map((r, i) => (
                  <div key={i} className="flex gap-2">
                    <select className={input} value={r.item_id} onChange={(e) => setRow(i, { item_id: e.target.value })}>
                      {materials
                        .filter((m) => m.is_active || m.id === r.item_id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      className={`${input} w-24`}
                      value={r.qty}
                      onChange={(e) => setRow(i, { qty: e.target.value })}
                      aria-label="個数"
                    />
                    <button
                      onClick={() =>
                        set(
                          'rows',
                          form.rows.filter((_, j) => j !== i)
                        )
                      }
                      className="text-zinc-400 hover:text-red-400 px-1"
                      title="この行を消す"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {form.rows.length < MAX_RECIPE_INPUTS && materials.length > 0 && (
                  <button onClick={() => set('rows', [...form.rows, { item_id: materials[0].id, qty: '1' }])} className={btnGhost}>
                    <Plus className="w-3.5 h-3.5" /> 材料を足す
                  </button>
                )}
              </div>
            </div>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">必要な{currency}（0 でなし）</span>
              <input type="number" min={0} className={input} value={form.cost} onChange={(e) => set('cost', e.target.value)} />
            </label>
            <label className="block">
              <span className="font-tech text-xs text-zinc-400">作れるランク</span>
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
            <label className="flex items-center gap-2 md:col-span-3">
              <input type="checkbox" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
              <span className="text-sm text-zinc-300">表示する（メンバーが作れる）</span>
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={save} disabled={saving || !idOk || !form.id || !form.output} className={btnPrimary}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 保存
            </button>
            <button onClick={() => setForm(null)} className={btnGhost}>
              <X className="w-3.5 h-3.5" /> やめる
            </button>
          </div>
        </Section>
      )}

      <Section
        icon={Hammer}
        title="レシピの一覧"
        right={
          <button onClick={() => setForm(newForm())} disabled={!items.length} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" /> 追加
          </button>
        }
      >
        <p className="font-tech text-xs text-zinc-500 mb-3">
          イベント限定の素材を品物ページで作り、それを材料にすれば限定レシピになります。ランクを付けると、そのランク以上のメンバーだけが作れます。
        </p>
        {!recipes ? (
          <div className="flex justify-center py-10 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : recipes.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">レシピがありません。「追加」から作ってください。</p>
        ) : (
          <ul className="divide-y divide-zinc-800">
            {recipes.map((r) => (
              <li key={r.id} className={`flex items-center justify-between gap-3 py-2 ${r.is_active ? '' : 'opacity-40'}`}>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-white">
                      {name(r.output.item_id)}
                      {r.output.qty > 1 ? ` ×${r.output.qty}` : ''}
                    </span>
                    <span className="font-tech text-[10px] text-zinc-500">{r.id}</span>
                    {r.min_rank !== 'none' && <span className="font-tech text-[10px] text-amber-300">{RPG_RANK_LABELS[r.min_rank]}以上</span>}
                    {!r.is_active && <span className="font-tech text-[10px] text-zinc-400">非表示</span>}
                  </span>
                  <span className="block text-xs text-zinc-500 truncate">
                    {r.inputs.map((i) => `${name(i.item_id)}×${i.qty}`).join('・')}
                    {r.cost > 0 && <span className="text-amber-200 ml-2">{`${r.cost.toLocaleString('ja-JP')} ${currency}`}</span>}
                  </span>
                </span>
                <span className="flex gap-2 shrink-0">
                  <button onClick={() => setForm(toForm(r))} className="text-zinc-400 hover:text-white" title="編集">
                    <Pencil className="w-4 h-4" />
                  </button>
                  {r.is_active && (
                    <button onClick={() => hide(r)} className="text-zinc-400 hover:text-red-400" title="非表示にする">
                      <EyeOff className="w-4 h-4" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
