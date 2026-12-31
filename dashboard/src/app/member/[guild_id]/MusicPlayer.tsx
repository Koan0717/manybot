'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Infinity as InfinityIcon,
  ListMusic,
  Loader2,
  LogIn,
  LogOut,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Star,
  Trash2,
  Volume1,
  Volume2,
  X,
} from 'lucide-react';
import { getActivityContext, memberFetch } from '@/lib/memberClient';
import {
  artworkProxyUrl,
  type MusicAction,
  type MusicPlaylist,
  type MusicState,
  type MusicTrack,
} from '@/lib/music';

export interface MusicInitialInfo {
  allowed: true;
  state: MusicState;
  playlists: MusicPlaylist[];
  bot_online: boolean;
  server_time: string;
}

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function MusicPlayer({ guildId, initial }: { guildId: string; initial: MusicInitialInfo }) {
  const [state, setState] = useState<MusicState>(initial.state);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>(initial.playlists);
  const [botOnline, setBotOnline] = useState<boolean>(initial.bot_online);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(() => {
    const t = Date.parse(initial.server_time);
    return Number.isNaN(t) ? 0 : t - Date.now();
  });

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [moveConfirm, setMoveConfirm] = useState<{ currentChannelName: string; pendingLoad?: { url: string; mode: string; playlist_name?: string } } | null>(null);

  const [showUrlPanel, setShowUrlPanel] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [playlistTab, setPlaylistTab] = useState<'personal' | 'guild'>('personal');

  const [urlInput, setUrlInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [saveScope, setSaveScope] = useState<'personal' | 'guild'>('personal');

  const [displayPos, setDisplayPos] = useState<number>(initial.state.position_sec);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekPreview, setSeekPreview] = useState(0);

  const [isVolumeDragging, setIsVolumeDragging] = useState(false);
  const [volumePreview, setVolumePreview] = useState<number>(initial.state.volume);
  const volumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((kind: 'error' | 'info' | 'success', text: string) => {
    setFeedback({ kind, text });
  }, []);

  const applyServerSnapshot = useCallback(
    (nextState: MusicState | undefined, serverTime?: string, nextPlaylists?: MusicPlaylist[], nextOnline?: boolean) => {
      if (serverTime) {
        const t = Date.parse(serverTime);
        if (!Number.isNaN(t)) setServerOffsetMs(t - Date.now());
      }
      if (nextState) {
        setState(nextState);
        if (!isVolumeDragging) setVolumePreview(nextState.volume);
      }
      if (nextPlaylists) setPlaylists(nextPlaylists);
      if (typeof nextOnline === 'boolean') setBotOnline(nextOnline);
    },
    [isVolumeDragging]
  );

  const fetchStatus = useCallback(async () => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/music`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.allowed) return;
      applyServerSnapshot(data.state, data.server_time, data.playlists, data.bot_online);
    } catch {}
  }, [applyServerSnapshot, guildId]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (isSeeking || isVolumeDragging) return;
      fetchStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [fetchStatus, isSeeking, isVolumeDragging]);

  // 再生中は server_time 差込みで 250ms ごとに滑らかにシーク位置を進める
  useEffect(() => {
    const computePos = () => {
      const base = state.position_sec || 0;
      const duration = state.current_track?.duration || 0;
      if (state.status !== 'playing' || !state.position_updated_at) return base;
      const updatedMs = Date.parse(state.position_updated_at);
      if (Number.isNaN(updatedMs)) return base;
      const nowServerMs = Date.now() + serverOffsetMs;
      const elapsed = Math.max(0, (nowServerMs - updatedMs) / 1000);
      const next = base + elapsed;
      return duration > 0 ? Math.min(duration, next) : next;
    };
    setDisplayPos(computePos());
    if (state.status !== 'playing') return;
    const id = setInterval(() => {
      setDisplayPos(computePos());
    }, 250);
    return () => clearInterval(id);
  }, [state.status, state.position_sec, state.position_updated_at, state.current_track?.duration, serverOffsetMs]);

  useEffect(() => {
    return () => {
      if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current);
    };
  }, []);

  const sendCommand = useCallback(
    async (action: MusicAction, payload: Record<string, unknown> = {}) => {
      setBusyAction(action);
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/music/command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, payload }),
        });
        const data = await res.json().catch(() => ({}));
        if (data?.state) applyServerSnapshot(data.state, data.server_time);
        if (!res.ok) {
          showNotice('error', data?.error || '操作に失敗しました');
          return null;
        }
        if (data?.ok === false) {
          showNotice('error', data?.error || '操作に失敗しました');
          return data;
        }
        if (data?.result?.needs_move_confirm) {
          const pendingLoad =
            action === 'load'
              ? {
                  url: String(payload.url ?? ''),
                  mode: String(payload.mode ?? 'replace'),
                  playlist_name: typeof payload.playlist_name === 'string' ? payload.playlist_name : undefined,
                }
              : undefined;
          setMoveConfirm({
            currentChannelName: String(data.result.current_channel_name ?? '別のVC'),
            pendingLoad,
          });
          return data;
        }
        setMoveConfirm(null);
        if (data?.pending) {
          showNotice('info', 'Botが処理しています...');
        } else if (action === 'load' && typeof data?.result?.added_count === 'number') {
          showNotice('success', `${data.result.added_count}曲を読み込みました`);
          setShowUrlPanel(false);
          setShowPlaylists(false);
        } else {
          setFeedback(null);
        }
        return data;
      } catch {
        showNotice('error', 'サーバーに接続できませんでした');
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [applyServerSnapshot, guildId, showNotice]
  );

  const handleJoin = async (forceMove = false) => {
    const ctx = getActivityContext();
    const payload: Record<string, unknown> = {};
    if (ctx?.channelId) payload.channel_id = ctx.channelId;
    if (forceMove) payload.force_move = true;
    await sendCommand('join', payload);
  };

  const handleConfirmMove = async () => {
    if (!moveConfirm) return;
    const ctx = getActivityContext();
    if (moveConfirm.pendingLoad) {
      const payload: Record<string, unknown> = {
        ...moveConfirm.pendingLoad,
        auto_join: true,
        force_move: true,
      };
      if (ctx?.channelId) payload.channel_id = ctx.channelId;
      await sendCommand('load', payload);
    } else {
      await handleJoin(true);
    }
  };

  const handleLoadUrl = async (url: string, mode: 'replace' | 'append' | 'play_next', playlistName?: string) => {
    const trimmed = url.trim();
    if (!trimmed) {
      showNotice('error', 'URLを入力してください');
      return;
    }
    const ctx = getActivityContext();
    const payload: Record<string, unknown> = {
      url: trimmed,
      mode,
      auto_join: true,
    };
    if (ctx?.channelId) payload.channel_id = ctx.channelId;
    if (playlistName?.trim()) payload.playlist_name = playlistName.trim();
    await sendCommand('load', payload);
  };

  const handleSavePlaylist = async (target: { name: string; url: string; scope: 'personal' | 'guild'; artwork_url?: string | null; track_count?: number | null }) => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/music/playlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(target),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.playlist) {
        showNotice('error', data?.error || 'プレイリストを保存できませんでした');
        return;
      }
      setPlaylists((prev) => [data.playlist, ...prev]);
      showNotice('success', `「${data.playlist.name}」を${target.scope === 'guild' ? 'サーバー共有' : 'マイリスト'}に保存しました`);
    } catch {
      showNotice('error', '保存中にエラーが発生しました');
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/music/playlists?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice('error', data?.error || '削除できませんでした');
        return;
      }
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
    } catch {
      showNotice('error', '削除中にエラーが発生しました');
    }
  };

  const handleSaveCurrent = async () => {
    const url = state.playlist_url || state.current_track?.source_url;
    const name = state.playlist_name || state.current_track?.title;
    if (!url || !name) {
      showNotice('info', '保存できる曲やプレイリストがありません');
      return;
    }
    await handleSavePlaylist({
      name: name.slice(0, 80),
      url,
      scope: saveScope,
      artwork_url: state.current_track?.artwork_url ?? null,
      track_count: (state.queue?.length ?? 0) + (state.current_track ? 1 : 0),
    });
  };

  const commitSeek = (sec: number) => {
    setIsSeeking(false);
    setDisplayPos(sec);
    sendCommand('seek', { position_sec: sec });
  };

  const handleVolumeChange = (val: number) => {
    setIsVolumeDragging(true);
    setVolumePreview(val);
    if (volumeTimerRef.current) clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = setTimeout(() => {
      sendCommand('volume', { volume: val });
    }, 250);
  };

  const commitVolume = (val: number) => {
    if (volumeTimerRef.current) {
      clearTimeout(volumeTimerRef.current);
      volumeTimerRef.current = null;
    }
    setIsVolumeDragging(false);
    setVolumePreview(val);
    sendCommand('volume', { volume: val });
  };

  const currentTrack = state.current_track;
  const currentArtwork = artworkProxyUrl(currentTrack?.artwork_url);
  const duration = currentTrack?.duration || 0;
  const activePos = isSeeking ? seekPreview : displayPos;
  const remaining = duration > 0 ? Math.max(0, duration - activePos) : 0;

  const filteredPlaylists = useMemo(
    () => playlists.filter((p) => p.scope === playlistTab),
    [playlists, playlistTab]
  );

  const renderArtwork = (track: MusicTrack | null | undefined, sizeClass: string) => {
    const src = artworkProxyUrl(track?.artwork_url);
    if (src) {
      return <img src={src} alt={track?.title ?? ''} className={`${sizeClass} rounded-lg object-cover flex-shrink-0 bg-black/30`} />;
    }
    return (
      <div className={`${sizeClass} rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0 text-white/60`}>
        <Music className="w-5 h-5" />
      </div>
    );
  };

  const pillClass = (active: boolean) =>
    `h-11 rounded-2xl flex items-center justify-center transition-all active:scale-95 ${
      active ? 'bg-fuchsia-200/85 text-[#3b1f4d] shadow-sm' : 'bg-white/15 text-white/85 hover:bg-white/25'
    }`;

  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/15 shadow-2xl text-white bg-gradient-to-b from-[#553469] via-[#3c234d] to-[#23152c]">
      {currentArtwork && (
        <img
          src={currentArtwork}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-20 blur-3xl scale-125 pointer-events-none select-none"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-black/25 to-black/55 pointer-events-none" />

      <div className="relative z-10 p-4 sm:p-5 space-y-4">
        {/* 上部バー: 接続状態 + Bot加入/退出 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                !botOnline ? 'bg-amber-400' : state.connected ? 'bg-emerald-400' : 'bg-white/40'
              }`}
            />
            <span className="text-xs sm:text-sm font-bold truncate">
              {!botOnline
                ? 'Botがオフラインです'
                : state.connected
                ? `VC: ${state.channel_name || '接続中'}`
                : 'VC未接続'}
            </span>
          </div>
          {state.connected ? (
            <button
              type="button"
              onClick={() => sendCommand('leave')}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold transition-colors disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" /> 退出
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleJoin(false)}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-fuchsia-200 text-[#3b1f4d] hover:bg-white text-xs font-black shadow transition-colors disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5" /> Bot加入
            </button>
          )}
        </div>

        {/* 別VC移動確認バナー */}
        {moveConfirm && (
          <div className="rounded-2xl bg-amber-500/20 border border-amber-300/40 p-3 text-xs space-y-2">
            <p className="font-bold text-amber-100">
              Botは現在「{moveConfirm.currentChannelName}」に接続中です。このVCへ移動しますか？
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmMove}
                className="px-3 py-1.5 rounded-lg bg-amber-300 text-zinc-900 font-black"
              >
                このVCへ移動
              </button>
              <button
                type="button"
                onClick={() => setMoveConfirm(null)}
                className="px-3 py-1.5 rounded-lg bg-white/15 text-white font-bold"
              >
                キャンセル
              </button>
            </div>
          </div>
        )}

        {/* クイック操作バー */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setShowUrlPanel((v) => !v);
              setShowPlaylists(false);
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-bold transition-colors ${
              showUrlPanel ? 'bg-white/30 text-white' : 'bg-white/12 hover:bg-white/20 text-white/90'
            }`}
          >
            <Plus className="w-4 h-4" /> URLから読み込み
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPlaylists((v) => !v);
              setShowUrlPanel(false);
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-bold transition-colors ${
              showPlaylists ? 'bg-white/30 text-white' : 'bg-white/12 hover:bg-white/20 text-white/90'
            }`}
          >
            <ListMusic className="w-4 h-4" /> プレイリスト ({playlists.length})
          </button>
        </div>

        {/* URL読み込みパネル */}
        {showUrlPanel && (
          <div className="rounded-2xl bg-black/30 border border-white/15 p-3.5 space-y-2.5">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="YouTube / Apple Music の公開URLを貼り付け"
              className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-fuchsia-200"
            />
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="保存名（保存する場合・任意）"
              className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-fuchsia-200"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleLoadUrl(urlInput, 'replace', nameInput)}
                disabled={busyAction !== null}
                className="flex-1 min-w-[96px] py-2 rounded-xl bg-fuchsia-200 text-[#3b1f4d] text-xs font-black disabled:opacity-50"
              >
                今すぐ再生
              </button>
              <button
                type="button"
                onClick={() => handleLoadUrl(urlInput, 'play_next', nameInput)}
                disabled={busyAction !== null}
                className="py-2 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold disabled:opacity-50"
              >
                次に再生
              </button>
              <button
                type="button"
                onClick={() => handleLoadUrl(urlInput, 'append', nameInput)}
                disabled={busyAction !== null}
                className="py-2 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold disabled:opacity-50"
              >
                キューに追加
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSaveScope('personal')}
                  className={`px-2.5 py-1 rounded-lg font-bold ${saveScope === 'personal' ? 'bg-white/25 text-white' : 'text-white/60'}`}
                >
                  マイリスト
                </button>
                <button
                  type="button"
                  onClick={() => setSaveScope('guild')}
                  className={`px-2.5 py-1 rounded-lg font-bold ${saveScope === 'guild' ? 'bg-white/25 text-white' : 'text-white/60'}`}
                >
                  サーバー共有
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleSavePlaylist({
                    name: nameInput.trim() || '保存リスト',
                    url: urlInput.trim(),
                    scope: saveScope,
                  })
                }
                className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold"
              >
                リストに保存
              </button>
            </div>
          </div>
        )}

        {/* 保存済みプレイリストパネル */}
        {showPlaylists && (
          <div className="rounded-2xl bg-black/30 border border-white/15 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlaylistTab('personal')}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold ${
                  playlistTab === 'personal' ? 'bg-fuchsia-200/85 text-[#3b1f4d]' : 'bg-white/10 text-white/75'
                }`}
              >
                マイリスト
              </button>
              <button
                type="button"
                onClick={() => setPlaylistTab('guild')}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold ${
                  playlistTab === 'guild' ? 'bg-fuchsia-200/85 text-[#3b1f4d]' : 'bg-white/10 text-white/75'
                }`}
              >
                サーバー共有
              </button>
            </div>
            {filteredPlaylists.length === 0 ? (
              <p className="text-xs text-white/55 text-center py-3">保存されたプレイリストはありません</p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5">
                {filteredPlaylists.map((pl) => {
                  const thumb = artworkProxyUrl(pl.artwork_url);
                  return (
                    <div key={pl.id} className="flex items-center gap-2.5 rounded-xl bg-white/10 px-2.5 py-2">
                      {thumb ? (
                        <img src={thumb} alt="" className="w-9 h-9 rounded-lg object-cover flex-shrink-0" />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
                          <ListMusic className="w-4 h-4 text-white/70" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{pl.name}</div>
                        <div className="text-[10px] text-white/55 truncate">
                          {pl.source === 'apple_music' ? 'Apple Music' : 'YouTube'}
                          {pl.track_count ? `・${pl.track_count}曲` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`${pl.name}を再生`}
                        onClick={() => handleLoadUrl(pl.url, 'replace', pl.name)}
                        className="px-2.5 py-1.5 rounded-lg bg-fuchsia-200 text-[#3b1f4d] text-[11px] font-black flex-shrink-0"
                      >
                        再生
                      </button>
                      <button
                        type="button"
                        aria-label={`${pl.name}をキュー追加`}
                        onClick={() => handleLoadUrl(pl.url, 'append', pl.name)}
                        className="px-2 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold flex-shrink-0"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        aria-label={`${pl.name}を削除`}
                        onClick={() => handleDeletePlaylist(pl.id)}
                        className="p-1.5 rounded-lg text-white/55 hover:text-red-300 flex-shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 通知・エラー */}
        {(feedback || state.last_error) && (
          <div
            className={`rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 ${
              feedback?.kind === 'error' || (!feedback && state.last_error)
                ? 'bg-red-500/25 border border-red-300/30 text-red-100'
                : feedback?.kind === 'success'
                ? 'bg-emerald-500/25 border border-emerald-300/30 text-emerald-100'
                : 'bg-white/15 text-white/90'
            }`}
          >
            <span className="min-w-0 truncate">{feedback?.text || state.last_error}</span>
            {feedback && (
              <button type="button" onClick={() => setFeedback(null)} className="text-white/70 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* 現在再生中ヘッダー */}
        <div className="flex items-center gap-3.5 pt-1">
          {renderArtwork(currentTrack, 'w-16 h-16 shadow-lg')}
          <div className="min-w-0 flex-1">
            <div className="text-base sm:text-lg font-black truncate">
              {currentTrack?.title || (state.status === 'loading' ? '読み込み中...' : '再生中の曲はありません')}
            </div>
            <div className="text-xs sm:text-sm text-white/70 truncate">
              {currentTrack?.artist || 'URLや保存済みプレイリストから再生できます'}
            </div>
          </div>
          <div className="flex items-center gap-1 relative flex-shrink-0">
            <button
              type="button"
              aria-label="お気に入りに保存"
              onClick={handleSaveCurrent}
              className="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 flex items-center justify-center transition-colors"
            >
              <Star className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="その他の操作"
              onClick={() => setShowMoreMenu((v) => !v)}
              className="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 flex items-center justify-center transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {showMoreMenu && (
              <div className="absolute right-0 top-11 z-20 w-44 rounded-xl bg-[#2a1835] border border-white/20 shadow-xl p-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    sendCommand('clear_queue');
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs hover:bg-white/15"
                >
                  キューをすべて削除
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowUrlPanel(true);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs hover:bg-white/15"
                >
                  URLから曲を追加
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 4連ピルボタン */}
        <div className="grid grid-cols-4 gap-2.5">
          <button
            type="button"
            aria-label="シャッフル"
            onClick={() => sendCommand('shuffle', { enabled: !state.shuffle })}
            className={pillClass(state.shuffle)}
          >
            <Shuffle className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="リピート"
            onClick={() =>
              sendCommand('repeat', {
                mode: state.repeat_mode === 'off' ? 'all' : state.repeat_mode === 'all' ? 'one' : 'off',
              })
            }
            className={pillClass(state.repeat_mode !== 'off')}
          >
            {state.repeat_mode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
          </button>
          <button
            type="button"
            aria-label="自動再生"
            onClick={() => sendCommand('autoplay', { enabled: !state.autoplay })}
            className={pillClass(state.autoplay)}
          >
            <InfinityIcon className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="停止"
            onClick={() => sendCommand('stop')}
            className={pillClass(false)}
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
        </div>

        {/* 再生を続ける（キュー一覧） */}
        <div className="space-y-2 pt-1">
          <div>
            <div className="text-sm font-black">再生を続ける</div>
            {state.playlist_name && (
              <div className="text-xs text-white/60">再生元: {state.playlist_name}</div>
            )}
          </div>
          {state.queue.length === 0 ? (
            <div className="rounded-2xl bg-black/20 border border-white/10 py-6 text-center text-xs text-white/50">
              次の曲はキューに入っていません
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
              {state.queue.map((track, idx) => (
                <div
                  key={`${track.id}-${idx}`}
                  className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-white/10 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => sendCommand('jump', { track_id: track.id })}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    {renderArtwork(track, 'w-11 h-11')}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold truncate">{track.title}</div>
                      <div className="text-xs text-white/60 truncate">{track.artist}</div>
                    </div>
                  </button>
                  <div className="flex items-center gap-0.5 flex-shrink-0">
                    <button
                      type="button"
                      aria-label="上へ移動"
                      disabled={idx === 0}
                      onClick={() => sendCommand('reorder', { from_index: idx, to_index: idx - 1 })}
                      className="p-1 text-white/45 hover:text-white disabled:opacity-20"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="下へ移動"
                      disabled={idx === state.queue.length - 1}
                      onClick={() => sendCommand('reorder', { from_index: idx, to_index: idx + 1 })}
                      className="p-1 text-white/45 hover:text-white disabled:opacity-20"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="キューから削除"
                      onClick={() => sendCommand('remove', { track_id: track.id })}
                      className="p-1 text-white/45 hover:text-red-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* シークバー */}
        <div className="space-y-1.5 pt-2">
          <input
            type="range"
            aria-label="再生位置"
            min={0}
            max={Math.max(1, duration)}
            step={1}
            value={duration > 0 ? Math.min(duration, activePos) : 0}
            disabled={!currentTrack || duration <= 0}
            onChange={(e) => {
              setIsSeeking(true);
              setSeekPreview(Number(e.target.value));
            }}
            onMouseUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
            onTouchEnd={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
            className="w-full h-1.5 rounded-full accent-fuchsia-100 bg-white/25 cursor-pointer disabled:opacity-40"
          />
          <div className="flex justify-between text-[11px] font-medium text-white/65 tabular-nums">
            <span>{formatTime(activePos)}</span>
            <span>{duration > 0 ? `-${formatTime(remaining)}` : '-0:00'}</span>
          </div>
        </div>

        {/* 大型トランスポートボタン */}
        <div className="flex items-center justify-center gap-10 py-1">
          <button
            type="button"
            aria-label="前の曲"
            onClick={() => sendCommand('prev')}
            className="p-2 text-white hover:scale-105 active:scale-95 transition-transform"
          >
            <SkipBack className="w-9 h-9 fill-current" />
          </button>
          <button
            type="button"
            aria-label="再生 / 一時停止"
            onClick={() => sendCommand('toggle_pause')}
            className="w-16 h-16 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition-all"
          >
            {state.status === 'loading' ? (
              <Loader2 className="w-10 h-10 animate-spin" />
            ) : state.status === 'playing' ? (
              <Pause className="w-11 h-11 fill-current" />
            ) : (
              <Play className="w-11 h-11 fill-current ml-1" />
            )}
          </button>
          <button
            type="button"
            aria-label="次の曲"
            onClick={() => sendCommand('next')}
            className="p-2 text-white hover:scale-105 active:scale-95 transition-transform"
          >
            <SkipForward className="w-9 h-9 fill-current" />
          </button>
        </div>

        {/* 音量スライダー */}
        <div className="flex items-center gap-3 pb-1">
          <Volume1 className="w-4 h-4 text-white/65 flex-shrink-0" />
          <input
            type="range"
            aria-label="音量"
            min={0}
            max={100}
            step={1}
            value={volumePreview}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
            onMouseUp={(e) => commitVolume(Number((e.target as HTMLInputElement).value))}
            onTouchEnd={(e) => commitVolume(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commitVolume(Number((e.target as HTMLInputElement).value))}
            className="w-full h-1.5 rounded-full accent-white bg-white/25 cursor-pointer"
          />
          <Volume2 className="w-4 h-4 text-white/65 flex-shrink-0" />
        </div>
      </div>
    </div>
  );
}
