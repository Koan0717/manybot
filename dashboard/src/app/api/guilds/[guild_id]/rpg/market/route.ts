import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { itemDefMap } from '@/lib/rpg/inventory';
import { expireListings } from '@/lib/rpg/market';
import { ensureRpgSchema } from '@/lib/rpg/server';
import { listBans, listMarketLog, listStaffLog, recentListings } from '@/lib/rpg/staff';

export const dynamic = 'force-dynamic';

/** GET /api/guilds/[guild_id]/rpg/market  市場の出品・記録と、従業員・統括の操作の記録 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    await ensureRpgSchema(pool);
    await expireListings(pool, params.guild_id);
    const defs = await itemDefMap(pool, params.guild_id);
    const [listings, market_log, staff_log, bans] = await Promise.all([
      recentListings(pool, params.guild_id, defs, 200),
      listMarketLog(pool, params.guild_id, 200),
      listStaffLog(pool, params.guild_id, 200),
      listBans(pool, params.guild_id),
    ]);
    return NextResponse.json({ listings, market_log, staff_log, bans });
  } catch (error: any) {
    console.error('RPG market GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
