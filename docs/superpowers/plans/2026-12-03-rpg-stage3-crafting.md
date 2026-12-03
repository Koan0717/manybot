# RPG 段階3: クラフト（素材・レシピ・魔導書） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 素材を集め（戦闘で落とす・マップで採集する）、レシピで武器・防具・魔導書を作り、魔導書を使って魔法を覚えられるようにする。覚えた魔法はサーバーに保存し、ストーリーの戦闘で使える（PvP は段階4で使う）。

**Architecture:** レシピ・魔導書の魔法・落とす物・採集ポイントの定義と検査は純粋な関数（`lib/rpg/crafting.ts`、`items.ts` に `tome`）。DB 処理は `lib/rpg/craftServer.ts`（作る・覚える・落とす・採集）。素材の増減・品物の追加・通貨はすべて `withTransaction`。落とす物はサーバーが決め、1日の回数に上限。採集は同じ場所ごとに待ち時間をサーバーで判定。ゲーム（`engine.ts`）は既存の `RpgServerApi` に関数を足して使う。

**Tech Stack:** Next.js 14, TypeScript, pg, vitest。

**Spec:** `docs/superpowers/specs/2026-12-03-rpg-server-integration-design.md`（6.2 の `tome`、6.3、2 の失敗とみなすこと）

## Global Constraints

