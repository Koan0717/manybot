# RPG 段階2: 持ち物・運営ショップ・イベント報酬 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** サーバー側に保存される持ち物（武器・防具・素材・称号）を作り、運営ショップで鯖内通貨で買え、運営がイベントごとに決めた報酬を達成者に直接配れるようにする。

**Architecture:** 品物の定義・ランク判定・装備の上乗せ計算は純粋な関数（`lib/rpg/items.ts`）。DB 処理は `lib/rpg/inventory.ts`（持ち物・装備・ショップ）と `lib/rpg/events.ts`（イベント報酬）に分け、`server.ts` の `ensureRpgSchema` からテーブルを作る。お金と品物が動く処理はすべて `withTransaction`。ゲーム（`engine.ts`）・メンバー画面・ダッシュボードは API 経由で使う。イベント報酬の DM は、既存のダッシュボード→Bot の依頼（`panel_requests`、`channel_id = 0`）で Bot に伝える。

**Tech Stack:** Next.js 14, TypeScript, pg, vitest / discord.py, pytest。

**Spec:** `docs/superpowers/specs/2026-12-03-rpg-server-integration-design.md`（6.2, 6.2.1 の装備部分, 6.6, 6.7）

## Global Constraints

- コメント・画面の文言は日本語、やさしい言葉。整形: `npx prettier --single-quote --print-width 160 --trailing-comma es5 --object-wrap collapse --write <files>`。
- テスト: `cd dashboard && npx vitest run src/lib/rpg`、全体 `npx vitest run`、型 `npx tsc --noEmit -p .`。Bot: `cd bot && python -m pytest -q tests/<file>`。
- コミット前に `git checkout next-env.d.ts`。コミット末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_01CFGvrTe5mP3XAdnxKwKhMp`。
- 通貨は `users.balance`。減らすときは `UPDATE users SET balance = balance - $1 WHERE guild_id=$2 AND user_id=$3 AND balance >= $1 RETURNING balance`、0行なら「通貨が足りません」で全部取り消し。
- 品物 ID は `/^[a-z0-9_]{1,30}$/`。品物の種類は `weapon | armor | material | title`（魔導書 `tome` は段階3）。
- ランクは「なし < 新人 < サブ < メイン」。判定は既存の `loadRoleKinds`（`lib/memberRoles.ts`：`NEW_MEMBER_ROLE_IDS` / `SUB_MEMBER_ROLE_IDS` / `MAIN_MEMBER_ROLE_IDS`）。評価落ち・違反者ロールを持つ人は「なし」。
- サーバー装備はストーリーの装備に**足し算**で上乗せし、敵の強さ（`enemyScales`）にも VC ポイントと合わせて反映する（spec 6.2）。
- 既存の節目の報酬・セーブ・段階1の VC ポイントを壊さない。

## Review Focus

1. 同じ品物を2つのタブから同時に買う／在庫1を2人が同時に買う → 在庫はマイナスにならず、払った人だけが受け取る。（Task 3）
2. 同じイベント報酬を2回受け取ろうとする（2タブ・連打）→ 1回だけ。（Task 4）
3. 持っていない・他人の持ち物 ID を装備しようとする、ランクが足りない品物を装備しようとする → 断る。（Task 2）
4. 運営が品物を非表示（削除）にした後も、持っている人の持ち物・装備は残り、表示が壊れない。（Task 2）
5. 報酬に存在しない品物や負の数・巨大な数が入る → 保存時に断る。（Task 1）

---

### Task 1: 品物・ランク・報酬の純粋な関数

**Files:**
- Create: `dashboard/src/lib/rpg/items.ts`
- Test: `dashboard/src/lib/rpg/items.test.ts`

**Interfaces:**
- Produces:
  - `export const RPG_ITEM_TYPES = ['weapon', 'armor', 'material', 'title'] as const; export type RpgItemType`
  - `export const RPG_ITEM_TYPE_LABELS: Record<RpgItemType, string>`（武器・防具・素材・称号）
  - `export const RPG_RANKS = ['none', 'new', 'sub', 'main'] as const; export type RpgRank`、`RPG_RANK_LABELS`（なし・新人・サブ・メイン）
  - `export interface RpgItemDef { id: string; name: string; type: RpgItemType; desc: string; color: string; stats: RpgAlloc; min_rank: RpgRank; is_active: boolean }`
  - `export const BASE_ITEM_DEFS: RpgItemDef[]` — 最初から入る品物（値は作る人に任せるが、少なくとも 武器3・防具2・素材4・称号1。例: 樫の杖 / 鉄の剣 / 水晶の杖（サブ以上）、革のコート / 魔導のローブ、薬草 / 鉄鉱石 / 魔力の結晶 / 樫の木材、称号「イベント入賞者」）。素材と称号の stats は全部 0。
  - `export function sanitizeItemDef(raw: unknown): RpgItemDef | null` — id の形、name 1〜20文字、desc 〜100文字、type が一覧にある、color は `#rrggbb`（無ければ `#c9b8ff`）、stats は各 -999〜9999 の整数（範囲外は丸める）、素材・称号は stats を 0 にする、min_rank 不正は 'none'、is_active 既定 true。
  - `export function rankOf(memberRoleIds: string[], kinds: RoleKinds): RpgRank` — 評価落ち・違反者があれば 'none'、それ以外は持っている中で一番高い。
  - `export const rankAtLeast = (have: RpgRank, need: RpgRank) => boolean`
  - `export function gearBonus(items: (RpgItemDef | null | undefined)[]): RpgAlloc` — 武器・防具の stats を足す（null は無視）。
  - `export interface RpgRewardSpec { items: { item_id: string; qty: number }[]; currency: number }`
  - `export function sanitizeRewardSpec(raw: unknown, knownIds: Set<string>): RpgRewardSpec | null` — items は最大10種類、qty 1〜99 の整数、knownIds に無い ID があれば null、同じ ID は合算（上限99）、currency 0〜`MAX_RPG_REWARD` の整数（範囲外は null）。items も currency も空なら null。
