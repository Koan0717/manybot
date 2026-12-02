'use client';

import type React from 'react';
import { Send, Hash } from 'lucide-react';
import ChannelSelect from '@/components/ChannelSelect';
import { type McForm, type SetForm } from './settingsShared';

/** 参加・退出ログと取引ログの送信チャンネル */
export default function LogsView({
  form,
  setForm,
  channels,
  handleTestLog,
  saveButton,
}: {
  form: McForm;
  setForm: SetForm;
  channels: { id: string; name: string }[];
  handleTestLog: (channelId: string) => void;
  saveButton: React.ReactNode;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 space-y-6">

      <div>
        <label className="block text-sm font-bold text-zinc-200 mb-2 flex items-center gap-2">
          <Hash className="w-4 h-4 text-cyan-400" /> ワールド参加・退出ログの送信チャンネル
        </label>
        <div className="flex gap-2 items-start">
          <div className="flex-1 min-w-0">
            <ChannelSelect
              label="入退出ログチャンネル"
              placeholder="チャンネルを選択（未選択なら送信しない）"
              value={form.join_leave_channel_id}
              onChange={(id) => setForm({ ...form, join_leave_channel_id: id })}
              channels={channels}
            />
          </div>
          <button
            onClick={() => handleTestLog(form.join_leave_channel_id)}
            className="font-tech text-xs text-zinc-300 hover:text-white flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 flex-shrink-0"
          >
            <Send className="w-3.5 h-3.5" /> テスト送信
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-bold text-zinc-200 mb-2 flex items-center gap-2">
          <Hash className="w-4 h-4 text-cyan-400" /> マイクラ内取引ログの送信チャンネル
          <span className="text-xs text-zinc-500 font-normal">（任意・送金や売却の記録）</span>
        </label>
        <ChannelSelect
          label="取引ログチャンネル"
          placeholder="チャンネルを選択（未選択なら送信しない）"
          value={form.trade_log_channel_id}
          onChange={(id) => setForm({ ...form, trade_log_channel_id: id })}
          channels={channels}
        />
      </div>

      {saveButton}
    </div>
  );
}
