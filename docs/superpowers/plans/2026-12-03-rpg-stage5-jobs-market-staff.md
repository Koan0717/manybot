# RPG 段階5: 職業・市場・従業員と統括 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** サーバーのロールから職業が決まり（控えめな得意）、メンバー同士がサーバーの持ち物を売り買いでき、ショップ従業員・統括がメンバーページから運営ショップと市場を見守れる。

**Architecture:** 職業の決め方・効果は純粋な `lib/rpg/jobs.ts`。サーバー側は `rpgMember` にメンバーのロールを足し、プロフィールに職業を載せる。市場は `lib/rpg/market.ts`（出品で持ち物を預かり、購入は1つのトランザクションで残高→代金→品物）。従業員・統括は `lib/rpg/staff.ts` でロールを確かめ、操作をすべて `rpg_staff_log` に残す。

**Tech Stack:** Next.js 14, pg, vitest, @testing-library/react

**Spec:** docs/superpowers/specs/2026-12-03-rpg-server-integration-design.md（6.5、2 の「失敗とみなすこと」）

## Global Constraints

- 職業: 剣士 swordsman・鍛冶師 smith・魔導士 mage・僧侶 priest・商人 merchant・吟遊詩人 bard・学生 student（どれにも当たらないとき）。
- 効果は控えめ: 剣士 攻撃+3 / 鍛冶師 武器・防具レシピの素材 ×0.8（切り上げ、最低1）/ 魔導士 魔導書レシピの素材 ×0.8 / 僧侶 回復魔法 ×1.15 / 商人 市場の手数料が半分 / 吟遊詩人 1日の素材受け取り +10。
- 市場: 称号は出品できない。装備中の品物も出せない（外してから）。手数料 `market_fee_pct` 初期 5（0〜50）、期限 `market_days` 初期 7（1〜30）。期限切れは自動で持ち主に戻る。出品・購入・取り下げ・期限切れはすべて `rpg_market_log`。
- お金と品物は1つのトランザクションで動かし、どれかが失敗したら全部取り消す（お金だけ・品物だけが消える／増えるのは失敗）。
- 従業員 = shop_settings.employee_role_id、統括 = shop_settings.manager_role_id、運営（ADMIN_ROLE_IDS）は両方。画面はメンバーページの「ショップ管理」タブ、サーバーで毎回ロールを確かめる。
- 従業員: 運営ショップの出品の追加・編集・やめる、市場の記録の閲覧、出品の取り下げ（品物は持ち主に戻る）。統括: さらに取引の取り消し（戻せないときは理由）、市場の利用停止・解除。
- 従業員・統括の操作はすべて `rpg_staff_log`、運営はダッシュボードで見られる。

## Review Focus

1. 同じ出品を2人が同時に買っても、売れるのは1回（行ロック）。
2. 自分の出品は買えない。利用停止中の人は出品も購入もできない。
3. 取引の取り消しは、買った人が品物を持っていない・売った人の残高が足りないときは何も動かさず理由を返す。
4. 従業員ではない人がショップ管理の API を呼んでも断られる（従業員は統括の操作ができない）。
5. 期限切れの出品は、だれかが市場を開いたときに持ち主へ戻る（二重に戻らない）。

---

### Task 1: 職業（決め方・効果・選ぶ API）

**Files:** Create `lib/rpg/jobs.ts`, `lib/rpg/jobs.test.ts`; Modify `lib/rpg/shared.ts`（`job_roles: Record<roleId, RpgJob>`、`market_fee_pct`、`market_days`）, `lib/rpg/server.ts`（`rpg_profiles.job`、`RpgProfileView.job / job_options / job_bonus / heal_rate`、`loadRpgProfile(..., roles)`、`saveRpgJob`）, `lib/rpg/memberApi.ts`（context に `roles`、`rankOfMember` は `{rank, roles}`）, `lib/rpg/craftServer.ts`（craft に職業の素材割引、`listRecipes` を表示用にも）, `lib/rpg/pvpServer.ts`・`battle/pvp.ts`（job_bonus・heal_rate）, `lib/rpg/game/engine.ts`（job_bonus を上乗せ、回復 ×heal_rate）, routes（profile を返すもの全部に roles、`/rpg/job` POST、drop に吟遊詩人）

