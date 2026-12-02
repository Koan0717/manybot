"""Bot アイコン画像の取得・変換と、サーバーごとのアイコン・ニックネームの反映。"""
import re
import discord


_GDRIVE_ID_PATTERNS = [
    re.compile(r"drive\.google\.com/file/d/([a-zA-Z0-9_-]+)"),
    re.compile(r"drive\.google\.com/open\?id=([a-zA-Z0-9_-]+)"),
    re.compile(r"drive\.google\.com/uc\?(?:export=[a-z]+&)?id=([a-zA-Z0-9_-]+)"),
    re.compile(r"[?&]id=([a-zA-Z0-9_-]+)"),
]


def normalize_image_url(url: str) -> str:
    """
    Googleドライブの共有リンク等、画像バイト列を直接返さない形式のURLを
    直接ダウンロード可能な形式に変換する。対応不可の場合はそのまま返す。
    """
    if not url:
        return url
    url = url.strip()

    if "drive.google.com" in url:
        file_id = None
        for pattern in _GDRIVE_ID_PATTERNS:
            m = pattern.search(url)
            if m:
                file_id = m.group(1)
                break
        if file_id:
            return f"https://drive.google.com/uc?export=download&id={file_id}"

    return url


async def _read_body_limited(resp, max_bytes: int):
    """
    レスポンス本文を最後まで読み込む。max_bytes を超えた場合はNoneを返す。
    ※ resp.content.read(n) は「最大n バイト」しか保証せず、最初に届いた一部だけを
      返すことがあるため（画像が途中で切れてアイコンが真っ暗になる原因）、必ずEOFまで読む。
    """
    chunks = []
    total = 0
    async for chunk in resp.content.iter_chunked(64 * 1024):
        total += len(chunk)
        if total > max_bytes:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


async def fetch_image_bytes(session, url: str, max_bytes: int = 10 * 1024 * 1024):
    """
    指定URLから画像バイト列を取得する。Googleドライブのウイルススキャン確認ページや
    HTMLページが返ってきた場合はNoneを返す。
    """
    if not url:
        return None
    normalized = normalize_image_url(url)

    try:
        async with session.get(normalized, allow_redirects=True) as resp:
            if resp.status != 200:
                return None
            content_type = resp.headers.get("Content-Type", "")
            data = await _read_body_limited(resp, max_bytes)

            if data is None:
                return None

            # Google Driveの大容量ファイル確認ページ(HTML)対策:
            # confirm/uuidトークンが必要な場合、再度リクエストする
            if "text/html" in content_type and "drive.google.com" in normalized:
                text = data.decode("utf-8", errors="ignore")
                m = re.search(r'name="confirm" value="([0-9A-Za-z_-]+)"', text) or re.search(r'confirm=([0-9A-Za-z_-]+)', text)
                m_uuid = re.search(r'name="uuid" value="([0-9A-Za-z_-]+)"', text)
                m_id = re.search(r'id=([a-zA-Z0-9_-]+)', normalized)
                if m and m_id:
                    confirm_url = f"https://drive.usercontent.google.com/download?export=download&id={m_id.group(1)}&confirm={m.group(1)}"
                    if m_uuid:
                        confirm_url += f"&uuid={m_uuid.group(1)}"
                    async with session.get(confirm_url, allow_redirects=True) as resp2:
                        if resp2.status != 200:
                            return None
                        data = await _read_body_limited(resp2, max_bytes)
                        if data is None:
                            return None
                        content_type = resp2.headers.get("Content-Type", "")

            if not content_type.startswith("image/"):
                # Content-Typeが取れない場合はマジックバイトで簡易判定
                if not (data[:8] == b'\x89PNG\r\n\x1a\n' or data[:3] == b'\xff\xd8\xff' or data[:6] in (b'GIF87a', b'GIF89a') or data[:4] == b'RIFF'):
                    return None

            return data
    except Exception as e:
        print(f"[fetch_image_bytes] Failed to fetch image from {url}: {e}")
        return None