- Consumes: `RpgAlloc`, `EMPTY_ALLOC`（`stats.ts`）、`RoleKinds`（`@/lib/memberRoles`。type import のみ）、`MAX_RPG_REWARD`（`shared.ts`）。

- [ ] **Step 1: 失敗するテストを書く**（`items.test.ts`）
  - `BASE_ITEM_DEFS はすべて sanitizeItemDef を通り、ID が重複しない`
  - `素材の stats は 0 にされる`: `sanitizeItemDef({ id: 'herb2', name: '草', type: 'material', stats: { atk: 5 } })!.stats` → `EMPTY_ALLOC`
  - `不正な ID・種類・名前は null`: id `'Bad-ID'`、type `'tome'`、name `''` それぞれ null
  - `rankOf`: kinds `{ newIds:{n}, subIds:{s}, mainIds:{m}, downgradeIds:{d}, violatorIds:{v} }` で `['n','s']`→'sub'、`['m']`→'main'、`['m','d']`→'none'、`[]`→'none'
  - `rankAtLeast('sub','new')` true、`rankAtLeast('new','sub')` false
  - `gearBonus` が武器と防具の合計、null を無視
  - `sanitizeRewardSpec`: 知らない ID → null、qty 0 → null、`{items:[], currency:0}` → null、同じ ID 2行 `qty 60+60` → 1行 `qty 99`、currency -1 → null
- [ ] **Step 2: 失敗を確認** — `npx vitest run src/lib/rpg/items.test.ts` → FAIL（モジュールが無い）
- [ ] **Step 3: `items.ts` を実装**
- [ ] **Step 4: 通ることを確認** — `npx vitest run src/lib/rpg` PASS、`npx tsc --noEmit -p .` エラーなし
- [ ] **Step 5: 整形してコミット** — `RPG: 品物・ランク・報酬の定義を追加する`

---

