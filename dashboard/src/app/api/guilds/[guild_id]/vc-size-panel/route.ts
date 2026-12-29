import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { normalizeVcSizePanelConfig, validateVcSizePanelConfig } from '@/lib/vcSizePanel';

export const dynamic = 'force-dynamic';

const SETTING_KEY = 'VC_SIZE_PANEL_CONFIG';
const SNOWFLAKE_RE = /^\d{15,20}$/;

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

export async function GET(
  _request: Request,
  { params }: { params: { guild_id: string } }
) {
  const guildId = params.guild_id;
  try {
    const pool = await getPool(guildId);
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
    return NextResponse.json({ config: normalizeVcSizePanelConfig(parsed) });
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

    if (action === 'deploy_panel') {
      const channelId = typeof body.channel_id === 'string' ? body.channel_id.trim() : '';
      if (!SNOWFLAKE_RE.test(channelId)) {
        return NextResponse.json({ error: '設置先チャンネルを正しく選択してください' }, { status: 400 });
      }
      let config = null;
      if (body.config !== undefined) {
        config = normalizeVcSizePanelConfig(body.config);
        const err = validateVcSizePanelConfig(config);
        if (err) {
          return NextResponse.json({ error: err }, { status: 400 });
        }
        await upsertConfig(pool, guildId, JSON.stringify(config));
      }
      const reqRes = await pool.query(
        'INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3) RETURNING id',
        [guildId, channelId, 'vc_size_panel']
      );
      const sync_request_id: number | null = reqRes.rows[0]?.id ?? null;
      return NextResponse.json({ success: true, config, sync_request_id });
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
