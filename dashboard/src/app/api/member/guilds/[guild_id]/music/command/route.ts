import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import {
  canUseActivityMusic,
  ensureMusicSchema,
  rowToMusicState,
  validateCommandInput,
} from '@/lib/music';

export const dynamic = 'force-dynamic';

const WAIT_TIMEOUT_MS = 2500;
const POLL_INTERVAL_MS = 150;

type Ctx = { params: { guild_id: string } };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function POST(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    const allowed = await canUseActivityMusic(pool, guildId, member);
    if (!allowed) {
      return jsonError('音楽プレイヤーを操作する権限がありません', 403);
    }

    const body = await request.json().catch(() => ({}));
    const checked = validateCommandInput(body?.action, body?.payload);
    if (!checked.ok) {
      return jsonError(checked.error, 400);
    }

    await ensureMusicSchema(pool);
    const insertRes = await pool.query(
      `INSERT INTO music_commands (guild_id, user_id, action, payload, status)
       VALUES ($1, $2, $3, $4::jsonb, 'pending')
       RETURNING id`,
      [guildId, session.discord_id, checked.action, JSON.stringify(checked.payload)]
    );
    const commandId = insertRes.rows[0]?.id;

    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    let cmdRow: { status: string; result: any } | null = null;
    while (Date.now() <= deadline) {
      const checkRes = await pool.query(
        'SELECT status, result FROM music_commands WHERE id = $1 AND guild_id = $2',
        [commandId, guildId]
      );
      const row = checkRes.rows[0];
      if (row && (row.status === 'done' || row.status === 'error')) {
        cmdRow = row;
        break;
      }
      if (Date.now() + POLL_INTERVAL_MS > deadline) break;
      await sleep(POLL_INTERVAL_MS);
    }

    const stateRes = await pool.query('SELECT * FROM music_state WHERE guild_id = $1', [guildId]);
    const state = rowToMusicState(stateRes.rows[0] ?? null);
    const serverTime = new Date().toISOString();

    if (!cmdRow) {
      return NextResponse.json(
        { ok: true, pending: true, command_id: String(commandId), result: null, state, server_time: serverTime },
        { status: 202 }
      );
    }

    const resultObj =
      cmdRow.result && typeof cmdRow.result === 'string'
        ? (() => {
            try {
              return JSON.parse(cmdRow.result);
            } catch {
              return null;
            }
          })()
        : cmdRow.result ?? null;

    if (cmdRow.status === 'error') {
      return NextResponse.json({
        ok: false,
        pending: false,
        command_id: String(commandId),
        error: resultObj?.error ?? '操作に失敗しました',
        result: resultObj,
        state,
        server_time: serverTime,
      });
    }

    return NextResponse.json({
      ok: true,
      pending: false,
      command_id: String(commandId),
      result: resultObj,
      state,
      server_time: serverTime,
    });
  } catch (e) {
    console.error('Member music command POST error:', e);
    return jsonError('操作コマンドの送信に失敗しました', 500);
  }
}
