import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import {
  ensureTicketSchema,
  normalizeSurveyQuestions,
  type SurveyTicketQuestionSnapshot,
} from '@/lib/tickets';

export const dynamic = 'force-dynamic';

type Params = { params: { guild_id: string; panel_id: string } };

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseSnapshot(raw: unknown): SurveyTicketQuestionSnapshot[] {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((q: any) => q && typeof q === 'object' && q.id)
    .map((q: any) => ({
      id: String(q.id),
      title: String(q.title || ''),
      type: q.type === 'single' || q.type === 'multi' || q.type === 'text' ? q.type : 'text',
    }));
}

export async function GET(request: Request, { params }: Params) {
  try {
    const guildId = params.guild_id;
    const panelId = parsePositiveInt(params.panel_id);
    if (!panelId) {
      return NextResponse.json({ error: 'Invalid panel_id' }, { status: 400 });
    }

    const pool = await getPool(guildId);
    await ensureTicketSchema(pool);

    const panelRes = await pool.query(
      `SELECT id, panel_title, output_channel_id, single_response_only, survey_questions
       FROM custom_ticket_panels
       WHERE id = $1 AND (guild_id = $2::bigint OR guild_id IS NULL)`,
      [panelId, guildId]
    );
    if (panelRes.rows.length === 0) {
      return NextResponse.json({ error: 'パネルが見つかりません' }, { status: 404 });
    }
    const p = panelRes.rows[0];

    const respRes = await pool.query(
      `SELECT id, panel_id, user_id, user_name, user_display_name, answers, questions_snapshot,
              output_channel_id, output_message_id, submitted_at
       FROM survey_ticket_responses
       WHERE panel_id = $1 AND guild_id = $2::bigint
       ORDER BY submitted_at DESC, id DESC`,
      [panelId, guildId]
    );

    const responses = respRes.rows.map((r: any) => ({
      id: Number(r.id),
      panel_id: Number(r.panel_id),
      user_id: String(r.user_id),
      user_name: r.user_name || '',
      user_display_name: r.user_display_name || r.user_name || String(r.user_id),
      answers: r.answers && typeof r.answers === 'object' ? r.answers : {},
      questions_snapshot: parseSnapshot(r.questions_snapshot),
      output_channel_id: r.output_channel_id ? String(r.output_channel_id) : null,
      output_message_id: r.output_message_id ? String(r.output_message_id) : null,
      submitted_at: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    }));

    return NextResponse.json({
      panel: {
        id: Number(p.id),
        panel_title: p.panel_title || '',
        output_channel_id: p.output_channel_id ? String(p.output_channel_id) : '',
        single_response_only: p.single_response_only === true,
        survey_questions: normalizeSurveyQuestions(p.survey_questions),
      },
      responses,
    });
  } catch (error: any) {
    console.error('[Tickets] survey responses GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    const guildId = params.guild_id;
    const panelId = parsePositiveInt(params.panel_id);
    if (!panelId) {
      return NextResponse.json({ error: 'Invalid panel_id' }, { status: 400 });
    }

    const pool = await getPool(guildId);
    await ensureTicketSchema(pool);

    const panelRes = await pool.query(
      `SELECT id FROM custom_ticket_panels WHERE id = $1 AND (guild_id = $2::bigint OR guild_id IS NULL)`,
      [panelId, guildId]
    );
    if (panelRes.rows.length === 0) {
      return NextResponse.json({ error: 'パネルが見つかりません' }, { status: 404 });
    }

    const url = new URL(request.url);
    const queryResponseId = url.searchParams.get('response_id');
    const queryAll = url.searchParams.get('all');

    let body: any = {};
    try {
      const text = await request.text();
      if (text) body = JSON.parse(text);
    } catch {
      body = {};
    }

    const responseId = parsePositiveInt(queryResponseId ?? (body.response_id != null ? String(body.response_id) : null));
    const clearAll = queryAll === 'true' || body.action === 'clear_all';

    if (responseId) {
      const delRes = await pool.query(
        `DELETE FROM survey_ticket_responses WHERE id = $1 AND panel_id = $2 AND guild_id = $3::bigint`,
        [responseId, panelId, guildId]
      );
      return NextResponse.json({ success: true, deleted_count: delRes.rowCount ?? 0 });
    }

    if (clearAll) {
      const delRes = await pool.query(
        `DELETE FROM survey_ticket_responses WHERE panel_id = $1 AND guild_id = $2::bigint`,
        [panelId, guildId]
      );
      return NextResponse.json({ success: true, deleted_count: delRes.rowCount ?? 0 });
    }

    return NextResponse.json({ error: 'response_id または all=true を指定してください' }, { status: 400 });
  } catch (error: any) {
    console.error('[Tickets] survey responses DELETE error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
