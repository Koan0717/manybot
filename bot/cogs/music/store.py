"""アクティビティ音楽プレイヤーの PostgreSQL 永続化とコマンドキュー（ギルド専用DB対応）。"""
from __future__ import annotations

import json
from typing import Any

import asyncpg

import database

_ensured_pools: set[int] = set()

SCHEMA_SQL = (
    """
    CREATE TABLE IF NOT EXISTS music_state (
        guild_id BIGINT PRIMARY KEY,
        connected BOOLEAN NOT NULL DEFAULT FALSE,
        channel_id BIGINT,
        channel_name TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        current_track JSONB,
        queue JSONB NOT NULL DEFAULT '[]',
        history JSONB NOT NULL DEFAULT '[]',
        playlist_name TEXT,
        playlist_url TEXT,
        position_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
        position_updated_at TIMESTAMPTZ,
        volume INTEGER NOT NULL DEFAULT 50,
        shuffle BOOLEAN NOT NULL DEFAULT FALSE,
        repeat_mode TEXT NOT NULL DEFAULT 'off',
        autoplay BOOLEAN NOT NULL DEFAULT FALSE,
        last_error TEXT,
        last_error_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS music_commands (
        id BIGSERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        user_id BIGINT NOT NULL,
        action TEXT NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        result JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS music_commands_pending_idx
        ON music_commands (status, created_at)
        WHERE status = 'pending'
    """,
    """
    CREATE TABLE IF NOT EXISTS music_playlists (
        id BIGSERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        owner_user_id BIGINT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'personal',
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        source TEXT NOT NULL,
        artwork_url TEXT,
        track_count INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS music_playlists_guild_scope_idx
        ON music_playlists (guild_id, scope, owner_user_id)
    """,
)


async def ensure_schema_on_pool(pool) -> None:
    if id(pool) in _ensured_pools:
        return
    async with pool.acquire() as conn:
        for sql in SCHEMA_SQL:
            await conn.execute(sql)
    _ensured_pools.add(id(pool))


async def ensure_schema(guild_id: int):
    pool = await database.get_pool(guild_id)
    await ensure_schema_on_pool(pool)
    return pool


async def reset_stale_states(pool, guild_ids: list[int]) -> None:
    if not guild_ids:
        return
    await ensure_schema_on_pool(pool)
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE music_state
               SET connected = FALSE,
                   channel_id = NULL,
                   channel_name = NULL,
                   status = 'idle',
                   current_track = NULL,
                   queue = '[]'::jsonb,
                   playlist_name = NULL,
                   playlist_url = NULL,
                   position_sec = 0,
                   position_updated_at = NULL,
                   updated_at = NOW()
             WHERE guild_id = ANY($1::bigint[]) AND (connected = TRUE OR status IN ('loading', 'playing', 'paused'))
            """,
            guild_ids,
        )


async def save_state(guild_id: int, state: dict[str, Any]) -> None:
    pool = await ensure_schema(guild_id)
    current_json = json.dumps(state.get("current_track"), ensure_ascii=False) if state.get("current_track") is not None else None
    queue_json = json.dumps(state.get("queue") or [], ensure_ascii=False)
    history_json = json.dumps(state.get("history") or [], ensure_ascii=False)
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO music_state (
                guild_id, connected, channel_id, channel_name, status,
                current_track, queue, history, playlist_name, playlist_url,
                position_sec, position_updated_at, volume, shuffle, repeat_mode,
                autoplay, last_error, last_error_at, updated_at
            ) VALUES (
                $1, $2, $3, $4, $5,
                $6::jsonb, $7::jsonb, $8::jsonb, $9, $10,
                $11, $12, $13, $14, $15,
                $16, $17, $18, NOW()
            )
            ON CONFLICT (guild_id) DO UPDATE SET
                connected = EXCLUDED.connected,
                channel_id = EXCLUDED.channel_id,
                channel_name = EXCLUDED.channel_name,
                status = EXCLUDED.status,
                current_track = EXCLUDED.current_track,
                queue = EXCLUDED.queue,
                history = EXCLUDED.history,
                playlist_name = EXCLUDED.playlist_name,
                playlist_url = EXCLUDED.playlist_url,
                position_sec = EXCLUDED.position_sec,
                position_updated_at = EXCLUDED.position_updated_at,
                volume = EXCLUDED.volume,
                shuffle = EXCLUDED.shuffle,
                repeat_mode = EXCLUDED.repeat_mode,
                autoplay = EXCLUDED.autoplay,
                last_error = EXCLUDED.last_error,
                last_error_at = EXCLUDED.last_error_at,
                updated_at = NOW()
            """,
            guild_id,
            bool(state.get("connected")),
            state.get("channel_id"),
            state.get("channel_name"),
            str(state.get("status") or "idle"),
            current_json,
            queue_json,
            history_json,
            state.get("playlist_name"),
            state.get("playlist_url"),
            float(state.get("position_sec") or 0.0),
            state.get("position_updated_at"),
            int(state.get("volume") if state.get("volume") is not None else 50),
            bool(state.get("shuffle")),
            str(state.get("repeat_mode") or "off"),
            bool(state.get("autoplay")),
            state.get("last_error"),
            state.get("last_error_at"),
        )


async def claim_pending_commands(pool, guild_ids: list[int], limit: int = 5) -> list[dict[str, Any]]:
    if not guild_ids:
        return []
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                UPDATE music_commands
                   SET status = 'processing'
                 WHERE id IN (
                     SELECT id FROM music_commands
                      WHERE status = 'pending' AND guild_id = ANY($1::bigint[])
                      ORDER BY created_at ASC, id ASC
                      LIMIT $2
                      FOR UPDATE SKIP LOCKED
                 )
                RETURNING id, guild_id, user_id, action, payload
                """,
                guild_ids,
                limit,
            )
    except asyncpg.exceptions.UndefinedTableError:
        _ensured_pools.discard(id(pool))
        await ensure_schema_on_pool(pool)
        return []

    out: list[dict[str, Any]] = []
    for r in rows:
        payload = r["payload"]
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except Exception:
                payload = {}
        elif not isinstance(payload, dict):
            payload = {}
        out.append(
            {
                "id": int(r["id"]),
                "guild_id": int(r["guild_id"]),
                "user_id": int(r["user_id"]),
                "action": str(r["action"]),
                "payload": payload,
            }
        )
    out.sort(key=lambda c: c["id"])
    return out


async def finish_command(guild_id: int, command_id: int, status: str, result: dict[str, Any] | None = None) -> None:
    pool = await ensure_schema(guild_id)
    result_json = json.dumps(result, ensure_ascii=False) if result is not None else None
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE music_commands
               SET status = $2,
                   result = $3::jsonb,
                   processed_at = NOW()
             WHERE id = $1 AND guild_id = $4
            """,
            command_id,
            status,
            result_json,
            guild_id,
        )


async def cleanup_old_commands(pool, older_than_minutes: int = 60) -> None:
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                """
                DELETE FROM music_commands
                 WHERE status IN ('done', 'error')
                   AND processed_at < NOW() - ($1::text || ' minutes')::interval
                """,
                str(older_than_minutes),
            )
    except asyncpg.exceptions.UndefinedTableError:
        await ensure_schema_on_pool(pool)