### Task 2: 品物の定義・持ち物・装備（DB）

**Files:**
- Create: `dashboard/src/lib/rpg/inventory.ts`
- Modify: `dashboard/src/lib/rpg/server.ts`（`ensureRpgSchema` にテーブル追加、`RpgProfileView` に装備を追加）
- Test: `dashboard/src/lib/rpg/inventory.test.ts`（段階1の `server.test.ts` と同じ偽 Pool。共通化するなら `dashboard/src/lib/rpg/fakePool.ts` に切り出してよい）

**Interfaces:**
- Consumes: Task 1 全部。
- Produces（テーブル。`ensureRpgSchema` で作る）:
  - `rpg_item_defs (guild_id BIGINT, id TEXT, data JSONB NOT NULL, PRIMARY KEY (guild_id, id))` — 作るときに `BASE_ITEM_DEFS` を `ON CONFLICT DO NOTHING` で入れる（運営が編集した内容は上書きしない）。
  - `rpg_inventory (id BIGSERIAL PRIMARY KEY, guild_id BIGINT NOT NULL, user_id BIGINT NOT NULL, item_id TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0), source TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`、`INDEX (guild_id, user_id)`。武器・防具・称号は1個ずつ1行、素材は同じ item_id を1行にまとめる。
  - `rpg_profiles` に `ALTER TABLE ... ADD COLUMN IF NOT EXISTS equip_weapon BIGINT, equip_armor BIGINT, equip_title BIGINT`（`rpg_inventory.id`）。
- Produces（`inventory.ts`）:
  - `export async function listItemDefs(q: Queryable, guildId: string, opts?: { includeHidden?: boolean }): Promise<RpgItemDef[]>`
  - `export async function saveItemDef(pool: Pool, guildId: string, raw: unknown): Promise<RpgItemDef | null>`（`sanitizeItemDef` が null なら null）
  - `export async function hideItemDef(pool: Pool, guildId: string, id: string): Promise<void>` — `is_active=false` にするだけ（持っている人の行は消さない）
  - `export async function addItems(client: Queryable, guildId: string, userId: string, items: { item_id: string; qty: number }[], defs: Map<string, RpgItemDef>, source: string): Promise<void>` — 素材は既存行の qty に足す（上限 9999）、それ以外は qty 個ぶん行を作る。トランザクションの中で呼ぶ前提。
  - `export interface RpgOwnedItem { inv_id: string; item: RpgItemDef; qty: number; equipped: boolean }`
  - `export async function loadInventory(pool: Pool, guildId: string, userId: string): Promise<RpgOwnedItem[]>` — 非表示の品物も含める（定義が見つからない行は名前「（なくなった品物）」の仮の定義で返す）。
  - `export type EquipSlot = 'weapon' | 'armor' | 'title'`
  - `export async function equipItem(pool: Pool, guildId: string, userId: string, slot: EquipSlot, invId: string | null, rank: RpgRank): Promise<{ ok: true } | { ok: false; error: string; status: number }>` — invId が null なら外す。自分の行でない → 404「持っていない品物です」、種類が slot と違う → 400、`min_rank` 未満 → 403「{ランク}以上で装備できます」。
  - `RpgProfileView` に `equipment: { weapon: RpgItemDef | null; armor: RpgItemDef | null; title: RpgItemDef | null }` と `gear_bonus: RpgAlloc` を足す（`loadRpgProfile` で読む）。
- [ ] **Step 1: 失敗するテストを書く**
  - `他人の持ち物は装備できない`（SELECT が user_id 条件で 0 行 → `{ok:false,status:404}`、UPDATE rpg_profiles が呼ばれない）
  - `ランクが足りない品物は装備できない`（min_rank 'sub' の武器、rank 'new' → 403）
  - `種類の違う枠には装備できない`（防具を weapon 枠 → 400）
  - `素材は既存の行に足し、武器は個数ぶん行を作る`（addItems の SQL を見て確かめる）
  - `非表示の品物でも持ち物に出る`（loadInventory）
  - `loadRpgProfile が装備と gear_bonus を返す`
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装**
- [ ] **Step 4: 確認** — `npx vitest run src/lib/rpg` PASS、`tsc` OK
- [ ] **Step 5: コミット** — `RPG: サーバーの持ち物と装備を追加する`