- コメント・画面の文言は日本語、やさしい言葉。整形: `npx prettier --single-quote --print-width 160 --trailing-comma es5 --object-wrap collapse --write <files>`。
- テスト: `cd dashboard && npx vitest run src/lib/rpg`、全体 `npx vitest run`、型 `npx tsc --noEmit -p .`。
- コミット前に `git checkout next-env.d.ts`。コミット末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_01CFGvrTe5mP3XAdnxKwKhMp`。
- 通貨を減らすときは `UPDATE users SET balance = balance - $1 WHERE guild_id=$2 AND user_id=$3 AND balance >= $1 RETURNING balance`、0行なら「通貨が足りません」で全部取り消し。
- ブラウザの申告を信用しない: 何を落とすか・採集で何が手に入るかはサーバーが決める。落とす回数は1日の上限（RPG 設定 `drop_daily_limit`、既定 30、0〜200）、採集は場所ごとの待ち時間（`gather_cooldown_min`、既定 60 分、5〜1440）。
- 魔導書の魔法の上限: 消費MP 1〜40、攻撃の威力 1〜80、回復の威力 1〜200、対象は攻撃なら `one | all`、回復なら `self`。名前 12 文字、説明 40 文字。
- レシピの材料は素材（`material`）だけ、1〜6種類、各 1〜99 個。できる物は素材以外、1〜10 個。必要な通貨 0〜1,000,000。
- 新しく入った人（ランクなし）も基本レシピで作れること。ランク制限は運営がつけたレシピだけ。
- 既存のセーブ・節目の報酬・段階1/2 を壊さない。ストーリーの魔法（`SPELLS`、`extra_spells`）はそのまま。

## Review Focus

1. 素材がちょうど足りる状態で、2つのタブから同時に作る → 1回だけ作れ、素材がマイナスにならない。（Task 2）
2. 落とす物の申告を連打・知らない敵の名前・大量の敵で送る → 1日の上限を超えず、知らない敵は無視、敵は最大5体まで。（Task 3）
3. 同じ魔導書を2回使う・すでに覚えた魔法の魔導書を使う → 2回目は断り、魔導書は減らない。（Task 2）
4. 運営が魔導書やレシピを非表示にした後も、覚えた魔法は使え、持ち物は壊れない。非表示のレシピでは作れない。（Task 2）
5. 同じ素材を同時に足す（報酬の受け取りと購入が同時）→ 素材の行が2つに分かれない。（Task 2）

---

### Task 1: 魔導書・レシピ・落とす物・採集ポイント（純粋な関数）

**Files:**
- Modify: `dashboard/src/lib/rpg/items.ts`（`tome` を足す）、`dashboard/src/lib/rpg/shared.ts`（設定2つ）
- Create: `dashboard/src/lib/rpg/crafting.ts`
- Test: `dashboard/src/lib/rpg/items.test.ts`、`dashboard/src/lib/rpg/crafting.test.ts`、`dashboard/src/lib/rpg/rpg.test.ts`（設定）

**Interfaces:**
- Produces:
  - `RPG_ITEM_TYPES` に `'tome'`（ラベル「魔導書」）。`RpgItemDef.spell?: RpgSpellSpec`（`tome` のときだけ、必須）。
  - `RpgSpellSpec { name: string; mp: number; kind: 'attack' | 'heal'; target: 'one' | 'all' | 'self'; power: number; desc: string; color: string }`、`sanitizeSpellSpec(raw): RpgSpellSpec | null`（上限は Global Constraints。範囲外は丸めず null）。
  - 覚えた魔法のゲーム内 ID は `` `srv_${item_id}` ``。`serverSpellId(itemId)`。
  - `BASE_ITEM_DEFS` に魔導書2つ: `tome_frost`（フロスト、攻撃・one、MP5、威力24）、`tome_cure`（キュア、回復・self、MP6、威力60）。素材に `wolf_fang`（狼の牙）、`wisp_dust`（精霊の粉）を足す。
  - `RpgRecipe { id; output: { item_id; qty }; inputs: { item_id; qty }[]; cost: number; min_rank: RpgRank; is_active: boolean; sort: number }`、`sanitizeRecipe(raw, defs: Map<string, RpgItemDef>): RpgRecipe | null`。
  - `BASE_RECIPES`: 樫の杖（樫の木材3）、鉄の剣（鉄鉱石4・樫の木材1）、革のコート（狼の牙3・薬草2）、水晶の杖（魔力の結晶3・樫の木材2、サブ以上）、フロストの書（魔力の結晶2・精霊の粉2、100 通貨）、キュアの書（薬草5・精霊の粉1）。
  - `RPG_DROP_TABLE: Record<string, { item_id: string; rate: number }[]>`（ENEMIES のキー → 素材。ボスは確定で魔力の結晶）。`rollDrops(enemyKeys: string[], rng: () => number): { item_id: string; qty: number }[]`（知らない敵は無視、最初の5体まで、同じ素材はまとめる）。
  - `GATHER_POINTS: { id: string; map: string; x: number; y: number; item_id: string; qty: number; label: string }[]`（森に薬草2・樫の木材1、塔に鉄鉱石1・魔力の結晶1、中庭に薬草1。座標は各マップの歩ける床で、NPC・宝箱・ワープと重ならない所。テストで確かめる）。
  - `RpgSettings.drop_daily_limit`（30, 0〜200）、`gather_cooldown_min`（60, 5〜1440）。

- [ ] **Step 1: 失敗するテストを書く** — `sanitizeSpellSpec`（上限の内外、回復は `self` 以外を断る）、`tome` に `spell` が無い・不正なら `sanitizeItemDef` が null、武器に `spell` を付けても捨てる。`sanitizeRecipe`（材料が素材でない・知らない品物・7種類・0個・できる物が素材 → null、同じ材料はまとめる）。`rollDrops(['slime','nope','golem'], () => 0)` が既知の敵だけでまとまる、6体目以降は無視。`GATHER_POINTS` の各座標が `MAPS[map].tiles` の歩けるタイルで、NPC・宝箱・ワープと重ならない、ID が重複しない。`BASE_RECIPES` がすべて `sanitizeRecipe` を通る。設定の既定値と範囲。
- [ ] **Step 2: 実行して失敗を見る** — `npx vitest run src/lib/rpg/items.test.ts src/lib/rpg/crafting.test.ts src/lib/rpg/rpg.test.ts` → FAIL。
- [ ] **Step 3: 実装する**。
- [ ] **Step 4: 実行して通る** — 同じコマンド → PASS。
- [ ] **Step 5: コミット** — `RPG: 魔導書・レシピ・落とす物・採集ポイントの定義を足す`

### Task 2: 作る・覚える（DB）と、素材の行の重複を防ぐ

**Files:**
- Modify: `dashboard/src/lib/rpg/server.ts`（テーブル、`seedItemDefs` をプール単位に、`RpgProfileView.spells`）、`dashboard/src/lib/rpg/inventory.ts`（`addItems` の素材に行ロック）
- Create: `dashboard/src/lib/rpg/craftServer.ts`
- Test: `dashboard/src/lib/rpg/craftServer.test.ts`、`dashboard/src/lib/rpg/inventory.test.ts`、`dashboard/src/lib/rpg/server.test.ts`

**Interfaces:**
- Consumes: Task 1 の型、`addItems`、`itemDefMap`、`withTransaction`。
- Produces:
  - テーブル: `rpg_recipes (guild_id, id, data JSONB, PK(guild_id,id))`、`rpg_drop_days (guild_id, user_id, day DATE, count INT, PK(guild_id,user_id,day))`、`rpg_gathers (guild_id, user_id, point_id, last_at TIMESTAMPTZ, PK(guild_id,user_id,point_id))`、`rpg_profiles.spells JSONB NOT NULL DEFAULT '[]'`（覚えた魔導書の item_id の配列）。
  - `RpgProfileView.spells: (RpgSpellSpec & { id: string })[]`（`id` は `srv_<item_id>`。定義が非表示でも出す。定義が消えたものは出さない）。
  - `listRecipes(pool, g, {includeHidden?})`（初回に `BASE_RECIPES` を入れる）、`saveRecipe(pool, g, raw)`、`hideRecipe(pool, g, id)`。
  - `craft(pool, g, u, recipeId, rank): Promise<{ ok: true; item: RpgItemDef; qty: number; balance: number | null } | { ok: false; error: string; status: number }>` — 非表示・無いレシピ 404、ランク不足 403、素材不足 400「素材が足りません」、通貨不足 400。素材の行は `FOR UPDATE` で読んでから減らし、0 になった行は消す。
  - `learnTome(pool, g, u, invId): Promise<{ ok: true; spell: RpgSpellSpec & { id: string } } | { ok: false; error; status }>` — 自分の `tome` の行だけ（他人・無い 404、魔導書でない 400）、覚え済みは 409「もう覚えています」で何も減らさない。行を消して `spells` に足すのは同じトランザクション。
  - `addItems` の素材: 足す前に `SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':' || $3))`（guild, user, item）。

- [ ] **Step 1: 失敗するテストを書く**（`fakePool`）— craft: 素材が足りれば減らして足す・行が0なら DELETE、足りなければ品物も通貨も動かない、非表示のレシピは 404、ランク不足 403、通貨不足で全部取り消し（ROLLBACK）。learnTome: 他人の行 404、覚え済み 409 で DELETE が出ない、成功で DELETE と spells 更新。プロフィールの `spells` が `srv_` 付きで返る。`addItems` の素材でロックの SQL が先に出る。`seedItemDefs` が別のプールでは入れ直す。
- [ ] **Step 2: 失敗を見る** — `npx vitest run src/lib/rpg` → FAIL。
- [ ] **Step 3: 実装する**。
- [ ] **Step 4: 通る** — `npx vitest run src/lib/rpg` → PASS。
- [ ] **Step 5: コミット** — `RPG: レシピで作る・魔導書で覚える処理を足す`

### Task 3: 落とす物・採集（DB）とメンバー API

**Files:**
- Modify: `dashboard/src/lib/rpg/craftServer.ts`
- Create: `dashboard/src/app/api/member/guilds/[guild_id]/rpg/craft/route.ts`（GET レシピ一覧と自分の素材の数、POST `{recipe_id}`）、`.../rpg/learn/route.ts`（POST `{inv_id}`）、`.../rpg/drop/route.ts`（POST `{enemies}`）、`.../rpg/gather/route.ts`（POST `{point_id}`）
- Test: `dashboard/src/lib/rpg/craftServer.test.ts`

**Interfaces:**
- Produces:
  - `claimDrops(pool, g, u, enemyKeys: unknown, settings, rng = Math.random): Promise<{ items: { item_id; qty; name }[]; left: number }>` — 配列でなければ空。`rollDrops` で決め、何も落ちなければ回数を使わない。落ちたときだけ `INSERT … ON CONFLICT DO UPDATE SET count = rpg_drop_days.count + 1 WHERE rpg_drop_days.count < $limit RETURNING count`（日付は `(NOW() AT TIME ZONE 'Asia/Tokyo')::date`）。0行なら上限で空、`addItems` は同じトランザクション。
  - `gatherAt(pool, g, u, pointId, settings): Promise<{ ok: true; item_id; qty; name } | { ok: false; error; status; wait_min?: number }>` — 知らない場所 404。`INSERT … ON CONFLICT DO UPDATE SET last_at = NOW() WHERE rpg_gathers.last_at <= NOW() - make_interval(mins => $cooldown) RETURNING`、0行なら 429「まだ採れません（あと N 分）」。
  - GET craft の返り値: `{ recipes: RpgRecipe[]（表示中のみ）, items: Record<item_id, RpgItemDef>, have: Record<item_id, number>, rank, balance, currency_name }`。POST craft は `{ success, item, qty, balance }`。learn は `{ success, spell, profile }`。drop は `{ items, left }`。gather は成功 `{ success, item_id, qty, name }`。
  - すべて `rpgMember`（自分のデータだけ）。

- [ ] **Step 1: 失敗するテストを書く** — claimDrops: 上限に達していたら何も足さない、落ちなかったら回数の SQL を出さない、知らない敵だけなら空、配列でない入力で空。gatherAt: 待ち時間中は 429 と残り分、知らない場所 404、成功で `addItems`。
- [ ] **Step 2: 失敗を見る** → FAIL。
- [ ] **Step 3: 実装する**（API 4本も）。
- [ ] **Step 4: 通る** — `npx vitest run src/lib/rpg && npx tsc --noEmit -p .` → PASS。
- [ ] **Step 5: コミット** — `RPG: 素材を落とす・採集する処理とメンバー API を足す`

### Task 4: ゲーム画面（落とす・採集・工房・覚えた魔法）

**Files:**
- Modify: `dashboard/src/lib/rpg/game/engine.ts`、`dashboard/src/app/member/[guild_id]/rpg/page.tsx`

**Interfaces:**
- Consumes: Task 3 の API。
- Produces: `RpgServerApi` に `drop(enemies: string[]): Promise<{ items: {item_id; qty; name}[]; left: number } | string>`、`gather(pointId: string)`、`recipes()`、`craft(recipeId)`、`learn(invId)` を足す。

- [ ] **Step 1: 戦闘の勝利** — 練習（木人形・手合わせ）以外で勝ったら `server.drop(group)` を呼び、手に入れた素材を「◯◯を手に入れた！（サーバーの持ち物）」と出す。失敗や上限は黙って進む（戦闘を止めない）。
- [ ] **Step 2: 採集ポイント** — 今のマップの `GATHER_POINTS` を床の上に小さな光（2色で点滅）で描き、向いて決定で `server.gather`。成功「薬草を 2 つ採った！」、待ち時間「まだ採れないようだ（あと N 分）」。歩けるまま（通行を妨げない）。
- [ ] **Step 3: 工房** — 店の人の選択肢（`engine.shop()` の中の「サーバーショップ」の隣）に「工房でつくる」を足す。レシピの一覧（材料の 持っている数/必要数、通貨、ランク不足の理由）、決定で確認→`server.craft`。魔導書ができたら「今すぐ使って覚える？」で `server.learn`。
- [ ] **Step 4: 覚えた魔法** — `this.o.profile.spells` を `spells()` に足し、`SPELLS[id]` を直接引いていた所（魔法の一覧・戦闘の実行・ステータス）を `spellDef(id)` 経由にする（`srv_` は profile から）。威力の計算はストーリーの魔法と同じ式。
- [ ] **Step 5: 確認** — `npx tsc --noEmit -p .`、`npx vitest run`。Playwright（scratchpad の `drive.js`、`extra.routes` で `/rpg/drop` `/rpg/gather` `/rpg/craft` `/rpg/learn` を真似る）で、勝利後の素材表示・採集・工房で作る・覚えた魔法を戦闘で使う、の画面を撮って確かめる。
- [ ] **Step 6: コミット** — `RPG: ゲームに素材集め・工房・覚えた魔法を足す`

### Task 5: メンバー画面（工房・魔導書を使う）

**Files:**
- Create: `dashboard/src/app/member/[guild_id]/RpgCraft.tsx`
- Modify: `dashboard/src/app/member/[guild_id]/RpgItems.tsx`（魔導書に「使って覚える」、覚えた魔法の一覧）、`RpgTab.tsx`
- Test: `dashboard/src/app/member/[guild_id]/RpgTab.test.tsx`

- [ ] **Step 1: 失敗するテストを書く** — 工房で「作る」を押すと POST craft が送られ、持ち物とショップの所持金を読み直す。素材が足りないレシピはボタンが押せず「素材が足りません」。魔導書の「使って覚える」で POST learn、成功後は持ち物から消え、覚えた魔法に出る。
- [ ] **Step 2: 失敗を見る** → FAIL。
- [ ] **Step 3: 実装する**。
- [ ] **Step 4: 通る** — `npx vitest run` → PASS。ブラウザで RPG タブを撮って確かめる。
- [ ] **Step 5: コミット** — `RPG: メンバー画面に工房と魔導書を足す`

### Task 6: ダッシュボード（レシピ・魔導書・設定）

**Files:**
- Create: `dashboard/src/app/api/guilds/[guild_id]/rpg/recipes/route.ts`（GET/PUT `{recipe}`/DELETE `?id` = 非表示）、`dashboard/src/app/dashboard/[guild_id]/rpg/recipes/page.tsx`
- Modify: `dashboard/src/app/dashboard/[guild_id]/rpg/items/page.tsx`（種類「魔導書」のとき魔法の入力欄: 名前・攻撃/回復・対象・MP・威力・説明・色）、`.../rpg/page.tsx`（「素材集め」に `drop_daily_limit`・`gather_cooldown_min`、レシピへのリンク）、`layout.tsx`（ナビ「RPGレシピ」）

- [ ] **Step 1: レシピのページ** — 一覧（できる物・材料・通貨・ランク、非表示は薄く）、追加・編集（ID は新規のみ、できる物と個数、材料は素材だけを最大6行、通貨、ランク、並び順、表示）、非表示にする。
- [ ] **Step 2: 品物ページの魔導書** — 上限は入力欄の min/max にも出す。
- [ ] **Step 3: 設定** — RPG設定に2つの数値。
- [ ] **Step 4: 確認** — `npx tsc --noEmit -p .`、`npx vitest run`、`npx next build`。
- [ ] **Step 5: コミット** — `RPG: ダッシュボードにレシピ・魔導書・素材集めの設定を足す`
