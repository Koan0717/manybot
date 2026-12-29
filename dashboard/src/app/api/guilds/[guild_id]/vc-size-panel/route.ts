import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import {
  buildVcPanelDiscordPayload,
  normalizeVcSizePanelConfig,
  validateVcSizePanelConfig,
  type VcSizePanelConfig,
} from '@/lib/vcSizePanel';

export const dynamic = 'force-dynamic';

const SETTING_KEY = 'VC_SIZE_PANEL_CONFIG';
const SNOWFLAKE_RE = /^\d{15,20}$/;

async function ensureTables(pool: any): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bot_settings (
      guild_id BIGINT,
      setting_key TEXT,
      setting_value TEXT,
      PRIMARY KEY (guild_id, setting_key)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS panel_requests (
      id SERIAL PRIMARY KEY,
      guild_id BIGINT,
      channel_id BIGINT,
      panel_type TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function readStoredConfig(pool: any, guildId: string): Promise<VcSizePanelConfig> {
  const res = await pool.query(
    'SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = $2',
    [guildId, SETTING_KEY]
  );
  let parsed: unknown = null;
  if (res.rows[0]?.setting_value) {
    try {
      parsed = JSON.parse(res.rows[0].setting_value);
    } catch {
      parsed = null;
    }
  }
  return normalizeVcSizePanelConfig(parsed);
}

async function upsertConfig(pool: any, guildId: string, configJson: string): Promise<number | null> {
  await pool.query(
    `INSERT INTO bot_settings (guild_id, setting_key, setting_value)
     VALUES ($1, $2, $3)
     ON CONFLICT (guild_id, setting_key) DO UPDATE SET setting_value = $3`,
    [guildId, SETTING_KEY, configJson]
  );
  const reqRes = await pool.query(
    'INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3) RETURNING id',
    [guildId, 0, 'reload_bot_settings']
  );
  return reqRes.rows[0]?.id ?? null;
}

async function fetchGuildChannelMeta(
  token: string,
  guildId: string,
  targetChannelId: string,
  fallbackType: unknown
): Promise<{ categoryNameMap: Record<string, string>; channelType: number }> {
  const categoryNameMap: Record<string, string> = {};
  let channelType = typeof fallbackType === 'number' ? fallbackType : 0;
  try {
    const chRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
      headers: { Authorization: `Bot ${token}` },
      cache: 'no-store',
    });
    if (chRes.ok) {
      const channels = await chRes.json();
      if (Array.isArray(channels)) {
        for (const ch of channels) {
          if (ch?.type === 4 && ch?.id && ch?.name) {
            categoryNameMap[String(ch.id)] = String(ch.name);
          }
          if (String(ch?.id) === targetChannelId && typeof ch?.type === 'number') {
            channelType = ch.type;
          }
        }
      }
    }
  } catch (e) {
    console.warn('[vc-size-panel] failed to fetch guild channels:', e);
  }
  return { categoryNameMap, channelType };
}

