import { Fragment, ReactNode } from 'react';

interface Channel { id: string; name: string }

/** Discord の書き方のうち、よく使う **太字** と <#チャンネル> だけを見た目に近づけて表示する */
export function renderDiscordText(text: string, channels: Channel[]): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|<#\d+>)/g);
  return parts.map((part, i) => {
    const bold = part.match(/^\*\*([^*]+)\*\*$/);
    if (bold) return <strong key={i} className="font-bold text-white">{bold[1]}</strong>;
    const mention = part.match(/^<#(\d+)>$/);
    if (mention) {
      const name = channels.find((c) => c.id === mention[1])?.name ?? '不明なチャンネル';
      return <span key={i} className="px-1 rounded bg-indigo-500/30 text-indigo-200"># {name}</span>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** 説明パネル（埋め込み）とテンプレートを、Discord に出る順番・見た目に近い形で表示する */
export default function DiscordPreview({
  title,
  description,
  color,
  content,
  channels,
}: {
  title: string;
  description: string;
  color: string;
  content: string;
  channels: Channel[];
}) {
  const hasPanel = !!(title.trim() || description.trim());
  if (!hasPanel && !content.trim()) {
    return <p className="text-xs text-zinc-500">入力するとここに表示の見本が出ます。</p>;
  }
  return (
    <div className="bg-[#313338] rounded-lg p-4 space-y-2 text-[15px] leading-relaxed text-zinc-200" data-testid="preview">
      {hasPanel && (
        <div className="bg-[#2b2d31] rounded border-l-4 px-4 py-3 max-w-xl" style={{ borderLeftColor: color }}>
          {title.trim() && <div className="font-bold text-white mb-1">{title.trim()}</div>}
          {description.trim() && <div className="whitespace-pre-wrap text-sm">{renderDiscordText(description.trim(), channels)}</div>}
        </div>
      )}
      {content.trim() && <div className="whitespace-pre-wrap">{renderDiscordText(content.trim(), channels)}</div>}
    </div>
  );
}