---

### Task 3: 運営ショップ（DB）

**Files:**
- Modify: `dashboard/src/lib/rpg/inventory.ts`
- Test: `dashboard/src/lib/rpg/inventory.test.ts`

**Interfaces:**
- Consumes: Task 2 の `addItems`, `listItemDefs`。
- Produces:
  - テーブル `rpg_shop (id BIGSERIAL PRIMARY KEY, guild_id BIGINT NOT NULL, item_id TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0), stock INTEGER NULL CHECK (stock IS NULL OR stock >= 0), min_rank TEXT NOT NULL DEFAULT 'none', sort INTEGER NOT NULL DEFAULT 0, is_active BOOLEAN NOT NULL DEFAULT TRUE)`。stock が NULL は無制限。
  - `export interface RpgShopListing { id: string; item: RpgItemDef; price: number; stock: number | null; min_rank: RpgRank; sort: number; is_active: boolean }`
  - `export function sanitizeListing(raw: unknown, knownIds: Set<string>): Omit<RpgShopListing, 'id' | 'item'> & { item_id: string } | null` — price 0〜`MAX_RPG_REWARD`、stock null か 0〜99999、sort -999〜999。
  - `export async function listShop(pool: Pool, guildId: string, opts?: { includeHidden?: boolean }): Promise<RpgShopListing[]>` — sort 順。非表示の品物の出品は出さない。
  - `export async function saveListing(pool: Pool, guildId: string, id: string | null, raw: unknown): Promise<RpgShopListing | null>` / `export async function deleteListing(pool: Pool, guildId: string, id: string): Promise<void>`
  - `export type BuyResult = { ok: true; balance: number; item: RpgItemDef } | { ok: false; error: string; status: number }`
  - `export async function buyListing(pool: Pool, guildId: string, userId: string, listingId: string, rank: RpgRank): Promise<BuyResult>` — 1トランザクション: 出品を `FOR UPDATE` で読む（無い・非表示 → 404）→ ランク確認（403）→ 在庫 0 → 409「売り切れです」→ 残高を減らす（足りない → 400）→ stock が NULL でなければ `stock = stock - 1` → `addItems(..., source: 'shop')`。
- [ ] **Step 1: 失敗するテストを書く** — `残高が足りなければ在庫も持ち物も変わらない`、`売り切れなら通貨を取らない`、`ランクが足りなければ買えない`、`買えたら在庫が1減り持ち物が増える`、`無制限在庫は在庫を減らさない`、`sanitizeListing が知らない品物・負の値段を断る`
- [ ] **Step 2: 失敗を確認** — FAIL
- [ ] **Step 3: 実装**
- [ ] **Step 4: 確認** — PASS、`tsc` OK
- [ ] **Step 5: コミット** — `RPG: 運営ショップを追加する`

---

### Task 4: イベント報酬（DB と Bot の DM）

**Files:**
- Create: `dashboard/src/lib/rpg/events.ts`
- Test: `dashboard/src/lib/rpg/events.test.ts`
- Modify: `bot/cogs/ipc.py`（`channel_id == 0` の分岐に `rpg_event_notify` を足す）
- Test: `bot/tests/test_rpg_notify.py`

