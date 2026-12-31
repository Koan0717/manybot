# アクティビティ音楽プレイヤー（Bot連携）実装計画

**Goal:** ダッシュボード「基本・評価設定」に「アクティビティ音楽再生可能者（メンバー＋ロール）」を追加し、許可された人だけ Discord アクティビティに「音楽」タブを表示して、Bot の VC 加入／退出および Apple Music・YouTube プレイリストの保存・再生をスクショ風の Apple Music 風 UI から操作できるようにする。

**Architecture:** 既存の Vercel（`dashboard/`）＋ VPS（`bot/`）＋ 共有 PostgreSQL（サーバー別専用 DB 対応）構成をそのまま使う（案A）。`music_state` / `music_commands` / `music_playlists` の 3 テーブルを初回利用時・起動時にギルド DB へ自動作成し、アクティビティの操作は Next.js API から `music_commands` へ投入、Bot 側 `cogs.music` が高速ポーリング（アクティブ時 0.4秒 / 待機時 1.5秒）で実行して `discord.py[voice]` + `yt-dlp` + `ffmpeg` で再生する。Discord Activity の CSP 対策として許可ドメイン限定のジャケット画像プロキシ API を設ける。

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Vitest, PostgreSQL (`pg` / `asyncpg`), Python 3.12, `discord.py[voice]>=2.7.0`, `yt-dlp`, `ffmpeg`, `pytest`.

**Spec:** `docs/superpowers/specs/2026-12-31-activity-music-player-design.md`

## Global Constraints

- ブランチ `feat/activity-music-player` で作業し、`main` に直接コミット・push しない。
- コミットメッセージは日本語で短く書く。push・PR 作成・マージの前にはユーザーに確認する。
- `ACTIVITY_MUSIC_ALLOWED_USER_IDS` と `ACTIVITY_MUSIC_ALLOWED_ROLE_IDS` が両方空／未設定の場合、誰も利用不可（安全側）。
- `dashboard/src/lib/roleSettings.ts`（`ROLE_SETTINGS`）には音楽許可ロールを追加しない。
- `bot/database/schema/__init__.py`（`STEPS`）には追加せず、遅延自動作成方式で `schema_snapshot.json` を維持する。
- `bot/bot.py` に `cogs.music` を追加し `bot/tests/extensions_snapshot.json` を更新する。
- サーバー別専用 DB 対応（Dashboard: `getPool(guildId)` / Bot: `database.get_pool(guild_id)`, `database.get_all_configured_pools()`）。
- 制限値: プレイリスト読み込み最大200曲 / 履歴直近50曲 / 保存プレイリスト個人・共有各50件 / 無人自動退出3分（180秒） / 戻る頭出し閾値3秒 / コマンド同期待機2.5秒（150ms間隔、超過時202） / 画像プロキシ最大2MB・`image/*`・HTTPS許可ホスト限定。

## Review Focus

1. 許可設定の反映ラグ（Botキャッシュ未更新時に DB から `bot_settings` を1回再読込して再判定）。
2. `vc.stop()` 時の二重曲送り（`_play_generation` で古い `after` コールバックを無視）。
3. 画像プロキシのオープンリダイレクト／SSRF（`redirect: 'manual'` かつリダイレクト先再検証・最大2ホップ）。
4. 許可リスト全員解除時の空配列保存と未設定拒否。
5. Apple Music HTML 構造差（`serialized-server-data` JSON と `application/ld+json` フォールバック）と不正 URL 拒否。

## Tasks

- **Task 0**: 環境準備・ブランチ作成・設計書／計画書コミット
- **Task 1**: Dashboard 共通ライブラリ (`dashboard/src/lib/music.ts`, `music.test.ts`)
- **Task 2**: 基本・評価設定画面 (`dashboard/src/app/dashboard/[guild_id]/page.tsx`, `page.test.tsx`)
- **Task 3**: メンバー向け音楽 API (`music/route.ts`, `music/command/route.ts`, `music/playlists/route.ts`, `route.test.ts`)
- **Task 4**: ジャケット画像プロキシ API (`music-artwork/route.ts`, `route.test.ts`)
- **Task 5**: アクティビティ音楽プレイヤー UI (`MusicPlayer.tsx`, `member/[guild_id]/page.tsx`, テスト)
- **Task 6**: Bot 側音楽コア (`bot/requirements.txt`, `extractors.py`, `player.py`, `test_music.py`)
- **Task 7**: Bot 側 DB ストア・権限チェック・`cogs.music` Cog 統合・ドキュメント更新
- **Task 8**: 全体検証（Bot pytest / extensions snapshot / Dashboard vitest / Dashboard build / git status）とユーザー確認
