'use client';

import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronDown, Loader2, Save, UserRound } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { clearRpgInfoCache } from '@/lib/rpg/clientCache';
import type { RpgCharacter, RpgLook, RpgSave } from '@/lib/rpg/shared';
import { ATTRS } from '@/lib/rpg/game/data';
import CharacterEditor from '@/components/rpg/CharacterEditor';

/**
 * RPG の「マイキャラ」。自分のキャラの見た目（ドット絵の色・髪型、または自分の画像）を設定する。
 * プロフィールタブと RPG タブの両方に出す。
 */
export default function RpgAvatar({
  guildId,
  attr,
  defaultOpen = false,
  initialAllowed,
  initialAvatar,
  onChange,
}: {
  guildId: string;
  attr?: RpgSave['attr'];
  defaultOpen?: boolean;
  initialAllowed?: boolean;
  initialAvatar?: RpgCharacter | null;
  onChange?: (avatar: RpgCharacter | null) => void;
}) {
  const hasInitial = initialAllowed !== undefined && initialAvatar !== undefined;
  const [allowed, setAllowed] = useState<boolean | null>(hasInitial ? initialAllowed : null);
  const [saved, setSaved] = useState<RpgCharacter | null>(hasInitial ? initialAvatar : null);
  const [draft, setDraft] = useState<RpgCharacter | null>(hasInitial ? initialAvatar : null);
  const [open, setOpen] = useState(defaultOpen);
  const [saving, setSaving] = useState(false);
  const baseLook = useMemo(() => ATTRS[attr ?? 'fire'].look as RpgLook, [attr]);

  useEffect(() => {
    if (hasInitial) {
      setAllowed(initialAllowed);
      setSaved(initialAvatar);
      setDraft(initialAvatar);
      return;
    }
    let alive = true;
    memberFetch(`/api/member/guilds/${guildId}/rpg/avatar`)
      .then((r) => (r.ok ? r.json() : { allowed: false }))
      .then((d) => {
        if (!alive) return;
        setAllowed(!!d.allowed);
        setSaved(d.avatar ?? null);
        setDraft(d.avatar ?? null);
      })
      .catch(() => alive && setAllowed(false));
    return () => {
      alive = false;
    };
  }, [guildId, hasInitial, initialAllowed, initialAvatar]);

  if (!allowed) return null;
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    setSaving(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/avatar`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ character: draft }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || '保存できませんでした');
      const nextAvatar: RpgCharacter | null = d.avatar ?? null;
      clearRpgInfoCache(guildId);
      setSaved(nextAvatar);
      setDraft(nextAvatar);
      onChange?.(nextAvatar);
      toast.success('マイキャラを保存しました。ゲームを開くと反映されます');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-bold text-sm">
          <UserRound className="w-4 h-4 text-violet-300" /> RPG のマイキャラ
          {saved && <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-900/60 text-violet-200">設定中</span>}
        </span>
        <ChevronDown className={`w-4 h-4 text-zinc-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-zinc-400">RPGゲームで歩く自分のキャラと、会話の顔を自由に変えられます。</p>
          <CharacterEditor value={draft} onChange={setDraft} baseLook={baseLook} />
          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-sm font-bold"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 保存
            </button>
            {draft && (
              <button onClick={() => setDraft(null)} className="px-3 py-2 rounded-lg bg-zinc-800 text-xs text-zinc-300 hover:bg-zinc-700">
                属性ごとの見た目に戻す
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
