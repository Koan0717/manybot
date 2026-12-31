# アクティビティ音楽プレイヤー（Bot連携）設計書

- **日付**: 2026-12-31
- **対象**: `dashboard/`（Next.js）＋ `bot/`（discord.py）
- **採用アプローチ**: **案A**（共有 PostgreSQL 連携 ＋ Bot 内直接再生）

## 1. ねらい
- サーバーのイベント時に、BGM係（特定の個人）やイベント運営（ロール持ち）だけが Discord アクティビティ内から手早く Bot で音楽を流せるようにする。
- 自分がよく使うプレイリストやイベント共用のプレイリストを保存しておき、ワンタップですぐ再生開始できるようにする。
- 添付スクショ（Apple Music 再生画面）に近い見た目・操作感で、スマホからでも直感的に操作できるようにする。

## 2. 目標 / 今回作らないこと / 絶対に避けること

**目標**
1. 管理ダッシュボード「基本・評価設定」（`dashboard/src/app/dashboard/[guild_id]/page.tsx`）に **「アクティビティ音楽再生可能者」** を追加し、**メンバー指定（複数）** と **ロール指定（複数）** の両方を設定できる。
2. 設定に当てはまる人だけに、アクティビティ（メンバー画面 `dashboard/src/app/member/[guild_id]/page.tsx`）へ **「音楽」タブ** を表示する。対象外にはタブを出さず API もすべて拒否する。
3. 操作者が **「Bot加入」ボタン** を押すと Bot が VC に参加し、アクティビティからそのまま操作・退出できる。
4. **YouTube**（単曲・プレイリスト・YouTube Music）と **Apple Music**（共有／公開された曲・アルバム・プレイリスト）の URL を読み込んで再生できる。
5. プレイリストを **「マイリスト（自分用）」** と **「サーバー共有（イベント運営用）」** に保存でき、ワンタップで再生できる。
6. スクショ準拠の操作 UI（現在再生中の曲＋お気に入り保存、シャッフル・リピート・自動再生(∞)・停止、「再生を続ける」キュー一覧と並べ替え／削除／タップ再生、シークバー、前へ／再生・一時停止／次へ、音量スライダー）を提供する。

**今回作らないこと**
- 非公開の個人 Apple Music / YouTube プレイリストの OAuth 連携読み込み（公開／共有 URL のみ対象）。
- 歌詞表示・AirPlay 出力切り替え・クロスフェード。
- 1サーバー内での複数 VC 同時再生（Discord Bot の仕様上 1サーバー 1VC）。
- 許可対象外メンバー向けの閲覧専用画面、Discord スラッシュコマンドでの音楽操作。

**絶対に避けること（品質条件）**
- 許可リスト外メンバーにタブが表示される、または API 経由で操作できること。
- 未設定（空）の状態で全員が使えること（未設定時は誰も使えない＝安全側）。
- Discord アクティビティ（`*.discordsays.com`）の CSP 制限でジャケット画像が表示されないこと。
- サーバー専用 DB（`guild_databases`）を使うサーバーでマスター DB に混在すること。
- URL 読み込みや画像プロキシで SSRF（許可外ホストへのアクセス）ができること。
- 既存の「サーバー作成（`server-build`）」の自動ロール作成項目に音楽許可ロールが混ざること。
- 既存の Bot スナップショットテスト（`test_schema.py`, `test_extensions.py`, `test_api_surface.py`）やダッシュボードテストが壊れること。

## 3. 前提と制約
- **構成**: 既存の Vercel（`dashboard/`）＋ VPS（`bot/`, pm2）＋ 共有 PostgreSQL（サーバー別専用 DB 対応）をそのまま使用。ポート開放・HTTPS化・Lavalink 追加は不要。
- **Apple Music**: 音源の DRM 制限により、共有 URL から曲名・アーティスト・ジャケット・再生時間一覧を取得し、再生時に Bot が YouTube から一致音源を自動検索して VC へ流す。次の1曲は再生中に先読み解決して曲間の待ち時間を抑える。
- **VPS 側要件**: `bot/requirements.txt` に `discord.py[voice]>=2.7.0`（PyNaCl / davey 含む）と `yt-dlp` を追加し、VPS に `ffmpeg` を導入する前提。YouTube の IP 制限対策として任意環境変数 `MUSIC_YTDLP_COOKIES`（`cookies.txt` パス）にも対応。
- **DB**: 既存のスキーマスナップショット（`schema_snapshot.json`）を壊さないよう、各ギルドの DB へ初回利用時・起動時に `CREATE TABLE IF NOT EXISTS` で自動作成する。
- **PgBouncer 互換**: Supabase トランザクションプーラー（`statement_cache_size=0`）環境でも確実に動くよう、`LISTEN/NOTIFY` ではなく `music_commands` の高速ポーリングを採用。