**Interfaces:**
- Consumes: Task 1 の `sanitizeRewardSpec`, `RpgRewardSpec`; Task 2 の `addItems`, `listItemDefs`。
- Produces（テーブル）:
  - `rpg_events (id BIGSERIAL PRIMARY KEY, guild_id BIGINT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', rewards JSONB NOT NULL, archived BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  - `rpg_event_grants (event_id BIGINT NOT NULL, guild_id BIGINT NOT NULL, user_id BIGINT NOT NULL, granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), claimed_at TIMESTAMPTZ NULL, notified BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY (event_id, user_id))`
- Produces（`events.ts`）:
  - `export interface RpgEvent { id: string; name: string; description: string; rewards: RpgRewardSpec; archived: boolean; created_at: string; granted: number; claimed: number }`
  - `export async function listEvents(pool, guildId): Promise<RpgEvent[]>`、`saveEvent(pool, guildId, id: string | null, raw): Promise<RpgEvent | null>`（name 1〜40文字、description 〜300文字、rewards は `sanitizeRewardSpec`）、`archiveEvent(pool, guildId, id)`
  - `export async function grantEvent(pool, guildId, eventId: string, userIds: string[]): Promise<{ added: number }>` — userIds は Snowflake（`/^\d{17,20}$/`）だけ、最大 500人。`INSERT ... ON CONFLICT DO NOTHING`。1人でも増えたら `INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, 0, 'rpg_event_notify')`。
  - `export interface RpgPendingReward { event_id: string; name: string; description: string; rewards: RpgRewardSpec }`
  - `export async function pendingRewards(pool, guildId, userId): Promise<RpgPendingReward[]>`
  - `export async function claimRewards(pool, guildId, userId): Promise<{ claimed: RpgPendingReward[]; balance: number | null }>` — 1トランザクション: `UPDATE rpg_event_grants SET claimed_at = NOW() WHERE guild_id=$1 AND user_id=$2 AND claimed_at IS NULL RETURNING event_id`（この行が取れたぶんだけ配る）→ 各イベントの品物を `addItems(source: 'event:<id>')`、通貨を `balance + 合計`（users 行が無ければ作る。既存の `claimRpgMilestone` と同じ）。品物の定義が消えていたらその品物だけ飛ばす。
- Bot（`ipc.py`）: `elif panel_type == "rpg_event_notify": await self._notify_rpg_events(guild)`。`_notify_rpg_events` は `database.get_pool(guild.id)` で `SELECT g.user_id, e.name FROM rpg_event_grants g JOIN rpg_events e ON e.id = g.event_id WHERE g.guild_id=$1 AND NOT g.notified` を読み、`UPDATE ... SET notified = TRUE` を先にしてから（同じ人に2回送らない）、メンバーに DM「🎁 {サーバー名} のイベント「{name}」の報酬が届きました。RPG かメンバーページを開くと受け取れます。」。DM が送れない・メンバーがいないときは何もしない。テーブルが無い（`UndefinedTableError`）ときも何もしない。
- [ ] **Step 1: 失敗するテストを書く**
  - TS: `同じ報酬は2回受け取れない`（claimed_at の UPDATE が 0 行 → 何も配らない）、`品物と通貨を配る`、`grantEvent は新しく増えたときだけ Bot に依頼する`、`不正なユーザーIDは無視する`、`saveEvent は知らない品物の報酬を断る`
  - Bot（`tests/fakes.py` の仕組みに合わせる）: `通知済みにしてから DM を送る`、`DM が失敗しても止まらない`、`テーブルが無くても落ちない`
- [ ] **Step 2: 失敗を確認** — vitest / pytest とも FAIL
- [ ] **Step 3: 実装**
- [ ] **Step 4: 確認** — `npx vitest run src/lib/rpg` PASS、`cd bot && python -m pytest -q tests/test_rpg_notify.py tests/test_referral.py` PASS（ipc を見ている既存テストも）
- [ ] **Step 5: コミット** — `RPG: イベント報酬の配布とBotからのお知らせを追加する`

---

### Task 5: API（メンバー・運営）

**Files:**
- Modify: `dashboard/src/app/api/member/guilds/[guild_id]/rpg/route.ts`（GET に `pending_rewards` を足す。`profile` は Task 2 で装備入り）
- Create（メンバー。認証は `requireGuildMember`、RPG 無効なら 403、ランクは `rankOf(member.roles, await loadRoleKinds(pool, guildId))`）:
  - `.../rpg/inventory/route.ts` — `GET` → `{ items: RpgOwnedItem[], profile }`；`PUT { slot, inv_id }` → `equipItem` → `{ success, profile }`
  - `.../rpg/shop/route.ts` — `GET` → `{ listings, rank, balance }`；`POST { listing_id }` → `buyListing` → `{ success, balance, item }`
  - `.../rpg/rewards/route.ts` — `POST` → `claimRewards` → `{ claimed, balance, currency_name }`
- Create（運営。`/api/guilds/[guild_id]/rpg/...`。既存 `rpg/route.ts` と同じ書き方）:
  - `.../rpg/items/route.ts` — `GET`（非表示も含む）/ `PUT { item }`（保存）/ `DELETE ?id=`（非表示）
  - `.../rpg/shop/route.ts` — `GET` / `PUT { id?, listing }` / `DELETE ?id=`
  - `.../rpg/events/route.ts` — `GET` / `PUT { id?, event }` / `DELETE ?id=`（アーカイブ）
  - `.../rpg/events/grant/route.ts` — `POST { event_id, user_ids }` → `{ added }`

**Interfaces:**
- Consumes: Task 2〜4 の関数。

- [ ] **Step 1: 実装**（ロジックは Task 2〜4 にあり、ここは受け渡しだけ。入力の検査は各関数の sanitize を使う）
- [ ] **Step 2: 確認** — `npx tsc --noEmit -p .`、`npx vitest run` 全体 PASS
- [ ] **Step 3: コミット** — `RPG: 持ち物・ショップ・イベント報酬のAPIを追加する`

---

### Task 6: ゲームへの反映

**Files:**
- Modify: `dashboard/src/lib/rpg/game/engine.ts`, `dashboard/src/lib/rpg/game/story.ts`, `dashboard/src/app/member/[guild_id]/rpg/page.tsx`

**Interfaces:**
- Consumes: Task 5 の API、`RpgProfileView.equipment / gear_bonus`。
- Produces（`GameOptions` に追加）:
  - `pendingRewards?: RpgPendingReward[]`
  - `onClaimRewards?: () => Promise<{ text: string; profile?: RpgProfileView } | string>`
  - `server?: { inventory(): Promise<RpgOwnedItem[] | string>; equip(slot: EquipSlot, invId: string | null): Promise<RpgProfileView | string>; shop(): Promise<{ listings: RpgShopListing[]; balance: number; rank: RpgRank } | string>; buy(listingId: string): Promise<{ balance: number; item: RpgItemDef } | string> }`（失敗は表示する文）

- [ ] **Step 1: 上乗せ** — `bonus` getter を「VC の `profile.bonus` ＋ `profile.gear_bonus`」の合計にする（`stats()` と `enemyScales` の両方に効く）。
- [ ] **Step 2: イベント報酬** — 開始時（`resetNotice` の後）に `pendingRewards` があれば「🎁 イベント報酬が届いています！」と各イベント名・中身を見せ、`onClaimRewards` で受け取り、結果の文を出す。
- [ ] **Step 3: 装備メニュー** — フィールドメニューに「そうび」を足す（「のうりょく」の次）。武器・防具・称号の枠を選び、持っているその種類の品物から選ぶ／「はずす」。`server.equip` の結果で `o.profile` を更新。ステータス画面の右側「杖」「ローブ」の下に、サーバー装備名と称号を出す（スペースが足りなければ「VCボーナス」の行を「上乗せ 体+ 攻+ 魔+ 防+」（VC＋装備の合計）にまとめる）。
- [ ] **Step 4: サーバーショップ** — `story.ts` の購買の店員（`shopkeeper`）の選択肢に「サーバーショップ（{通貨名}）」を足し、`server.shop()` の一覧から買う。値段の右に通貨名、ランク不足は「サブ以上」などを出して選べなくする。ゲーム内の G のお店とはっきり分ける（タイトルに「サーバーの通貨で買います」）。
- [ ] **Step 5: `page.tsx`** — GET の `pending_rewards` を渡し、`onClaimRewards` / `server.*` を `memberFetch` でつなぐ。
- [ ] **Step 6: 動かして確認** — ビルドして起動、Playwright（scratchpad の `drive.js`。API を差し替え）で (a) 報酬のお知らせと受け取り (b) そうびで武器を付けてステータスが上がる (c) 購買でサーバーショップから買う、をスクリーンショットで確かめる。
- [ ] **Step 7: 型・テスト・整形してコミット** — `RPG: ゲームでサーバーの装備・ショップ・イベント報酬を使えるようにする`

---

### Task 7: メンバー画面

**Files:**
- Create: `dashboard/src/app/member/[guild_id]/RpgItems.tsx`（持ち物と装備）、`dashboard/src/app/member/[guild_id]/RpgShop.tsx`（サーバーショップ）
- Modify: `dashboard/src/app/member/[guild_id]/RpgTab.tsx`（`RpgInfo` に `pending_rewards`、受け取りボタン、2つのカードを置く）

- [ ] **Step 1: 受け取り** — `pending_rewards` があれば RPG タブの一番上に「🎁 イベント報酬が届いています」と中身、「受け取る」ボタン（POST `/rpg/rewards`、`toast`、残高の表示を更新）。
- [ ] **Step 2: `RpgItems`** — 種類ごとに持ち物の一覧（素材は個数）。武器・防具・称号は「装備する／はずす」（PUT `/rpg/inventory`）。上乗せの合計を表示。成功で親の `profile` を更新（段階1と同じく `onProfile`）。
- [ ] **Step 3: `RpgShop`** — GET `/rpg/shop` の一覧、値段・在庫・ランク、所持金。「買う」で `confirm` → POST。ランク不足・売り切れはボタンを押せなくして理由を出す。
- [ ] **Step 4: 確認** — `npx vitest run` 全体 PASS、`tsc` OK、Playwright で RPG タブのスクリーンショット。
- [ ] **Step 5: コミット** — `RPG: メンバー画面に持ち物・サーバーショップ・イベント報酬を追加する`

---

### Task 8: ダッシュボード（運営）

**Files:**
- Create: `dashboard/src/app/dashboard/[guild_id]/rpg/items/page.tsx`（品物の定義）、`.../rpg/shop/page.tsx`（ショップ）、`.../rpg/events/page.tsx`（イベント報酬）
- Modify: `dashboard/src/app/dashboard/[guild_id]/layout.tsx`（ナビに3つ。既存「RPGキャラクター設定」の並び）、`dashboard/src/app/dashboard/[guild_id]/rpg/page.tsx`（3ページへのリンク）

- [ ] **Step 1: 品物** — 一覧（種類で絞り込み、非表示は薄く）、追加・編集フォーム（ID は新規のときだけ入力、名前・種類・説明・色・能力4つ（素材・称号では隠す）・装備できる最低ランク）、「非表示にする」。
- [ ] **Step 2: ショップ** — 出品の一覧と追加・編集（品物を選ぶ、値段（{通貨名}）、在庫（空欄で無制限）、買えるランク、並び順、表示/非表示）。
- [ ] **Step 3: イベント** — イベントの一覧（配った人数・受け取った人数）、作成・編集（名前・説明・報酬：品物と個数を最大10行＋通貨）、「達成者に配る」：`/api/guilds/[guild_id]/member-list` から名前で検索して複数選び、確認してから POST `/rpg/events/grant`。配った結果（新しく配った人数）を表示。説明文「配った人には Bot から DM でお知らせが届き、次に RPG かメンバーページを開いたときに受け取れます」。
- [ ] **Step 4: 確認** — `npx tsc --noEmit -p .`、`npx vitest run` 全体 PASS、`npx next build` 成功。
- [ ] **Step 5: コミット** — `RPG: ダッシュボードに品物・ショップ・イベント報酬の設定を追加する`
