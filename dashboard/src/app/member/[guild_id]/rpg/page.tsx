'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Volume2, VolumeX } from 'lucide-react';
import { keepMemberSessionAlive, loadMemberState, memberFetch } from '@/lib/memberClient';
import { clearRpgInfoCache, consumeRpgInfo } from '@/lib/rpg/clientCache';
import type { RpgCharacter, RpgMilestone, RpgSave, RpgSettings } from '@/lib/rpg/shared';
import { loadCustomChar, loadCustomChars } from '@/lib/rpg/game/custom';
import { RPG_MILESTONES, hasReachedMilestone } from '@/lib/rpg/shared';
import { Game, H, Key, W } from '@/lib/rpg/game/engine';
import type { RpgProfileView } from '@/lib/rpg/server';
import type { RpgPendingReward } from '@/lib/rpg/events';

interface RpgInfo {
  enabled: true;
  settings: RpgSettings;
  currency_name: string;
  display_name: string;
  save: RpgSave | null;
  claimed: string[];
  npcs?: Record<string, RpgCharacter>;
  avatar?: RpgCharacter | null;
  profile?: RpgProfileView | null;
  pending_rewards?: RpgPendingReward[];
}

const KEYMAP: Record<string, Key> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  W: 'up',
  S: 'down',
  A: 'left',
  D: 'right',
  z: 'a',
  Z: 'a',
  Enter: 'a',
  ' ': 'a',
  x: 'b',
  X: 'b',
  Escape: 'b',
  Backspace: 'b',
};

const LOCAL_KEY = (guildId: string) => `elysia_rpg_backup_${guildId}`;

