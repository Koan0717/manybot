import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireGuildMember } from '@/lib/memberAuth';
import { CasinoError, ensureCasinoTables, getBalance } from '@/lib/casino/db';
import { activePoker, pokerInfo, settleStalePoker } from '@/lib/casino/poker';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { canUseFeature, getMemberFlags } from '@/lib/webAccess';
import {
  BOARD_GAMES,
  BOARD_GAME_LABEL,
  createAiGame,
  createInvite,
  ensureBoardGameTable,
  expireGames,
  isBoardGame,
  listGames,
  loadBoardGameSettings,
  voicePeers,
} from '@/lib/boardgames/web';

export const dynamic = 'force-dynamic';

/**
 * GET  /api/member/guilds/[guild_id]/boardgames
 *   遊べるゲーム（Webアクティビティ設定でONのもの）と、自分の対局・届いた招待。
 * POST /api/member/guilds/[guild_id]/boardgames
 *   { action: 'ai', game, level, bet? }     AI対戦を始める
 *   { action: 'invite', game, opponent_id } メンバーに対局を申し込む
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    const [s, flags, casinoSettings] = await Promise.all([
      loadBoardGameSettings(pool, guildId),
      getMemberFlags(pool, guildId, member),
      loadCasinoSettings(pool, guildId),
      ensureBoardGameTable(pool),
      ensureCasinoTables(pool),
    ]);
    const allowed = canUseFeature(flags, 'games');
    const games = BOARD_GAMES.filter((g) => allowed && s.enabled[g]);
    const ctx = { pool, s: casinoSettings, guildId, userId: session.discord_id };
    await Promise.all([expireGames(pool, guildId), settleStalePoker(ctx)]);
    // アクティビティを通話で開いているときは、その通話にいる人（すぐ申し込めるように）
    const channelId = new URL(request.url).searchParams.get('channel_id');
    const [mine, activeP, peers, balance] = await Promise.all([
      listGames(pool, guildId, session.discord_id),
      activePoker(ctx),
      channelId ? voicePeers(pool, guildId, channelId, session.discord_id) : Promise.resolve([]),
      getBalance(pool, guildId, session.discord_id),
    ]);
    const pokerOn = allowed && s.pokerEnabled;
    // ゲームがOFFでも、始めてしまった対局は最後まで遊べるようにする
    if (!games.length && !pokerOn && !activeP && !mine.some((g) => g.status === 'active')) return NextResponse.json({ enabled: false });
    return NextResponse.json({
      enabled: true,
      currency_name: s.currencyName,
      games: games.map((g) => ({ key: g, label: BOARD_GAME_LABEL[g], bet_enabled: s.bet[g].enabled, ai_mult: s.bet[g].aiMult, ai_max_bet: s.bet[g].aiMaxBet })),
      mine,
      voice_peers: peers,
      poker:
        pokerOn || activeP
          ? { info: pokerInfo(ctx), active: activeP, balance }
          : null,
    });
  } catch (e) {
    console.error('boardgames list failed:', e);
    return NextResponse.json({ error: 'ゲームの情報を取得できませんでした' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  const body = await request.json().catch(() => null);
  try {
    const pool = await getPool(guildId);
    const [s, flags] = await Promise.all([
      loadBoardGameSettings(pool, guildId),
      getMemberFlags(pool, guildId, member),
      ensureBoardGameTable(pool),
    ]);
    const game = body?.game;
    if (!isBoardGame(game) || !s.enabled[game]) return NextResponse.json({ error: 'このゲームは現在Webでは遊べません' }, { status: 403 });
    if (!canUseFeature(flags, 'games')) {
      return NextResponse.json({ error: 'ゲームは現在利用できません' }, { status: 403 });
    }
    const view =
      body?.action === 'ai'
        ? await createAiGame(pool, s, guildId, session.discord_id, game, body?.level, body?.bet)
        : body?.action === 'invite'
          ? await createInvite(pool, s, guildId, session.discord_id, game, body?.opponent_id, body?.bet)
          : null;
    if (!view) return NextResponse.json({ error: '操作が不正です' }, { status: 400 });
    return NextResponse.json({ success: true, game: view });
  } catch (e: any) {
    if (e instanceof CasinoError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('boardgames create failed:', e);
    return NextResponse.json({ error: 'ゲームを始められませんでした' }, { status: 500 });
  }
}