## 4. 検討したアプローチと選択
| 案 | 概要 | トレードオフ | 判断 |
|---|---|---|---|
| **案A: 共有 PostgreSQL 連携 + Bot 内直接再生** | `music_commands`/`music_state` テーブル経由で Bot (`cogs.music`) が高速ポーリングし `discord.py[voice]` + `yt-dlp` + `ffmpeg` で再生 | 最大 0.5〜1秒の操作ラグがあるが、追加インフラ・ポート公開・Java常駐不要で既存 VPS+BDS 構成に最適 | **採用** |
| 案B: Bot に直接 HTTP/WS API 公開 | Vercel/クライアントから VPS へ直接通信 | 低遅延だが VPS の HTTPS 化・ファイアウォール等の運用負担増 | 不採用 |
| 案C: Lavalink 外部音声サーバー | VPS に Java + Lavalink (+ LavaSrc) を追加常駐 | 高機能だが Java +200〜400MB のメモリ消費があり BDS 同居 VPS に重い | 不採用 |

## 5. 詳細設計

### 5.1 基本・評価設定（権限管理）
- `dashboard/src/app/dashboard/[guild_id]/page.tsx` に専用カード **「アクティビティ音楽再生可能者」** を追加（`dashboard/src/lib/roleSettings.ts` の `ROLE_SETTINGS` には入れないため「サーバー作成」へ影響しない）。
- 既存の `bot_settings` テーブルへ以下 2 キーを保存し、既存の「設定を保存する」ボタンで一括保存＋`reload_bot_settings` 同期する：
  - `ACTIVITY_MUSIC_ALLOWED_USER_IDS`: メンバーID配列（既存の `MemberSelect` を利用）
  - `ACTIVITY_MUSIC_ALLOWED_ROLE_IDS`: ロールID配列（既存の `RoleSelect` を利用）
- Dashboard API（`lib/music.ts`）と Bot（`cogs/music/access.py`）の両方で、メンバー指定またはロール指定のどちらかに一致するかを検証（両方空なら不許可）。

### 5.2 データベーステーブル（ギルド別 DB に対応）
- **`music_state`**（`guild_id BIGINT PRIMARY KEY`）:
  - `connected BOOLEAN NOT NULL DEFAULT FALSE`, `channel_id BIGINT`, `channel_name TEXT`
  - `status TEXT NOT NULL DEFAULT 'idle'`（`idle` | `loading` | `playing` | `paused` | `error`）
  - `current_track JSONB`（`{ id, title, artist, duration, artwork_url, source, source_url, youtube_id, orig_index, requested_by }`）
  - `queue JSONB NOT NULL DEFAULT '[]'`, `history JSONB NOT NULL DEFAULT '[]'`（最大50曲）
  - `playlist_name TEXT`, `playlist_url TEXT`
  - `position_sec DOUBLE PRECISION NOT NULL DEFAULT 0`, `position_updated_at TIMESTAMPTZ`
  - `volume INTEGER NOT NULL DEFAULT 50`（0〜100）
  - `shuffle BOOLEAN NOT NULL DEFAULT FALSE`
  - `repeat_mode TEXT NOT NULL DEFAULT 'off'`（`off` | `all` | `one`）
  - `autoplay BOOLEAN NOT NULL DEFAULT FALSE`
  - `last_error TEXT`, `last_error_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **`music_commands`**（`id BIGSERIAL PRIMARY KEY`）:
  - `guild_id BIGINT NOT NULL`, `user_id BIGINT NOT NULL`, `action TEXT NOT NULL`, `payload JSONB NOT NULL DEFAULT '{}'`
  - `status TEXT NOT NULL DEFAULT 'pending'`（`pending` | `processing` | `done` | `error`）
  - `result JSONB`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `processed_at TIMESTAMPTZ`
  - 部分インデックス: `(status, created_at) WHERE status = 'pending'`
- **`music_playlists`**（`id BIGSERIAL PRIMARY KEY`）:
  - `guild_id BIGINT NOT NULL`, `owner_user_id BIGINT NOT NULL`, `scope TEXT NOT NULL DEFAULT 'personal'`（`personal` | `guild`）
  - `name TEXT NOT NULL`, `url TEXT NOT NULL`, `source TEXT NOT NULL`（`youtube` | `apple_music`）
  - `artwork_url TEXT`, `track_count INTEGER`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`