def prepare_avatar_bytes(data: bytes, max_size: int = 1024):
    """
    取得した画像がアイコンとして使えるか(途中で切れていないか等)をPillowで検証し、
    Discordが確実に表示できるPNGに変換する。アニメーションGIF/WebPはそのまま返す。
    壊れた画像の場合はNoneを返す。
    """
    import io
    from PIL import Image, ImageOps

    try:
        with Image.open(io.BytesIO(data)) as img:
            if getattr(img, "is_animated", False):
                # 全フレームを読めるか確認だけして元データを使う
                for i in range(img.n_frames):
                    img.seek(i)
                    img.load()
                return data

            img.load()  # 途中で切れた画像はここで例外になる
            img = ImageOps.exif_transpose(img)
            # CMYK等はDiscord側で黒く表示されることがあるためRGB(A)に統一
            img = img.convert("RGBA" if ("A" in img.getbands() or "transparency" in img.info) else "RGB")
            img.thumbnail((max_size, max_size), Image.LANCZOS)

            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            return out.getvalue()
    except Exception as e:
        print(f"[prepare_avatar_bytes] Invalid image data: {e}")
        return None


async def _edit_guild_avatar(member: discord.Member, avatar_bytes: bytes | None) -> None:
    """Update the bot's avatar for this guild without changing its global avatar."""
    avatar = (
        discord.utils._bytes_to_base64_data(avatar_bytes)
        if avatar_bytes is not None
        else None
    )
    route = discord.http.Route(
        "PATCH",
        "/guilds/{guild_id}/members/@me",
        guild_id=member.guild.id,
    )
    updated_member = await member._state.http.request(
        route,
        json={"avatar": avatar},
        reason="Update bot's server-specific avatar",
    )
    if avatar is not None and not updated_member.get("avatar"):
        raise RuntimeError(
            "Discord did not save the server-specific avatar for this bot account."
        )


async def apply_bot_nicknames(bot):
    """
    bot.bot_settings から BOT_NICKNAME / BOT_ICON_URL を読み取り、
    各サーバーでのニックネームとサーバー別アイコン(Botのギルドアバター)を更新する。
    """
    if not hasattr(bot, 'bot_settings'):
        return

    if not hasattr(bot, '_bot_icon_applied_urls'):
        bot._bot_icon_applied_urls = {}  # {guild_id: last_applied_url}

    for guild in bot.guilds:
        settings = bot.bot_settings.get(guild.id, {})
        nick = settings.get("BOT_NICKNAME")

        if nick == "":
            nick = None  # 空文字の場合は元の名前に戻す

        # 現在のニックネームを取得（未設定の場合は None）
        current_nick = guild.me.nick

        # ニックネームが設定値と異なる場合のみ更新を試みる
        if current_nick != nick:
            try:
                await guild.me.edit(nick=nick)
            except Exception as e:
                print(f"[apply_bot_nicknames] Failed to edit nickname in {guild.name} ({guild.id}): {e}")

        # --- サーバー別Botアイコンの適用 ---
        icon_url = settings.get("BOT_ICON_URL") or None
        last_applied = bot._bot_icon_applied_urls.get(guild.id)

        if icon_url == last_applied:
            continue  # 前回と同じ設定なら何もしない（不要なAPI呼び出しを避ける）

        try:
            if not icon_url:
                # 空欄の場合はサーバー別アイコンを解除（グローバルアイコンに戻す）
                await _edit_guild_avatar(guild.me, None)
                bot._bot_icon_applied_urls[guild.id] = None
                print(f"[apply_bot_icons] Cleared guild icon in {guild.name} ({guild.id})")
            else:
                import aiohttp
                async with aiohttp.ClientSession() as session:
                    image_bytes = await fetch_image_bytes(session, icon_url)

                if image_bytes:
                    image_bytes = prepare_avatar_bytes(image_bytes)

                if not image_bytes:
                    print(f"[apply_bot_icons] Failed to fetch image for {guild.name} ({guild.id}): invalid URL or not an image")
                    continue

                await _edit_guild_avatar(guild.me, image_bytes)
                bot._bot_icon_applied_urls[guild.id] = icon_url
                print(f"[apply_bot_icons] Updated guild icon in {guild.name} ({guild.id})")
        except discord.HTTPException as e:
            print(f"[apply_bot_icons] Failed to edit icon in {guild.name} ({guild.id}): {e}")
        except Exception as e:
            print(f"[apply_bot_icons] Unexpected error in {guild.name} ({guild.id}): {e}")
