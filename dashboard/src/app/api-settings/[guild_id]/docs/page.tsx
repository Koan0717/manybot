'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

const Code = ({ children }: { children: string }) => (
  <pre className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-zinc-200 overflow-x-auto whitespace-pre">{children}</pre>
);

export default function ApiDocsPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [origin, setOrigin] = useState('https://<ダッシュボードのURL>');
  useEffect(() => setOrigin(window.location.origin), []);

  const endpoint = `${origin}/api/v1/guilds/${guildId}/notifications`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">使い方</h1>
        <p className="text-sm text-zinc-400 mt-1">発行したAPIキーで、外部のアプリからAPI通知を受け取る方法です。</p>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
        <h2 className="text-sm font-semibold">API通知を取得する</h2>
        <p className="text-sm text-zinc-400">
          キーは <code className="text-violet-300">Authorization: Bearer</code> ヘッダー（または <code className="text-violet-300">X-API-Key</code>）で送ります。
          URL のサーバーIDは、キーを発行したサーバー（{guildId}）のものにしてください。別のサーバーのIDで送ると「このサーバーでは使えないAPIキーです」になります。
        </p>
        <Code>{`curl -H "Authorization: Bearer mbk_xxxxxxxx" \\
  "${endpoint}?limit=50"`}</Code>
        <p className="text-sm text-zinc-400">
          2回目からは、前回のレスポンスの <code className="text-violet-300">next_after</code> を <code className="text-violet-300">after</code> に付けると、それより新しい通知だけが届きます（30秒〜1分ごとの取得がおすすめです）。
        </p>
        <Code>{`curl -H "Authorization: Bearer mbk_xxxxxxxx" \\
  "${endpoint}?after=12345"`}</Code>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
        <h2 className="text-sm font-semibold">レスポンスの例</h2>
        <Code>{`{
  "ok": true,
  "guild_id": "${guildId}",
  "user_id": "キーを使う人のID",
  "mode": "self",            // all = 全メッセージ / self = 自分宛てだけ
  "mode_source": "default",  // user = 本人が選んだ / default = サーバーの既定
  "notifications": [
    {
      "id": "12346",
      "channel": { "id": "...", "name": "雑談" },
      "message_id": "...",
      "author": { "id": "...", "name": "表示名", "avatar_url": "...", "bot": false },
      "content": "@あなた 明日の集合は10時です",
      "is_for_you": true,
      "jump_url": "https://discord.com/channels/...",
      "created_at": "2026-12-02T03:00:00.000Z"
    }
  ],
  "next_after": "12346"
}`}</Code>
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-2 text-sm text-zinc-400">
        <h2 className="text-sm font-semibold text-zinc-100">注意</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>通知されるのは、キーを使う人が見られるチャンネルのメッセージだけです。自分の発言は含まれません。</li>
          <li>記録が始まるのは、有効なAPIキーを発行してから（最大1分後）です。記録は7日間残ります。</li>
          <li>期限切れ・無効化・削除したキーはすぐに使えなくなります。</li>
          <li>エラーのときは <code className="text-violet-300">{'{ "ok": false, "error": "理由" }'}</code> が返ります（401: キーが無い・違う、403: 期限切れ・無効化）。</li>
        </ul>
      </section>
    </div>
  );
}