### 5.3 Bot 側（`bot/cogs/music/`）
- `bot/bot.py` に `cogs.music` を登録（`bot/tests/extensions_snapshot.json` も更新）。
- **高速ポーリング**: 接続中・または直近60秒以内に操作があれば **0.4秒間隔**、完全待機中は **1.5秒前後** で全設定済み DB プールから `pending` コマンドを処理。1時間経過した処理済み行は定期削除。起動時は古い `connected=TRUE` をリセット。
- **VC 参加・離脱・自動退出**:
  - `join`: 操作者が今入っている VC を優先（なければアクティビティ起動元 VC）。未参加なら案内エラー。別 VC で接続中なら移動確認フラグ（`needs_move_confirm: true`）を返し、確認後のみ移動。ステージチャンネルでは発言抑制解除を試行。Bot が管理者に切断／移動された場合も `on_voice_state_update` で即座に状態同期。
  - VC に人間が 0人になって **3分（180秒）経過** で自動退出。
- **再生エンジン**:
  - `yt-dlp`（`extract_flat="in_playlist"`, 最大200曲）で YouTube 抽出、`music.apple.com` ページ解析（`serialized-server-data` JSON パース → JSON-LD / iTunes Lookup API フォールバック、最大200曲）で Apple Music 抽出。
  - `discord.FFmpegPCMAudio` ＋ `discord.PCMVolumeTransformer` により、音量変更は音切れなしで即時反映、シークは `-ss` 指定で再開。
  - `prev` は再生 3秒超なら頭出し、3秒以下なら前の曲へ戻る。`shuffle` OFF 時は元の曲順（`orig_index`）へ戻す。`autoplay` ON でキュー末尾到達時は YouTube Mix（`RD{video_id}`）から関連曲を自動追加。

### 5.4 ダッシュボード API・アクティビティ UI
- **API（`/api/member/guilds/[guild_id]/music*`）**:
  - `GET /music`: 権限外なら `{ allowed: false }`（タブ非表示）、権限ありなら最新状態・保存リスト・Bot 稼働状態（`bot_heartbeat` 参照）を返却。
  - `POST /music/command`: 権限チェック後コマンド投入し、最大 2.5秒完了待ち（150ms 間隔）して更新後の状態をそのまま返却（超過時は `202` `pending: true`）。
  - `GET / POST / DELETE /music/playlists`: マイリスト／サーバー共有リストの取得・保存・削除（各上限50件）。
  - `GET /api/member/music-artwork?url=...`: Discord Activity の CSP 対策用画像プロキシ（YouTube / Apple Music 公式画像 CDN の HTTPS のみ厳格許可・リダイレクト再検証・`image/*` 最大 2MB）。
- **UI（`dashboard/src/app/member/[guild_id]/MusicPlayer.tsx`）**:
  - 添付スクショ風の深紫グラデーション背景・ガラス調ピルボタン・現在再生中カード・4連トグル（シャッフル／リピート／自動再生／停止）・「再生を続ける」キュー一覧（タップ再生・上下並べ替え・削除）・滑らかに進むシークバー（250ms 補間）・大型再生ボタン・音量スライダー。
  - 上部に接続中 VC 表示と **「Bot加入」／「退出」** ボタン、URL 読み込み（今すぐ再生／キュー追加／保存）と保存済みプレイリスト選択ドロワーを配置。
  - 音楽タブ表示中かつ可視状態のとき 2秒間隔で状態ポーリング。

## 6. 確定した仕様判断
1. **未設定時の扱い**: 許可メンバーも許可ロールも空のときは **誰も音楽タブを使えない**（誤公開防止）。
2. **保存プレイリストの範囲**: **マイリスト（自分用）** と **サーバー共有（イベント運営用）** の両対応（各最大50件）。
3. **1回の読み込み上限**: プレイリスト 1回あたり **最大200曲**（応答速度とメモリ保護のため）。
4. **別 VC 接続中の「Bot加入」**: 確認ダイアログを出してから移動（イベント中に別通話から誤って奪わないため）。
5. **無人自動退出**: VC に誰もいなくなってから **3分後** に自動退出。
6. **「戻る（⏮）」の挙動**: 再生 3秒を超えていれば曲頭に戻り、3秒以下なら前の曲に戻る。