export async function GET(
  _request: Request,
  { params }: { params: { guild_id: string } }
) {
  const guildId = params.guild_id;
  try {
    const pool = await getPool(guildId);
    await ensureTables(pool);
    const config = await readStoredConfig(pool, guildId);
    return NextResponse.json({ config });
  } catch (error: any) {
    console.error('GET vc-size-panel error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: { guild_id: string } }
) {
  const guildId = params.guild_id;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'リクエスト内容が不正です' }, { status: 400 });
    }
    const action = body.action || 'save';
    const pool = await getPool(guildId);
    await ensureTables(pool);

    if (action === 'deploy_panel') {
      const rawChannelId =
        typeof body.channel_id === 'string' && body.channel_id.trim()
          ? body.channel_id.trim()
          : typeof body.config?.panel_channel_id === 'string'
            ? body.config.panel_channel_id.trim()
            : '';
      if (!SNOWFLAKE_RE.test(rawChannelId)) {
        return NextResponse.json({ error: '設置先チャンネルを正しく選択してください' }, { status: 400 });
      }
      const channelId = rawChannelId;

      let config: VcSizePanelConfig;
      if (body.config !== undefined) {
        config = normalizeVcSizePanelConfig({ ...body.config, panel_channel_id: channelId });
        const err = validateVcSizePanelConfig(config);
        if (err) {
          return NextResponse.json({ error: err }, { status: 400 });
        }
      } else {
        const stored = await readStoredConfig(pool, guildId);
        config = { ...stored, panel_channel_id: channelId };
      }

      const reloadRequestId = await upsertConfig(pool, guildId, JSON.stringify(config));
      const token = process.env.DISCORD_BOT_TOKEN || process.env.BOT_TOKEN;

      if (token) {
        const { categoryNameMap, channelType } = await fetchGuildChannelMeta(
          token,
          guildId,
          channelId,
          body.channel_type
        );

        const sendToDiscord = async (stripEmoji: boolean) => {
          const payload = buildVcPanelDiscordPayload(config, categoryNameMap, { stripEmoji });
          const isForum = channelType === 15;
          const url = isForum
            ? `https://discord.com/api/v10/channels/${channelId}/threads`
            : `https://discord.com/api/v10/channels/${channelId}/messages`;
          const postBody = isForum
            ? { name: config.panel_title.slice(0, 100), message: payload }
            : payload;
          return fetch(url, {
            method: 'POST',
            headers: {
              Authorization: `Bot ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(postBody),
          });
        };

        let discordRes = await sendToDiscord(false);
        let errText = '';
        if (!discordRes.ok) {
          errText = await discordRes.text().catch(() => '');
          if (discordRes.status === 400 && /emoji/i.test(errText)) {
            discordRes = await sendToDiscord(true);
            if (!discordRes.ok) {
              errText = await discordRes.text().catch(() => '');
            }
          }
        }

        if (!discordRes.ok) {
          if (discordRes.status === 403) {
            return NextResponse.json(
              {
                error:
                  'Botにこのチャンネルへメッセージを送信する権限（チャンネルを見る・メッセージ送信・埋め込みリンク）がありません。チャンネル権限を確認してください。',
              },
              { status: 400 }
            );
          }
          if (discordRes.status === 404) {
            return NextResponse.json(
              { error: '指定されたチャンネルが見つかりません。チャンネル一覧を再読み込みして選び直してください。' },
              { status: 400 }
            );
          }
          let errMsg = errText;
          try {
            const parsedErr = JSON.parse(errText);
            errMsg = parsedErr?.message || errText;
          } catch {}
          return NextResponse.json(
            { error: `Discordへのパネル送信に失敗しました (HTTP ${discordRes.status}): ${errMsg}` },
            { status: 400 }
          );
        }

        return NextResponse.json({
          success: true,
          config,
          deployed_directly: true,
          message: '設定を保存し、Discordへパネルを設置しました！',
          sync_request_id: reloadRequestId,
        });
      }

      const reqRes = await pool.query(
        'INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3) RETURNING id',
        [guildId, channelId, 'vc_size_panel']
      );
      const sync_request_id: number | null = reqRes.rows[0]?.id ?? reloadRequestId;
      return NextResponse.json({
        success: true,
        config,
        deployed_directly: false,
        message: '設定を保存し、Discordへのパネル設置をリクエストしました！数秒以内に送信されます。',
        sync_request_id,
      });
    }

    if (action === 'save') {
      const config = normalizeVcSizePanelConfig(body.config);
      const err = validateVcSizePanelConfig(config);
      if (err) {
        return NextResponse.json({ error: err }, { status: 400 });
      }
      const sync_request_id = await upsertConfig(pool, guildId, JSON.stringify(config));
      return NextResponse.json({ success: true, config, sync_request_id });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('POST vc-size-panel error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
