"""テキスト・VC のランク（XP・レベル）の加算・リセット・ランキング。"""
import json
from .core import get_pool
from .users import get_user

RPG_MAX_LEVEL = 200


def _rpg_exp_to_next(lv: int) -> int:
    return int(12 * (lv ** 1.85))


async def _sync_vc_to_rpg(conn, guild_id: int, user_id: int, vc_amount: int, new_vc_lv: int) -> int:
    """RPG設定に応じてVC経験値をRPGへ付与し、必要なら高い方でレベルを同期する。"""
    try:
        srow = await conn.fetchrow('SELECT data FROM rpg_settings WHERE guild_id = $1', guild_id)
        if not srow or not srow[0]:
            return new_vc_lv
        settings = json.loads(srow[0]) if isinstance(srow[0], str) else dict(srow[0])
        sync_level = bool(settings.get('sync_vc_rpg_level', False))
        exp_enabled = bool(settings.get('vc_exp_to_rpg_enabled', False))
        if not sync_level and not exp_enabled:
            return new_vc_lv
        pct = int(settings.get('vc_exp_to_rpg_pct', 100) or 100)
        pct = max(1, min(1000, pct))

        prow = await conn.fetchrow('SELECT data, level FROM rpg_saves WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)
        if not prow or not prow[0]:
            return new_vc_lv
        save = json.loads(prow[0]) if isinstance(prow[0], str) else dict(prow[0])
        rpg_lv = max(1, int(prow[1] or save.get('lv', 1) or 1))
        rpg_exp = max(0, int(save.get('exp', 0) or 0))
        changed = False

        if exp_enabled and vc_amount > 0:
            gain = max(0, int(vc_amount * pct / 100))
            if gain > 0:
                rpg_exp += gain
                while rpg_lv < RPG_MAX_LEVEL and rpg_exp >= _rpg_exp_to_next(rpg_lv):
                    rpg_exp -= _rpg_exp_to_next(rpg_lv)
                    rpg_lv += 1
                if rpg_lv >= RPG_MAX_LEVEL:
                    rpg_exp = 0
                changed = True

        target_vc_lv = new_vc_lv
        if sync_level:
            higher = max(new_vc_lv, rpg_lv)
            if higher > rpg_lv:
                rpg_lv = higher
                changed = True
            target_vc_lv = higher

        if changed:
            save['lv'] = rpg_lv
            save['exp'] = rpg_exp
            await conn.execute(
                'UPDATE rpg_saves SET data = $3::jsonb, level = $4, updated_at = NOW() WHERE guild_id = $1 AND user_id = $2',
                guild_id, user_id, json.dumps(save, ensure_ascii=False), rpg_lv,
            )
        return target_vc_lv
    except Exception:
        return new_vc_lv


def get_next_level_xp(level: int) -> int:

    return int(100 * (level ** 1.2) + 100)


async def add_xp(guild_id: int, user_id: int, amount: int, mode: str):

    await get_user(guild_id, user_id)

    field_xp = "tc_xp" if mode == "tc" else "vc_xp"

    field_lv = "tc_level" if mode == "tc" else "vc_level"

    
    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow(f'SELECT {field_xp}, {field_lv} FROM users WHERE guild_id = $1 AND user_id = $2', guild_id, user_id)

        current_xp, current_lv = row[0], row[1]

        new_xp = current_xp + amount

        new_lv = current_lv

        leveled_up = False

        while True:

            needed = get_next_level_xp(new_lv)

            if new_xp >= needed:

                new_xp -= needed

                new_lv += 1

                leveled_up = True

            else:

                break

        if mode == "vc":
            synced_lv = await _sync_vc_to_rpg(conn, guild_id, user_id, amount, new_lv)
            if synced_lv > new_lv:
                new_lv = synced_lv
                leveled_up = True

        await conn.execute(f'UPDATE users SET {field_xp} = $1, {field_lv} = $2 WHERE guild_id = $3 AND user_id = $4', new_xp, new_lv, guild_id, user_id)

        return new_lv if leveled_up else None


async def reset_user_rank(guild_id: int, user_id: int):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            UPDATE users 

            SET tc_xp = 0, tc_level = 1, vc_xp = 0, vc_level = 1 

            WHERE guild_id = $1 AND user_id = $2

        ''', guild_id, user_id)


async def get_ranking(guild_id: int, mode: str, limit: int = 10, offset: int = 0):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        if mode == "tc":

            rows = await conn.fetch('''

                SELECT user_id, tc_level as level, tc_xp as xp

                FROM users WHERE guild_id = $1

                ORDER BY tc_level DESC, tc_xp DESC

                LIMIT $2 OFFSET $3

            ''', guild_id, limit, offset)

        else:

            rows = await conn.fetch('''

                SELECT user_id, vc_level as level, vc_xp as xp

                FROM users WHERE guild_id = $1

                ORDER BY vc_level DESC, vc_xp DESC

                LIMIT $2 OFFSET $3

            ''', guild_id, limit, offset)

        return [dict(r) for r in rows]
