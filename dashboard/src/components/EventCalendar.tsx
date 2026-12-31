'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, List, Loader2, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import { EVENT_COLORS, type GuildEvent, type GuildEventInput } from '@/lib/events';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toDateStr(y: number, m: number, d: number) {
  return `${y}-${pad2(m + 1)}-${pad2(d)}`;
}

function todayStr() {
  const now = new Date();
  return toDateStr(now.getFullYear(), now.getMonth(), now.getDate());
}

const EMPTY_FORM = (date: string): GuildEventInput => ({
  title: '',
  description: '',
  event_date: date,
  start_time: '',
  end_time: '',
  location: '',
  color: '#ec4899',
});

interface EventCalendarProps {
  events: GuildEvent[];
  loading?: boolean;
  readOnly?: boolean;
  onCreate?: (input: GuildEventInput) => Promise<void>;
  onUpdate?: (id: number, input: GuildEventInput) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}

/**
 * 共通イベントカレンダー（追加・編集・削除）。
 * メンバー画面（アクティビティ）と管理ダッシュボードの両方から使う。
 */
export default function EventCalendar({ events, loading, readOnly = false, onCreate, onUpdate, onDelete }: EventCalendarProps) {
  const initialDate = useMemo(() => new Date(), []);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayStr());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<GuildEventInput>(() => EMPTY_FORM(todayStr()));
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [formError, setFormError] = useState('');

  const byDate = useMemo(() => {
    const map = new Map<string, GuildEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.event_date) ?? [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return map;
  }, [events]);

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<{ date: string; day: number } | null> = [];
    for (let i = 0; i < firstDay; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) out.push({ date: toDateStr(viewYear, viewMonth, d), day: d });
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [viewYear, viewMonth]);

  const moveMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const openCreate = (date: string) => {
    if (readOnly) return;
    setEditingId(null);
    setForm(EMPTY_FORM(date));
    setFormError('');
    setFormOpen(true);
  };

  const openEdit = (ev: GuildEvent) => {
    if (readOnly) return;
    setEditingId(ev.id);
    setForm({
      title: ev.title,
      description: ev.description,
      event_date: ev.event_date,
      start_time: ev.start_time,
      end_time: ev.end_time,
      location: ev.location,
      color: ev.color || '#ec4899',
    });
    setFormError('');
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setFormError('イベント名を入力してください');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (readOnly) return;
      if (editingId !== null) await onUpdate?.(editingId, form);
      else await onCreate?.(form);
      setSelectedDate(form.event_date);
      setFormOpen(false);
    } catch (err: any) {
      setFormError(err?.message || '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ev: GuildEvent) => {
    if (readOnly) return;
    if (!window.confirm(`「${ev.title}」（${ev.event_date}）を削除しますか？`)) return;
    setDeletingId(ev.id);
    try {
      await onDelete?.(ev.id);
    } finally {
      setDeletingId(null);
    }
  };

  const today = todayStr();
  const selectedEvents = byDate.get(selectedDate) ?? [];
  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time) || a.id - b.id),
    [events]
  );

  if (loading) {
    return (
      <div className="py-12 flex justify-center text-zinc-500">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {viewMode === 'calendar' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => moveMonth(-1)}
                aria-label="前の月"
                className="p-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h3 className="text-base sm:text-lg font-bold min-w-[120px] text-center">
                {viewYear}年 {viewMonth + 1}月
              </h3>
              <button
                type="button"
                onClick={() => moveMonth(1)}
                aria-label="次の月"
                className="p-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <List className="w-4 h-4 text-pink-400" />
              <h3 className="text-base sm:text-lg font-bold">イベント一覧（{sortedEvents.length}件）</h3>
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  viewMode === 'calendar' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" /> カレンダー
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  viewMode === 'list' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" /> 一覧
              </button>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => openCreate(selectedDate)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs sm:text-sm font-bold transition-colors"
              >
                <Plus className="w-4 h-4" /> イベント追加
              </button>
            )}
          </div>
        </div>

        {viewMode === 'calendar' ? (
          <>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-zinc-500">
          {WEEKDAYS.map((w, i) => (
            <div key={w} className={`py-1 font-bold ${i === 0 ? 'text-rose-400' : i === 6 ? 'text-sky-400' : ''}`}>
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell, idx) => {
            if (!cell) return <div key={`empty-${idx}`} className="min-h-[56px] sm:min-h-[72px] rounded-lg bg-zinc-950/30" />;
            const dayEvents = byDate.get(cell.date) ?? [];
            const isSelected = cell.date === selectedDate;
            const isToday = cell.date === today;
            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => setSelectedDate(cell.date)}
                className={`min-h-[56px] sm:min-h-[72px] p-1 rounded-lg border text-left flex flex-col gap-0.5 transition-colors ${
                  isSelected
                    ? 'border-pink-500 bg-pink-500/15'
                    : isToday
                      ? 'border-zinc-600 bg-zinc-800/50'
                      : 'border-zinc-800/80 bg-zinc-950/50 hover:border-zinc-700'
                }`}
              >
                <span className={`text-[11px] font-bold px-0.5 ${isToday ? 'text-pink-400' : 'text-zinc-300'}`}>{cell.day}</span>
                <div className="space-y-0.5 w-full overflow-hidden">
                  {dayEvents.slice(0, 2).map((ev) => (
                    <div
                      key={ev.id}
                      className="text-[10px] leading-tight px-1 py-0.5 rounded truncate text-white"
                      style={{ backgroundColor: ev.color || '#ec4899' }}
                    >
                      {ev.start_time ? `${ev.start_time} ` : ''}
                      {ev.title}
                    </div>
                  ))}
                  {dayEvents.length > 2 && <div className="text-[10px] text-zinc-400 px-1">+{dayEvents.length - 2}件</div>}
                </div>
              </button>
            );
          })}
        </div>
          </>
        ) : sortedEvents.length === 0 ? (
          <p className="text-sm text-zinc-500 py-6 text-center">登録されているイベントはありません。</p>
        ) : (
          <ul className="space-y-2">
            {sortedEvents.map((ev) => (
              <li key={ev.id} className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 flex items-start gap-3">
                <span className="w-2.5 h-2.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: ev.color || '#ec4899' }} />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-xs font-mono text-pink-300">{ev.event_date}</span>
                    {(ev.start_time || ev.end_time) && (
                      <span className="text-xs text-zinc-400">
                        {ev.start_time || '--:--'} 〜 {ev.end_time || '--:--'}
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-sm text-white break-words">{ev.title}</div>
                  {ev.location && (
                    <div className="text-xs text-zinc-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {ev.location}
                    </div>
                  )}
                  {ev.description && <p className="text-xs text-zinc-400 whitespace-pre-wrap break-words">{ev.description}</p>}
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(ev)}
                      aria-label="編集"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ev)}
                      disabled={deletingId === ev.id}
                      aria-label="削除"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {deletingId === ev.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {viewMode === 'calendar' && (
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <CalendarDays className="w-4 h-4 text-pink-400" />
            <span>{selectedDate} のイベント</span>
            <span className="text-xs text-zinc-500">({selectedEvents.length}件)</span>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() => openCreate(selectedDate)}
              className="text-xs text-pink-400 hover:text-pink-300 font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> この日に追加
            </button>
          )}
        </div>

        {selectedEvents.length === 0 ? (
          <p className="text-sm text-zinc-500">この日のイベントはありません。</p>
        ) : (
          <ul className="space-y-2">
            {selectedEvents.map((ev) => (
              <li key={ev.id} className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 flex items-start gap-3">
                <span className="w-2.5 h-2.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: ev.color || '#ec4899' }} />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="font-bold text-sm text-white break-words">{ev.title}</div>
                  {(ev.start_time || ev.end_time) && (
                    <div className="text-xs text-zinc-400">
                      {ev.start_time || '--:--'} 〜 {ev.end_time || '--:--'}
                    </div>
                  )}
                  {ev.location && (
                    <div className="text-xs text-zinc-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {ev.location}
                    </div>
                  )}
                  {ev.description && <p className="text-xs text-zinc-400 whitespace-pre-wrap break-words">{ev.description}</p>}
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(ev)}
                      aria-label="編集"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ev)}
                      disabled={deletingId === ev.id}
                      aria-label="削除"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {deletingId === ev.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      {!readOnly && formOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="w-full max-w-md bg-zinc-900 border border-zinc-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-base">{editingId !== null ? 'イベントを編集' : 'イベントを追加'}</h4>
              <button type="button" onClick={() => setFormOpen(false)} className="text-zinc-400 hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && <div className="text-xs text-red-300 bg-red-950/60 border border-red-800 rounded-lg px-3 py-2">{formError}</div>}

            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">イベント名 *</span>
              <input
                type="text"
                required
                maxLength={100}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="例: 雑談交流イベント"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1 col-span-3 sm:col-span-1">
                <span className="text-xs text-zinc-400">日付 *</span>
                <input
                  type="date"
                  required
                  value={form.event_date}
                  onChange={(e) => setForm((f) => ({ ...f, event_date: e.target.value }))}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-2 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">開始</span>
                <input
                  type="time"
                  value={form.start_time}
                  onChange={(e) => setForm((f) => ({ ...f, start_time: e.target.value }))}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-2 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">終了</span>
                <input
                  type="time"
                  value={form.end_time}
                  onChange={(e) => setForm((f) => ({ ...f, end_time: e.target.value }))}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-2 text-sm text-white"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">場所 / チャンネル</span>
              <input
                type="text"
                maxLength={100}
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                placeholder="例: イベントVC"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">詳細・メモ</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="企画内容や準備事項など"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
              />
            </label>

            <div className="space-y-1">
              <span className="text-xs text-zinc-400">色</span>
              <div className="flex items-center gap-2 flex-wrap">
                {EVENT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, color: c }))}
                    aria-label={c}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      form.color === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm text-zinc-200"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-sm font-bold text-white flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingId !== null ? '更新する' : '追加する'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
