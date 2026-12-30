'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { Loader2, RotateCcw, Save, UserRound } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import CharacterEditor from '@/components/rpg/CharacterEditor';
import { RPG_NPC_CHARACTERS, type RpgCharacter, type RpgLook } from '@/lib/rpg/shared';
import { LOOKS } from '@/lib/rpg/game/maps';

/** RPGキャラクター設定: NPC の見た目（ドット絵・画像）と名前を変える */
export default function RpgCharactersPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [npcs, setNpcs] = useState<Record<string, RpgCharacter> | null>(null);
  const [selected, setSelected] = useState(RPG_NPC_CHARACTERS[0].key);
  const [draft, setDraft] = useState<RpgCharacter | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/characters`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNpcs(data.npcs ?? {});
      setError('');
    } catch (e: any) {
      setError(`読み込みに失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setDraft(npcs?.[selected] ?? null);
  }, [npcs, selected]);

  const meta = RPG_NPC_CHARACTERS.find((c) => c.key === selected)!;
  const baseLook = useMemo(() => LOOKS[selected] as RpgLook, [selected]);
  const dirty = JSON.stringify(npcs?.[selected] ?? null) !== JSON.stringify(draft);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/characters`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: selected, character: draft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNpcs((m) => {
        const next = { ...(m ?? {}) };
        if (data.character) next[selected] = data.character;
        else delete next[selected];
        return next;
      });
      toast.success(`${meta.label}を保存しました`);
    } catch (e: any) {
      toast.error(`保存できませんでした: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!confirm(`${meta.label}を元の見た目・名前に戻しますか？`)) return;
    const res = await fetch(`/api/guilds/${guildId}/rpg/characters?key=${selected}`, { method: 'DELETE' });
    if (res.ok) {
      setNpcs((m) => {
        const next = { ...(m ?? {}) };
        delete next[selected];
        return next;
      });
      toast.success('元に戻しました');
    } else toast.error('戻せませんでした');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader
        icon={UserRound}
        title="RPGキャラクター設定"
        subtitle="RPGゲームに出てくる人たちの見た目と名前を変える"
        eyebrow="RPG System // Characters"
        tone="cyan"
      />

      {error && <div className="bg-red-950/50 border border-red-900/60 text-red-200 rounded-lg p-4 text-sm">{error}</div>}

      {!npcs ? (
        <div className="flex justify-center py-16 text-zinc-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <div className="grid md:grid-cols-[220px_1fr] gap-4">
          <div className="space-y-1">
            {RPG_NPC_CHARACTERS.map((c) => (
              <button
                key={c.key}
                onClick={() => setSelected(c.key)}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm border flex items-center justify-between ${
                  selected === c.key ? 'bg-violet-950/60 border-violet-700 text-white' : 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:text-white'
                }`}
              >
                <span>{npcs[c.key]?.name ? `${c.label}（${npcs[c.key].name}）` : c.label}</span>
                {npcs[c.key] && <span className="w-2 h-2 rounded-full bg-violet-400" title="変更あり" />}
              </button>
            ))}
          </div>

          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="font-bold text-white">{meta.label}</div>
              {npcs[selected] && (
                <button onClick={reset} className="font-tech text-xs inline-flex items-center gap-1 text-zinc-400 hover:text-white">
                  <RotateCcw className="w-3.5 h-3.5" /> 元に戻す
                </button>
              )}
            </div>
            <CharacterEditor value={draft} onChange={setDraft} baseLook={baseLook} allowName={!!meta.name} defaultName={meta.name} npcKey={selected} />
            {!meta.name && (
              <p className="text-[11px] text-zinc-500">
                {selected === 'headmaster' ? '学院長の名前は「RPG設定」で変えられます。' : 'このキャラは会話に名前が出ないため、見た目だけ変えられます。'}
              </p>
            )}
            <button
              onClick={save}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-sm font-bold text-white"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 保存
            </button>
            <p className="text-[11px] text-zinc-500">保存した内容は、プレイヤーが次にゲームを開いたときから反映されます。</p>
          </div>
        </div>
      )}
    </div>
  );
}
