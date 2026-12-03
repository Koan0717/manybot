/**
 * テンプレ設定（固定テンプレート）。チャンネルの一番下に Bot が出し続けるテンプレート（文字）と、
 * その上に出す説明パネル（埋め込み: タイトル・本文・線の色）。Bot 側は bot/sticky_templates.py。
 */

export interface StickyTemplate {
  channel_id: string;
  /** テンプレート本文（そのままコピーして埋めてもらう文字） */
  content: string;
  /** 説明パネルのタイトル・本文・線の色（#rrggbb）。タイトルと本文が両方空なら説明パネルは出さない */
  title: string;
  panel_description: string;
  panel_color: string;
}

export const LIMITS = { content: 2000, title: 256, panel_description: 4096 } as const;
export const DEFAULT_PANEL_COLOR = '#f1c40f';

const isId = (v: unknown) => /^\d{15,25}$/.test(String(v ?? ''));
const text = (v: unknown) => (typeof v === 'string' ? v : '').replace(/\r\n/g, '\n');

/** 画面から送られてきた内容を整えて確かめる。おかしければ error を返す */
export function parseStickyTemplate(body: any): { value?: StickyTemplate; error?: string } {
  if (!isId(body?.channel_id)) return { error: 'チャンネルを選んでください' };
  const value: StickyTemplate = {
    channel_id: String(body.channel_id),
    content: text(body.content).trim(),
    title: text(body.title).trim(),
    panel_description: text(body.panel_description).trim(),
    panel_color: text(body.panel_color).trim().toLowerCase() || DEFAULT_PANEL_COLOR,
  };
  if (!value.content && !value.title && !value.panel_description) {
    return { error: 'テンプレートか説明パネルのどちらかを入力してください' };
  }
  if (value.content.length > LIMITS.content) return { error: `テンプレートは${LIMITS.content}文字までです` };
  if (value.title.length > LIMITS.title) return { error: `説明パネルのタイトルは${LIMITS.title}文字までです` };
  if (value.panel_description.length > LIMITS.panel_description) {
    return { error: `説明パネルの本文は${LIMITS.panel_description}文字までです` };
  }
  if (!/^#[0-9a-f]{6}$/.test(value.panel_color)) return { error: '線の色は #f1c40f の形で指定してください' };
  return { value };
}

/** Bot に前のメッセージを消してもらう依頼（panel_requests.panel_type）。消すものが無ければ null */
export function removeRequestType(row: { last_message_id?: unknown; last_panel_message_id?: unknown; last_text_message_id?: unknown }): string | null {
  const ids = [row.last_panel_message_id, row.last_message_id, row.last_text_message_id].filter(isId).map(String);
  return ids.length ? `sticky_template_remove:${ids.join(',')}` : null;
}
