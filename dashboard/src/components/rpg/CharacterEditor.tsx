'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, Wand2 } from 'lucide-react';
import type { RpgCharacter, RpgLook } from '@/lib/rpg/shared';
import { RPG_HAIR_STYLES, RPG_IMAGE_MAX_CHARS } from '@/lib/rpg/shared';
import { buildCustomSprite, loadCustomChar, loadStaticNpc, mergeStaticNpc, spriteDrawSize } from '@/lib/rpg/game/custom';

const STYLE_LABEL: Record<string, string> = { short: 'ショート', long: 'ロング', spiky: 'ツンツン', bun: 'おだんご', bald: 'なし' };

/** 画像を読み込んで、大きすぎれば縮める。data URL を返す */
async function fileToDataUrl(file: File, maxW: number, maxH: number): Promise<string> {
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('画像を読み込めませんでした'));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('画像として読み込めませんでした'));
    i.src = src;
  });
  let scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  const render = (s: number) => {
    const w = Math.max(1, Math.round(img.naturalWidth * s));
    const h = Math.max(1, Math.round(img.naturalHeight * s));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d')!;
    // 小さいドット絵はそのまま。縮めるときだけなめらかに
    c.imageSmoothingEnabled = s < 1;
    c.drawImage(img, 0, 0, w, h);
    return cv;
  };

  let out = '';
  for (let attempt = 0; attempt < 7; attempt++) {
    const cv = render(scale);
    out = cv.toDataURL('image/png');
    if (out.length <= RPG_IMAGE_MAX_CHARS && out.startsWith('data:image/')) return out;
    for (const q of [0.9, 0.75, 0.6, 0.45]) {
      const webp = cv.toDataURL('image/webp', q);
      if (webp.length <= RPG_IMAGE_MAX_CHARS && webp.startsWith('data:image/')) return webp;
      out = webp;
    }
    if (Math.max(cv.width, cv.height) <= 64) break;
    scale *= 0.8;
  }
  throw new Error('画像が大きすぎます。もう少し小さい画像にしてください');
}

