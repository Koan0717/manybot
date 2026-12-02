'use client';

import type React from 'react';
import { KeyRound, Copy, Info } from 'lucide-react';
import { type McData, type McForm, type SetForm, Toggle } from './settingsShared';

/** APIキーの発行とアドオンの導入手順、連携の ON/OFF */
export default function SetupView({
  data,
  issuedKey,
  origin,
  onRegenerate,
  copy,
  form,
  setForm,
  saveButton,
}: {
  data: McData | null;
  issuedKey: string | null;
  origin: string;
  onRegenerate: () => void;
  copy: (text: string) => void;
  form: McForm;
  setForm: SetForm;
  saveButton: React.ReactNode;
}) {
  return (
    <>
      {/* APIキー・セットアップ */}
      <div className="mecha-clip bg-neutral-900/80 border border-zinc-800/80 p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-200">
            <KeyRound className="w-4 h-4 text-amber-400" /> APIキーとアドオンの導入
          </div>
          <button
            onClick={onRegenerate}
            className="font-mecha text-xs font-bold bg-gradient-to-r from-amber-600 to-amber-800 hover:from-amber-500 hover:to-amber-700 text-white px-4 py-2 rounded-lg border border-amber-500/30"
          >
            {data?.has_api_key ? 'APIキーを再発行' : 'APIキーを発行'}
          </button>
        </div>
        {data?.has_api_key && !issuedKey && (
          <div className="font-tech text-xs text-zinc-500">発行済み（末尾 …{data.settings?.api_key_hint}）。キーは発行時にしか表示されません。</div>
        )}
        {issuedKey && (
          <div className="bg-amber-950/30 border border-amber-800/50 rounded-lg p-3">
            <div className="font-tech text-[11px] text-amber-300 mb-1">新しいAPIキー（この画面を離れると二度と表示されません）</div>
            <div className="flex items-center gap-2">
              <code className="font-mono text-xs text-white break-all flex-1">{issuedKey}</code>
              <button onClick={() => copy(issuedKey)} className="text-zinc-400 hover:text-white" title="コピー">
                <Copy className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        <div className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-4 text-xs text-zinc-400 space-y-2 leading-relaxed">
          <p className="font-bold text-zinc-200 flex items-center gap-1.5">
            <Info className="w-4 h-4 text-cyan-400" /> 導入手順（統合版 Bedrock Dedicated Server）
          </p>
          <p>1. リポジトリの <code className="text-cyan-300">minecraft-addon/ManyBotBridge</code> を BDS の <code>behavior_packs/</code> に入れ、ワールドに適用します（ベータAPIをON）。</p>
          <p>2. <code>config/default/permissions.json</code> の allowed_modules に <code>@minecraft/server-net</code> と <code>@minecraft/server-admin</code> を追加します。</p>
          <p>3. <code>config/default/variables.json</code> と <code>config/default/secrets.json</code> を次の内容で作成し、サーバーを再起動します。</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {[
              { name: 'variables.json', body: JSON.stringify({ manybot_url: origin, manybot_server_name: 'My Server' }, null, 2) },
              { name: 'secrets.json', body: JSON.stringify({ manybot_api_key: issuedKey ?? '<発行したAPIキー>' }, null, 2) },
            ].map((f) => (
              <div key={f.name} className="relative">
                <div className="font-tech text-[10px] text-zinc-500 mb-1">{f.name}</div>
                <pre className="bg-black/60 border border-zinc-800 rounded p-2 font-mono text-[11px] text-zinc-200 overflow-x-auto">{f.body}</pre>
                <button onClick={() => copy(f.body)} className="absolute top-6 right-2 text-zinc-500 hover:text-white" title="コピー">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <p>4. ゲーム内で <code className="text-cyan-300">/manybot:link</code> を実行すると6桁のコードが出ます。Webのメンバー画面（プロフィール → マイクラ連携）に入力するとDiscordアカウントと紐付きます。</p>
          <p>
            連携すると、マイクラ内の残高はこのサーバーの通貨（{data?.currency_name ?? 'コイン'}）と同じものになり、Discordの /pay・Webアクティビティのカジノやショップでもそのまま使えます。
            ゲーム内コマンド: <code>/manybot:balance</code>・<code>/manybot:pay</code>・<code>/manybot:sell</code>・<code>/manybot:shop</code>・<code>/manybot:terminal</code>（情報端末）・<code>/manybot:lobby</code>
          </p>
        </div>
      </div>

      {/* 有効/無効 */}
      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold text-zinc-200">マイクラ連携を有効にする</div>
            <div className="font-tech text-xs text-zinc-500">OFFにするとアドオンからのリクエストをすべて拒否します</div>
          </div>
          <Toggle checked={form.is_enabled} onChange={(v) => setForm({ ...form, is_enabled: v })} />
        </div>
        {saveButton}
      </div>
    </>
  );
}