**Produces:** `RPG_JOBS`, `RPG_JOB_LABELS`, `RPG_JOB_DESCS`, `suggestJob(roleName): RpgJob | null`, `sanitizeJobRoles(raw)`, `jobOptions(roles, map): RpgJob[]`（当たる職業、無ければ ['student']）, `resolveJob(options, chosen)`, `jobBonus(job): RpgAlloc`, `jobHealRate(job)`, `jobRecipeInputs(recipe, outType, job)`, `jobDropLimit(limit, job)`, `jobFeePct(pct, job)`.

- [ ] failing tests（suggestJob の例: 「職人」「パティシエ」「焼印」→ smith、「司祭」→ priest、「店長」「店員」「商」→ merchant、「キャスト」→ bard、「剣」「騎士」→ swordsman、「魔」→ mage; jobOptions・resolveJob; 各効果の値; craft が鍛冶師で素材 3 を要求するレシピ 4→… ; 設定の範囲; saveRpgJob は options に無い職業を断る）→ implement → vitest/tsc → commit `RPG: 職業を足す`

### Task 2: 職業の画面

**Files:** Modify `app/dashboard/[guild_id]/rpg/page.tsx`（「職業」欄: サーバーのロール一覧＋自動の案、違うところだけ直して保存）, `app/member/[guild_id]/RpgStats.tsx`（職業の表示と、複数あるとき選ぶ）, engine のステータス画面に職業名。Test: `RpgStats` の職業選び。

- [ ] failing test → implement → vitest/tsc → commit `RPG: 職業の画面を足す`

### Task 3: 市場（サーバー・API）

**Files:** Create `lib/rpg/market.ts`, `lib/rpg/market.test.ts`, routes `rpg/market`（GET 一覧・自分の出品／POST 出品）, `rpg/market/buy`, `rpg/market/cancel`; Modify `server.ts`（`rpg_market_listings`, `rpg_market_log`, `rpg_market_bans`）

**Produces:** `listMarket(pool, g, me)`, `createListing(pool, g, me, {inv_id, qty, price}, settings, job)`, `buyListing(...)`（名前は `buyMarketListing`）, `cancelListing(pool, g, me, id)`, `expireListings(pool, g)`, `returnListing(client, g, row, status, actor)`, `isMarketBanned(q, g, u)`。出品時に手数料率（商人なら半分）を固定して保存。

- [ ] failing tests（Review Focus 1・2・5、称号・装備中・素材の数が足りない、手数料の計算 floor、代金と品物が同じトランザクション）→ implement → commit `RPG: 市場を足す`

### Task 4: 市場の画面（メンバーページ）

**Files:** Create `app/member/[guild_id]/RpgMarket.tsx`, `.test.tsx`; Modify `RpgTab.tsx`。出品（持ち物から選ぶ・数・値段）、出品中の一覧と購入、自分の出品の取り下げ。ゲーム内は購買の近くの案内役が「市場はメンバーページで」と教える（文字入力が要るため）。

- [ ] failing test → implement → commit `RPG: 市場の画面を足す`

### Task 5: 従業員・統括

**Files:** Create `lib/rpg/staff.ts`, `.test.ts`, route `rpg/staff`（GET: 役割・運営ショップ・市場の記録・利用停止 / POST: action）, `app/member/[guild_id]/RpgStaff.tsx`（「ショップ管理」タブ）, `app/dashboard/[guild_id]/rpg/market/page.tsx` + admin route `rpg/market`（市場と従業員の記録）; Modify member `page.tsx`（タブ）, layout nav, `server.ts`（`rpg_staff_log`）

**Produces:** `staffRole(pool, g, roles): 'manager' | 'employee' | null`, `staffAction(pool, g, actor, role, body)`（shop_save / shop_delete / market_remove / market_revert / ban / unban）, `revertSale`, `listStaffLog`.

- [ ] failing tests（Review Focus 3・4、ログが残る）→ implement → vitest/tsc/next build → commit `RPG: ショップ従業員・統括の管理を足す`