/** ELYSIA RPG（ドット絵RPG）。メンバー画面の「RPG」から開く全画面のゲーム */
export default function RpgPage() {
  const router = useRouter();
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const claimedRef = useRef<Set<string>>(new Set());
  const [info, setInfo] = useState<RpgInfo | null>(null);
  const [error, setError] = useState('');
  const [disabled, setDisabled] = useState(false);
  const [muted, setMuted] = useState(false);
  const [nameAsk, setNameAsk] = useState<{ value: string; resolve: (v: string) => void } | null>(null);
  const [touch, setTouch] = useState(false);

  // ドット絵向けのフォント（読めなくても動く）
  useEffect(() => {
    const id = 'elysia-font';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=DotGothic16&display=swap';
    document.head.appendChild(link);
  }, []);

  useEffect(() => {
    setTouch(typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0));
  }, []);

  useEffect(() => {
    if (!loadMemberState()) {
      router.replace(`/login${window.location.search}`);
      return;
    }
    keepMemberSessionAlive();
    const cached = consumeRpgInfo<RpgInfo>(guildId);
    if (cached?.enabled) {
      claimedRef.current = new Set(cached.claimed ?? []);
      setInfo(cached);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setError(data.error || 'RPGの情報を取得できませんでした');
        else if (!data.enabled) setDisabled(true);
        else {
          claimedRef.current = new Set(data.claimed ?? []);
          setInfo(data);
        }
      } catch {
        if (!cancelled) setError('サーバーに接続できませんでした');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guildId, router]);

  const claim = useCallback(
    async (key: RpgMilestone): Promise<string | null> => {
      if (claimedRef.current.has(key)) return null;
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/reward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ milestone: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      claimedRef.current.add(key);
      if (data.already || !data.amount) return null;
      const label = RPG_MILESTONES.find((m) => m.key === key)?.label ?? key;
      return `🎁「${label}」の報酬として\n${Number(data.amount).toLocaleString('ja-JP')} ${data.currency_name ?? ''} を受け取った！\n（サーバーの残高に追加されました）`;
    },
    [guildId]
  );

  // ゲームを起動
  useEffect(() => {
    if (!info || !canvasRef.current) return;
    const save = async (s: RpgSave) => {
      try {
        localStorage.setItem(LOCAL_KEY(guildId), JSON.stringify(s));
      } catch {}
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ save: s }),
        });
        if (res.ok) clearRpgInfoCache(guildId);
        return res.ok;
      } catch {
        return false;
      }
    };
    /** RPG の API を呼ぶ。失敗したら表示する文を返す */
    const api = async (path: string, method: string, body?: unknown): Promise<any> => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg${path}`, {
          method,
          ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
        });
        const data = await res.json().catch(() => ({}));
        return res.ok ? data : data.error || 'うまくいきませんでした';
      } catch {
        return '通信に失敗しました。もう一度試してください。';
      }
    };
    const canvas = canvasRef.current;
    let cancelled = false;
    let game: Game | null = null;
    let cleanupAutosave: (() => void) | null = null;
    (async () => {
      // 自分のキャラ・NPC の画像を先に読み込む
      const [avatar, npcs] = await Promise.all([loadCustomChar(info.avatar), loadCustomChars(info.npcs)]);
      if (cancelled) return;
      game = new Game({
        canvas,
        avatar,
        npcs,
        settings: info.settings,
        currencyName: info.currency_name,
        displayName: info.display_name,
        save: info.save,
        profile: info.profile ?? null,
        onAllocate: async (alloc) => {
          try {
            const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/stats`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ alloc, max_cost: 0 }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) return data.error || '振り分けを保存できませんでした';
            return data.profile;
          } catch {
            return '通信に失敗しました。もう一度試してください。';
          }
        },
        pendingRewards: info.pending_rewards ?? [],
        onClaimRewards: async () => {
          const r = await api('/rewards', 'POST');
          if (typeof r === 'string') return r;
          const lines = (r.claimed as RpgPendingReward[]).map((c) => `「${c.name}」`);
          if (!lines.length) return { text: '受け取れる報酬はありませんでした（受け取り済みかもしれません）。' };
          return {
            text: `${lines.join('')}の報酬を受け取った！${r.balance !== null ? `\n（残高 ${Number(r.balance).toLocaleString('ja-JP')} ${r.currency_name}）` : ''}`,
            profile: r.profile,
          };
        },
        server: {
          inventory: async () => {
            const r = await api('/inventory', 'GET');
            return typeof r === 'string' ? r : r.items;
          },
          equip: async (slot, invId) => {
            const r = await api('/inventory', 'PUT', { slot, inv_id: invId });
            return typeof r === 'string' ? r : r.profile;
          },
          shop: async () => {
            const r = await api('/shop', 'GET');
            return typeof r === 'string' ? r : { listings: r.listings, balance: r.balance, rank: r.rank, faction: r.faction };
          },
          buy: async (listingId) => {
            const r = await api('/shop', 'POST', { listing_id: listingId });
            return typeof r === 'string' ? r : { balance: r.balance, item: r.item, paid: r.paid };
          },
          useConsumable: async (invId, opts) => {
            const r = await api('/use', 'POST', { inv_id: invId, in_battle: opts?.inBattle === true, is_boss: opts?.isBoss === true });
            return typeof r === 'string' ? r : { item: r.item, effect: r.effect, remaining: r.remaining };
          },
          drop: async (enemies) => {
            const r = await api('/drop', 'POST', { enemies });
            return typeof r === 'string' ? r : { items: r.items };
          },
          gather: async (pointId) => {
            const r = await api('/gather', 'POST', { point_id: pointId });
            if (typeof r === 'string') return r;
            return r?.item_id ? { item_id: r.item_id, qty: r.qty, name: r.name } : String(r?.error ?? '採集できませんでした');
          },
          recipes: async () => {
            const r = await api('/craft', 'GET');
            return typeof r === 'string' ? r : { recipes: r.recipes, items: r.items, have: r.have, rank: r.rank, balance: r.balance };
          },
          craft: async (recipeId) => {
            const r = await api('/craft', 'POST', { recipe_id: recipeId });
            return typeof r === 'string' ? r : { item: r.item, qty: r.qty, balance: r.balance };
          },
          learn: async (invId) => {
            const r = await api('/learn', 'POST', { inv_id: invId });
            return typeof r === 'string' ? r : { spell: r.spell, profile: r.profile };
          },
          pvp: async () => {
            const r = await api('/pvp', 'GET');
            return typeof r === 'string' ? r : r;
          },
          pvpOptOut: async (value) => {
            const r = await api('/pvp', 'POST', { opt_out: value });
            return typeof r === 'string' ? r : true;
          },
          pvpStart: async (opponentId, mode) => {
            const r = await api('/pvp/start', 'POST', { opponent_id: opponentId, mode });
            return typeof r === 'string' ? r : r.view;
          },
          pvpRespond: async (matchId, action) => {
            const r = await api('/pvp/respond', 'POST', { match_id: matchId, action });
            return typeof r === 'string' ? r : r.view;
          },
          pvpMatch: async (matchId) => {
            const r = await api(`/pvp/match?match_id=${encodeURIComponent(matchId)}`, 'GET');
            return typeof r === 'string' ? r : r.view;
          },
          pvpAct: async (matchId, move) => {
            const r = await api('/pvp/act', 'POST', { match_id: matchId, move });
            return typeof r === 'string' ? r : { events: r.events, view: r.view };
          },
          labyrinth: async () => {
            const r = await api('/labyrinth', 'GET');
            return typeof r === 'string' ? r : r;
          },
          labyrinthAct: async (body) => {
            const r = await api('/labyrinth', 'POST', body);
            return typeof r === 'string' ? r : { view: r.view, message: r.message, finished: r.finished };
          },
          expedition: async () => {
            const r = await api('/expedition', 'GET');
            return typeof r === 'string' ? r : r;
          },
          expeditionAct: async (body) => {
            const r = await api('/expedition', 'POST', body);
            return typeof r === 'string' ? r : { view: r.view, message: r.message };
          },
          raid: async () => {
            const r = await api('/raid', 'GET');
            return typeof r === 'string' ? r : r;
          },
          raidAct: async (body) => {
            const r = await api('/raid', 'POST', body);
            return typeof r === 'string' ? r : { view: r.view, message: r.message };
          },
          colosseum: async () => {
            const r = await api('/colosseum', 'GET');
            return typeof r === 'string' ? r : r;
          },
          colosseumAct: async (body) => {
            const r = await api('/colosseum', 'POST', body);
            return typeof r === 'string'
              ? r
              : { view: r.view, match: r.match, promoted: r.promoted, finished: r.finished, message: r.message };
          },
          legendary: async () => {
            const r = await api('/legendary', 'GET');
            return typeof r === 'string' ? r : r;
          },
          legendaryAct: async (body) => {
            const r = await api('/legendary', 'POST', body);
            return typeof r === 'string' ? r : { view: r.view, message: r.message, forged: r.forged };
          },
          gearLevelUp: async (invId, materials) => {
            const r = await api('/enchant', 'POST', { action: 'levelup', inv_id: invId, materials });
            return typeof r === 'string' ? r : r;
          },
          gearAscend: async (invId) => {
            const r = await api('/enchant', 'POST', { action: 'ascend', inv_id: invId });
            return typeof r === 'string' ? r : r;
          },
        },
        onSave: save,
        onAutoSaveLocal: (s) => {
          try {
            localStorage.setItem(LOCAL_KEY(guildId), JSON.stringify(s));
          } catch {}
        },
        onMilestone: async (key, s) => {
          if (!(await save(s))) return '（通信に失敗したため、報酬は次にセーブしたときに受け取ります）';
          return claim(key);
        },
        onRestart: async () => {
          try {
            const res = await memberFetch(`/api/member/guilds/${guildId}/rpg`, { method: 'DELETE' });
            if (res.ok) {
              localStorage.removeItem(LOCAL_KEY(guildId));
              clearRpgInfoCache(guildId);
            }
            return res.ok;
          } catch {
            return false;
          }
        },
        requestName: (def) =>
          new Promise<string>((resolve) => {
            setNameAsk({ value: def, resolve });
          }),
      });
      const g = game;
      gameRef.current = g;
      // 動作確認用（localStorage に elysia_debug=1 があるときだけ。ゲームはもともとブラウザ側で動くので、公開しても困るものは無い）
      try {
        if (localStorage.getItem('elysia_debug') === '1') (window as any).__TMP_GAME__ = g;
      } catch {}
      g.start();
      const onVis = () => {
        if (document.visibilityState === 'hidden') g.autoSaveLocal();
      };
      const onHide = () => g.autoSaveLocal();
      document.addEventListener('visibilitychange', onVis);
      window.addEventListener('pagehide', onHide);
      cleanupAutosave = () => {
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('pagehide', onHide);
      };
      // 前回受け取れなかった報酬があれば受け取る
      if (info.save) {
        const s = info.save;
        (async () => {
          for (const m of RPG_MILESTONES) {
            if (hasReachedMilestone(s, m.key) && !claimedRef.current.has(m.key)) {
              const msg = await claim(m.key).catch(() => null);
              if (msg) g.toast(`${m.label}の報酬を受け取りました`);
            }
          }
        })();
      }
    })();
    return () => {
      cancelled = true;
      cleanupAutosave?.();
      game?.destroy();
      gameRef.current = null;
    };
  }, [info, guildId, claim]);

  // キーボード
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (nameAsk) return;
      const k = KEYMAP[e.key];
      if (!k) return;
      e.preventDefault();
      gameRef.current?.press(k);
    };
    const up = (e: KeyboardEvent) => {
      const k = KEYMAP[e.key];
      if (k) gameRef.current?.release(k);
    };
    const blur = () => gameRef.current?.releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [nameAsk]);

  const pad = (k: Key) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      gameRef.current?.press(k);
    },
    onPointerUp: () => gameRef.current?.release(k),
    onPointerCancel: () => gameRef.current?.release(k),
    onPointerLeave: () => gameRef.current?.release(k),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const submitName = (value: string) => {
    if (!nameAsk) return;
    nameAsk.resolve(value.trim().slice(0, 12) || nameAsk.value);
    setNameAsk(null);
  };

  if (error || disabled) {
    return (
      <main className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-zinc-300">{error || 'このサーバーでは、RPGは今は遊べません。'}</p>
        <button onClick={() => router.push(`/member/${guildId}`)} className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm">
          もどる
        </button>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 bg-[#07051a] text-white flex flex-col items-center select-none touch-none overflow-hidden pt-[max(2.75rem,env(safe-area-inset-top,0px))] md:pt-0 [@media(orientation:landscape)_and_(max-height:540px)]:pt-1 pb-[env(safe-area-inset-bottom,0px)]">
      <div className="w-full max-w-[960px] flex items-center justify-between px-3 py-1 text-sm text-zinc-400">
        <button onClick={() => router.push(`/member/${guildId}`)} className="flex items-center gap-1.5 min-h-[44px] px-2 -ml-1 rounded-lg hover:text-white active:bg-zinc-800/70 transition-colors">
          <ArrowLeft className="w-4 h-4" /> もどる
        </button>
        <span className="font-bold tracking-widest text-amber-200/80">{info?.settings.title ?? 'ELYSIA'}</span>
        <button
          onClick={() => {
            const g = gameRef.current;
            if (!g) return;
            g.muted = !g.muted;
            setMuted(g.muted);
          }}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] -mr-1 rounded-lg hover:text-white active:bg-zinc-800/70 transition-colors"
          aria-label="音のオン・オフ"
        >
          {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      <div
        className="flex-1 min-h-0 w-full flex items-center justify-center sm:px-2"
        style={{ containerType: 'size' }}
      >
        {!info ? (
          <Loader2 className="w-8 h-8 animate-spin text-amber-300" />
        ) : (
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            className="border-y sm:border-2 border-amber-700/40 sm:rounded"
            style={{
              imageRendering: 'pixelated',
              aspectRatio: `${W} / ${H}`,
              width: 'min(100cqw, calc(100cqh * 4 / 3), 960px)',
              height: 'auto',
            }}
          />
        )}
      </div>

      {/* タッチ操作のボタン（スマホ・Discordアプリ用。横持ち時は画面下左右に半透明で重ねて表示領域を広げる） */}
      <div
        className={`w-full max-w-[640px] flex items-center justify-between px-4 sm:px-6 pb-4 pt-2 [@media(orientation:landscape)_and_(max-height:540px)]:fixed [@media(orientation:landscape)_and_(max-height:540px)]:inset-x-0 [@media(orientation:landscape)_and_(max-height:540px)]:bottom-0 [@media(orientation:landscape)_and_(max-height:540px)]:max-w-none [@media(orientation:landscape)_and_(max-height:540px)]:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] [@media(orientation:landscape)_and_(max-height:540px)]:px-[max(1rem,env(safe-area-inset-left,0px))] [@media(orientation:landscape)_and_(max-height:540px)]:pointer-events-none [@media(orientation:landscape)_and_(max-height:540px)]:opacity-65 ${touch ? '' : 'opacity-80'}`}
      >
        <div className="grid grid-cols-3 grid-rows-3 w-40 h-40 [@media(orientation:landscape)_and_(max-height:540px)]:w-32 [@media(orientation:landscape)_and_(max-height:540px)]:h-32 gap-1 pointer-events-auto">
          <div />
          <PadButton label="▲" {...pad('up')} />
          <div />
          <PadButton label="◀" {...pad('left')} />
          <div className="rounded-lg bg-zinc-900/60" />
          <PadButton label="▶" {...pad('right')} />
          <div />
          <PadButton label="▼" {...pad('down')} />
          <div />
        </div>
        <div className="hidden sm:block [@media(orientation:landscape)_and_(max-height:540px)]:hidden text-[11px] text-zinc-500 text-center leading-relaxed">
          移動: 十字キー / WASD
          <br />
          決定・話す: Z / Enter
          <br />
          メニュー・もどる: X / Esc
        </div>
        <div className="flex items-end gap-4 [@media(orientation:landscape)_and_(max-height:540px)]:gap-3 pointer-events-auto">
          <button
            {...pad('b')}
            className="w-16 h-16 [@media(orientation:landscape)_and_(max-height:540px)]:w-14 [@media(orientation:landscape)_and_(max-height:540px)]:h-14 rounded-full bg-sky-900/70 border-2 border-sky-500/60 text-xl font-black active:scale-95 active:bg-sky-700"
          >
            B
          </button>
          <button
            {...pad('a')}
            className="w-20 h-20 mb-6 [@media(orientation:landscape)_and_(max-height:540px)]:w-16 [@media(orientation:landscape)_and_(max-height:540px)]:h-16 [@media(orientation:landscape)_and_(max-height:540px)]:mb-4 rounded-full bg-rose-900/70 border-2 border-rose-500/60 text-2xl font-black active:scale-95 active:bg-rose-700"
          >
            A
          </button>
        </div>
      </div>

      {nameAsk && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-6 z-50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitName(new FormData(e.currentTarget).get('name') as string);
            }}
            className="w-full max-w-sm bg-[#0e0a26] border-2 border-amber-600/70 rounded-xl p-5 space-y-4"
          >
            <p className="text-amber-200 font-bold">あなたの名前を教えてください</p>
            <input
              name="name"
              defaultValue={nameAsk.value}
              maxLength={12}
              autoFocus
              className="w-full bg-black/50 border border-zinc-600 rounded-lg px-3 py-2 text-white outline-none focus:border-amber-400"
            />
            <p className="text-xs text-zinc-400">12文字まで。ゲームの中で呼ばれる名前です。</p>
            <button type="submit" className="w-full py-2 rounded-lg bg-amber-500 text-zinc-900 font-black">
              決定
            </button>
          </form>
        </div>
      )}
    </main>
  );
}

function PadButton({ label, ...rest }: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className="rounded-lg bg-zinc-800/90 border border-zinc-600 text-zinc-200 text-lg active:bg-amber-600 active:text-black">
      {label}
    </button>
  );
}