/** プレビュー: 4方向に歩くキャラと、会話の顔 */
function Preview({ value, baseLook, npcKey }: { value: RpgCharacter | null; baseLook: RpgLook; npcKey?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let alive = true;
    (async () => {
      const custom = (await loadCustomChar(value ?? {})) ?? {};
      const staticNpc = npcKey && !custom.sprite && !custom.look ? await loadStaticNpc(npcKey) : null;
      const merged = mergeStaticNpc(custom, staticNpc) ?? custom;
      if (!alive || !ref.current) return;
      const spr = buildCustomSprite(merged, baseLook as any);
      const c = ref.current.getContext('2d')!;
      const loop = (t: number) => {
        c.clearRect(0, 0, 400, 140);
        c.fillStyle = '#1d1450';
        c.fillRect(0, 0, 400, 140);
        c.fillStyle = '#4f9a45';
        c.fillRect(0, 96, 272, 44);
        const frame = [1, 0, 2, 0][Math.floor(t / 180) % 4];
        [0, 1, 2, 3].forEach((dir, i) => {
          const img = spr[dir][frame];
          const s = spriteDrawSize(img, spr.custom);
          const k = 1.25;
          c.imageSmoothingEnabled = s.smooth;
          c.fillStyle = 'rgba(0,0,0,0.3)';
          c.beginPath();
          c.ellipse(36 + i * 66, 118, 14, 4, 0, 0, Math.PI * 2);
          c.fill();
          c.drawImage(img, Math.round(36 + i * 66 - (s.w * k) / 2), Math.round(120 - s.h * k), s.w * k, s.h * k);
        });
        c.imageSmoothingEnabled = false;
        c.fillStyle = '#c9a227';
        c.fillRect(282, 12, 112, 112);
        c.fillStyle = '#2a1e5a';
        c.fillRect(284, 14, 108, 108);
        if (spr.portrait) {
          c.imageSmoothingEnabled = spr.portrait.width > 96;
          c.drawImage(spr.portrait, 290, 20, 96, 96);
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [value, baseLook, npcKey]);
  return (
    <canvas ref={ref} width={400} height={140} className="w-full max-w-[400px] rounded-lg border border-zinc-700" style={{ imageRendering: 'pixelated' }} />
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-zinc-300">
      <input
        type="color"
        value={
          value.length === 4
            ? '#' +
              value
                .slice(1)
                .split('')
                .map((x) => x + x)
                .join('')
            : value
        }
        onChange={(e) => onChange(e.target.value)}
        className="w-8 h-8 rounded border border-zinc-700 bg-transparent cursor-pointer"
      />
      {label}
    </label>
  );
}

/**
 * キャラの見た目を編集する（プレイヤーのマイキャラ・ダッシュボードの NPC 共通）。
 * - ドット絵を作る: 髪型・色などを選ぶと自動でドット絵になる
 * - 画像を使う: 歩くキャラの画像（キャラチップ / 1枚絵）と顔画像をアップロード
 */
export default function CharacterEditor({
  value,
  onChange,
  baseLook,
  allowName,
  defaultName,
  npcKey,
}: {
  value: RpgCharacter | null;
  onChange: (v: RpgCharacter | null) => void;
  baseLook: RpgLook;
  allowName?: boolean;
  defaultName?: string;
  npcKey?: string;
}) {
  const v = value ?? {};
  const look: RpgLook = { ...baseLook, ...(v.look ?? {}) };
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<RpgCharacter>) => {
    const next: RpgCharacter = { ...v, ...patch };
    for (const k of Object.keys(next) as (keyof RpgCharacter)[]) if (next[k] === null || next[k] === undefined || next[k] === '') delete next[k];
    onChange(Object.keys(next).length ? next : null);
  };
  const setLook = (patch: Partial<RpgLook>) => {
    const l: RpgLook = { ...look, ...patch };
    for (const k of Object.keys(l) as (keyof RpgLook)[]) if (l[k] === undefined || l[k] === false) delete l[k];
    set({ look: l });
  };

  const upload = async (file: File | undefined, kind: 'sprite' | 'portrait') => {
    if (!file) return;
    setErr('');
    setBusy(true);
    try {
      const url = kind === 'sprite' ? await fileToDataUrl(file, 576, 768) : await fileToDataUrl(file, 256, 256);
      set(kind === 'sprite' ? { sprite: url, sprite_layout: v.sprite_layout ?? 'sheet' } : { portrait: url });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Preview value={value} baseLook={baseLook} npcKey={npcKey} />

      {allowName && (
        <label className="block">
          <span className="text-xs text-zinc-400">名前（会話に出る名前）</span>
          <input
            value={v.name ?? ''}
            maxLength={20}
            placeholder={defaultName ?? '（そのまま）'}
            onChange={(e) => set({ name: e.target.value })}
            className="mt-1 w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
          />
        </label>
      )}

      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Wand2 className="w-4 h-4 text-violet-300" /> ドット絵を作る
          </div>
          {v.look && (
            <button onClick={() => set({ look: null })} className="text-[11px] text-zinc-500 hover:text-white">
              元の見た目に戻す
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {RPG_HAIR_STYLES.map((st) => (
            <button
              key={st}
              onClick={() => setLook({ style: st })}
              className={`px-2.5 py-1 rounded-lg text-xs border ${look.style === st ? 'bg-violet-600 border-violet-400 text-white' : 'bg-zinc-900 border-zinc-700 text-zinc-300'}`}
            >
              髪: {STYLE_LABEL[st]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <ColorField label="髪の色" value={look.hair} onChange={(c) => setLook({ hair: c })} />
          <ColorField label="服の色" value={look.robe} onChange={(c) => setLook({ robe: c })} />
          <ColorField label="ふち・リボン" value={look.trim ?? '#e8c050'} onChange={(c) => setLook({ trim: c })} />
          <ColorField label="瞳の色" value={look.eye ?? look.trim ?? '#5a7ad8'} onChange={(c) => setLook({ eye: c })} />
          <ColorField label="肌の色" value={look.skin ?? '#fbe0cc'} onChange={(c) => setLook({ skin: c })} />
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-zinc-300">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={!!look.hat} onChange={(e) => setLook({ hat: e.target.checked ? look.robe : undefined })} /> 帽子
          </label>
          {look.hat && <ColorField label="帽子の色" value={look.hat} onChange={(c) => setLook({ hat: c })} />}
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={!!look.beard} onChange={(e) => setLook({ beard: e.target.checked ? '#dddddd' : undefined })} /> ひげ
          </label>
          {look.beard && <ColorField label="ひげの色" value={look.beard} onChange={(c) => setLook({ beard: c })} />}
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={!!look.glasses} onChange={(e) => setLook({ glasses: e.target.checked })} /> メガネ
          </label>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <ImagePlus className="w-4 h-4 text-amber-300" /> 自分で描いた画像を使う
        </div>
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          画像を入れると、上のドット絵の代わりに使われます。PNG（背景透過）がおすすめです。
          <br />
          キャラチップ＝横3コマ×縦4方向（上から 下・左・右・上 向き）の1キャラ分。1枚絵＝どの向きでも同じ絵。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-xs cursor-pointer hover:bg-zinc-700">
            歩くキャラの画像を選ぶ
            <input
              type="file"
              accept="image/png,image/gif,image/webp,image/jpeg"
              className="hidden"
              disabled={busy}
              onChange={(e) => upload(e.target.files?.[0], 'sprite')}
            />
          </label>
          {v.sprite && (
            <>
              <select
                value={v.sprite_layout ?? 'sheet'}
                onChange={(e) => set({ sprite_layout: e.target.value as 'sheet' | 'single' })}
                className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-2 text-xs"
              >
                <option value="sheet">キャラチップ（3×4）</option>
                <option value="single">1枚絵</option>
              </select>
              <button
                onClick={() => set({ sprite: null, sprite_layout: undefined })}
                className="text-zinc-500 hover:text-red-400"
                title="歩くキャラの画像を外す"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-xs cursor-pointer hover:bg-zinc-700">
            会話の顔画像を選ぶ
            <input
              type="file"
              accept="image/png,image/gif,image/webp,image/jpeg"
              className="hidden"
              disabled={busy}
              onChange={(e) => upload(e.target.files?.[0], 'portrait')}
            />
          </label>
          {v.portrait && (
            <button onClick={() => set({ portrait: null })} className="text-zinc-500 hover:text-red-400" title="顔画像を外す">
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <span className="text-[11px] text-zinc-500">正方形がおすすめ（32×32 などのドット絵もOK）</span>
        </div>
        {err && <div className="text-xs text-red-400">{err}</div>}
      </div>
    </div>
  );
}
