import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import {
  cleanStampPriceItems,
  cleanSurveyQuestions,
  ensureTicketSchema,
  normalizeStampPrice,
  normalizeStampPriceItems,
  normalizeStampPriceMode,
  normalizeStampStaffItemPrices,
  normalizeStampStaffPrices,
  normalizeSurveyQuestions,
  type StampPriceItem,
  type StampStaffItemPrices,
  type SurveyTicketQuestion,
} from '@/lib/tickets';

// 保存直後の変更が古いキャッシュで隠れないよう、常に動的に評価する
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: { guild_id: string } }
) {
  const guildId = params.guild_id;
  const pool = await getPool(guildId);
  const token = process.env.DISCORD_BOT_TOKEN;

  try {
    await ensureTicketSchema(pool);

    // guild_id で紐づくパネルを主軸にする。
    // (guild_id が未記録の旧データ用に、Discordのチャンネル一覧に含まれるものも拾う)
    let channelIds: string[] = [];
    try {
      const response = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
        headers: { Authorization: `Bot ${token}` },
        cache: 'no-store'
      });
      if (response.ok) {
        const channels = await response.json();
        channelIds = channels.map((c: any) => BigInt(c.id).toString());
      } else {
        console.warn(`[Tickets] Discord API error: ${response.status}`);
      }
    } catch (e: any) {
      console.warn('[Tickets] failed to fetch guild channels:', e.message);
    }

    const result = await pool.query(
      `SELECT id, channel_id, panel_title, panel_description, button_label, button_emoji,
              mention_role_ids, target_role_ids, staff_role_ids, ticket_prefix, panel_type,
              forum_post_title, forum_post_content, output_channel_id, survey_questions, single_response_only,
              stamp_payment_enabled, stamp_first_free_enabled, stamp_price_mode, stamp_default_price, stamp_staff_prices,
              stamp_price_items, stamp_staff_item_prices,
              (SELECT COUNT(*) FROM survey_ticket_responses r WHERE r.panel_id = custom_ticket_panels.id) AS response_count
       FROM custom_ticket_panels
       WHERE guild_id = $1::bigint OR channel_id = ANY($2::bigint[])
       ORDER BY id ASC`,
      [guildId, channelIds]
    );

    const panels = result.rows.map((row: any) => {
      const stampPriceItems = normalizeStampPriceItems(row.stamp_price_items);
      const allowedItemIds = new Set(stampPriceItems.map((it) => it.id));
      return {
        ...row,
        channel_id: row.channel_id ? String(row.channel_id) : '',
        mention_role_ids: Array.isArray(row.mention_role_ids) ? row.mention_role_ids.map(String) : [],
        target_role_ids: Array.isArray(row.target_role_ids) ? row.target_role_ids.map(String) : [],
        staff_role_ids: Array.isArray(row.staff_role_ids) ? row.staff_role_ids.map(String) : [],
        output_channel_id: row.output_channel_id ? String(row.output_channel_id) : '',
        survey_questions: normalizeSurveyQuestions(row.survey_questions),
        single_response_only: row.single_response_only === true,
        stamp_payment_enabled: row.stamp_payment_enabled === true,
        stamp_first_free_enabled: row.stamp_first_free_enabled === true,
        stamp_price_mode: normalizeStampPriceMode(row.stamp_price_mode),
        stamp_default_price: normalizeStampPrice(row.stamp_default_price),
        stamp_staff_prices: normalizeStampStaffPrices(row.stamp_staff_prices),
        stamp_price_items: stampPriceItems,
        stamp_staff_item_prices:
          stampPriceItems.length > 0
            ? normalizeStampStaffItemPrices(row.stamp_staff_item_prices, allowedItemIds)
            : {},
        response_count: Number(row.response_count) || 0,
      };
    });

    return NextResponse.json(panels);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: { guild_id: string } }
) {
  try {
    const guildId = params.guild_id;
    const pool = await getPool(guildId);
    const body = await request.json();
    const { action } = body;

    if (action === 'save') {
      const panel = body.panel || body;
      const {
        panel_id,
        channel_id,
        panel_title,
        panel_description,
        button_label,
        button_emoji,
        mention_role_ids,
        target_role_ids,
        staff_role_ids,
        ticket_prefix,
        panel_type,
        forum_post_title,
        forum_post_content,
        output_channel_id,
        survey_questions,
        single_response_only,
        stamp_payment_enabled,
        stamp_first_free_enabled,
        stamp_price_mode,
        stamp_default_price,
        stamp_staff_prices,
        stamp_price_items,
        stamp_staff_item_prices,
      } = panel;

      if (!channel_id) {
        return NextResponse.json({ error: 'channel_id is required' }, { status: 400 });
      }

      const effectivePanelType = panel_type || 'custom_ticket';
      let cleanedOutputChannelId: string | null = null;
      let cleanedQuestions: SurveyTicketQuestion[] = [];
      let cleanedSingleResponseOnly = false;

      if (effectivePanelType === 'survey_ticket') {
        const outCh = String(output_channel_id || '').trim();
        if (!/^\d{6,}$/.test(outCh)) {
          return NextResponse.json({ error: '送信先チャンネルを選択してください' }, { status: 400 });
        }
        const cleaned = cleanSurveyQuestions(survey_questions);
        if (cleaned.error) {
          return NextResponse.json({ error: cleaned.error }, { status: 400 });
        }
        if (cleaned.questions.length === 0) {
          return NextResponse.json({ error: '質問を1つ以上追加してください' }, { status: 400 });
        }
        cleanedOutputChannelId = outCh;
        cleanedQuestions = cleaned.questions;
        cleanedSingleResponseOnly = Boolean(single_response_only);
      }

      const cleanedStampPaymentEnabled = Boolean(stamp_payment_enabled);
      const cleanedStampFirstFreeEnabled = Boolean(stamp_first_free_enabled);
      const cleanedStampPriceMode = normalizeStampPriceMode(stamp_price_mode);
      const cleanedStampDefaultPrice = normalizeStampPrice(stamp_default_price);
      const cleanedStampStaffPrices = normalizeStampStaffPrices(stamp_staff_prices);

      let cleanedStampPriceItems: StampPriceItem[] = [];
      let cleanedStampStaffItemPrices: StampStaffItemPrices = {};
      if (['stamp', 'stamp_req', 'emblem_req'].includes(effectivePanelType)) {
        const cleanedItems = cleanStampPriceItems(stamp_price_items);
        if (cleanedItems.error) {
          return NextResponse.json({ error: cleanedItems.error }, { status: 400 });
        }
        cleanedStampPriceItems = cleanedItems.items;
        if (cleanedStampPriceItems.length > 0) {
          const allowedItemIds = new Set(cleanedStampPriceItems.map((it) => it.id));
          cleanedStampStaffItemPrices = normalizeStampStaffItemPrices(
            stamp_staff_item_prices,
            allowedItemIds
          );
        }
      }

      await ensureTicketSchema(pool);

      const values = [
        panel_title,
        panel_description || '',
        button_label || (effectivePanelType === 'survey_ticket' ? 'アンケートに回答する' : 'チケット作成'),
        button_emoji || '',
        mention_role_ids || [],
        target_role_ids || [],
        ticket_prefix || (effectivePanelType === 'survey_ticket' ? 'survey' : 'ticket'),
        effectivePanelType,
        staff_role_ids || [],
        (forum_post_title || '').trim() || null,
        (forum_post_content || '').trim() || null,
        cleanedOutputChannelId,
        JSON.stringify(cleanedQuestions),
        cleanedSingleResponseOnly,
        cleanedStampPaymentEnabled,
        cleanedStampPriceMode,
        cleanedStampDefaultPrice,
        JSON.stringify(cleanedStampStaffPrices),
        cleanedStampFirstFreeEnabled,
        JSON.stringify(cleanedStampPriceItems),
        JSON.stringify(cleanedStampStaffItemPrices),
      ];

      // panel_id があれば既存パネルの更新、なければ (同じチャンネルでも) 新規追加
      let savedId: number | null = null;
      let wasUpdated = false;
      if (panel_id) {
        const updateRes = await pool.query(
          `UPDATE custom_ticket_panels SET
            guild_id = $1, panel_title = $2, panel_description = $3, button_label = $4, button_emoji = $5,
            mention_role_ids = $6, target_role_ids = $7, ticket_prefix = $8, panel_type = $9, staff_role_ids = $11,
            forum_post_title = $12, forum_post_content = $13,
            output_channel_id = $14, survey_questions = $15::jsonb, single_response_only = $16,
            stamp_payment_enabled = $17, stamp_price_mode = $18, stamp_default_price = $19, stamp_staff_prices = $20::jsonb,
            stamp_first_free_enabled = $21, stamp_price_items = $22::jsonb, stamp_staff_item_prices = $23::jsonb
           WHERE id = $10 AND (guild_id = $1 OR guild_id IS NULL)
           RETURNING id`,
          [guildId, ...values.slice(0, 8), panel_id, ...values.slice(8)]
        );
        savedId = updateRes.rows[0]?.id ?? null;
        wasUpdated = savedId !== null;
      }

      if (savedId === null) {
        const insertRes = await pool.query(
          `INSERT INTO custom_ticket_panels (
            guild_id, channel_id, panel_title, panel_description, button_label, button_emoji,
            mention_role_ids, target_role_ids, ticket_prefix, panel_type, staff_role_ids,
            forum_post_title, forum_post_content, output_channel_id, survey_questions, single_response_only,
            stamp_payment_enabled, stamp_price_mode, stamp_default_price, stamp_staff_prices, stamp_first_free_enabled,
            stamp_price_items, stamp_staff_item_prices
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18, $19, $20::jsonb, $21, $22::jsonb, $23::jsonb)
          RETURNING id`,
          [guildId, channel_id, ...values]
        );
        savedId = insertRes.rows[0].id;
      }

      // アンケートチケットは既存パネル編集時にDiscordへ再投稿しない（ボタンが最新のDB設定を読むため）。
      // 新規作成時や他種別では従来通りパネル設置リクエストを送る。
      if (effectivePanelType !== 'survey_ticket' || !wasUpdated) {
        await pool.query(
          `INSERT INTO panel_requests (guild_id, channel_id, panel_type, panel_id) VALUES ($1, $2, $3, $4)`,
          [guildId, channel_id, effectivePanelType === 'survey_ticket' ? 'custom_ticket' : effectivePanelType, savedId]
        ).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        id: savedId,
        updated: wasUpdated,
        output_channel_id: cleanedOutputChannelId || '',
        survey_questions: cleanedQuestions,
        single_response_only: cleanedSingleResponseOnly,
        stamp_payment_enabled: cleanedStampPaymentEnabled,
        stamp_first_free_enabled: cleanedStampFirstFreeEnabled,
        stamp_price_mode: cleanedStampPriceMode,
        stamp_default_price: cleanedStampDefaultPrice,
        stamp_staff_prices: cleanedStampStaffPrices,
        stamp_price_items: cleanedStampPriceItems,
        stamp_staff_item_prices: cleanedStampStaffItemPrices,
      });
    }
    else if (action === 'delete') {
      const { panel_id, channel_id } = body;
      await ensureTicketSchema(pool);
      if (panel_id) {
        await pool.query(
          'DELETE FROM survey_ticket_responses WHERE panel_id = $1 AND guild_id = $2::bigint',
          [panel_id, guildId]
        );
        await pool.query(
          'DELETE FROM custom_ticket_panels WHERE id = $1 AND (guild_id = $2 OR guild_id IS NULL)',
          [panel_id, guildId]
        );
      } else if (channel_id) {
        await pool.query(
          'DELETE FROM survey_ticket_responses WHERE panel_id IN (SELECT id FROM custom_ticket_panels WHERE channel_id = $1) AND guild_id = $2::bigint',
          [channel_id, guildId]
        );
        await pool.query('DELETE FROM custom_ticket_panels WHERE channel_id = $1', [channel_id]);
      } else {
        return NextResponse.json({ error: 'panel_id is required' }, { status: 400 });
      }
      return NextResponse.json({ success: true });
    }
    else if (action === 'deploy') {
      // 保存済みパネルをBotに再送信させる
      const { panel_id } = body;
      if (!panel_id) {
        return NextResponse.json({ error: 'panel_id is required' }, { status: 400 });
      }
      await ensureTicketSchema(pool);
      const found = await pool.query(
        'SELECT channel_id FROM custom_ticket_panels WHERE id = $1 AND (guild_id = $2 OR guild_id IS NULL)',
        [panel_id, guildId]
      );
      if (found.rows.length === 0) {
        return NextResponse.json({ error: 'panel not found' }, { status: 404 });
      }
      await pool.query(
        `INSERT INTO panel_requests (guild_id, channel_id, panel_type, panel_id) VALUES ($1, $2, 'custom_ticket', $3)`,
        [guildId, found.rows[0].channel_id, panel_id]
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
