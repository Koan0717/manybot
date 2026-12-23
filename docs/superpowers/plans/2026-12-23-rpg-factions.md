# RPG 派閥システム（第1弾・全9枠）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 既存の職業（7種）を廃止して、全9派閥（＋未所属・学生）の Discord ロール連動・管理画面・メンバー画面（未定枠は「準備中」）・2Dストーリー戦闘＆闘技場（PvP）でのパッシブおよび派閥固有スキル1種へ置き換える。

**Architecture:** 既存の職業モジュール群（`jobs.ts` / `JobRoles.tsx` / `RpgJob.tsx` / `rpg/job` API およびクラフト・市場・ドロップの職業ボーナス）を撤去し、純粋モジュール `factions.ts` へ置き換える。永続化は `rpg_settings.data.faction_roles` と `rpg_profiles.(faction, dark_style)` に行い、既存の DB カラム `rpg_profiles.job` はデータ安全のため `DROP` せず未使用とする。バトル効果（攻魔バフ・防御バフ・弱体デバフ・複合攻撃・上限付き固定割合ダメージ・土の致命傷1回耐え・雷の1ターン目先制補正）は既存の PvP マッチJSONおよび2Dストーリーの敵自動スケーリングと衝突しない軽量なオプショナル拡張で入れる。

**Tech Stack:** Next.js 14 (App Router), TypeScript, PostgreSQL (`pg`), Vitest + React Testing Library, Tailwind CSS, Lucide icons.

**Spec:** `docs/superpowers/specs/2026-12-23-rpg-factions-design.md`

## Global Constraints

- すべてのユーザー向け文言・コミットメッセージは日本語にする（`AGENTS.md`）。
- `dashboard/tsconfig.json` は `--downlevelIteration` 無効のため、`Map` / `Set` の反復に `for...of` を使わず `.forEach(...)` または `Array.from(...)` を使う。
- 既存の `rpg_saves`・進行中の `rpg_pvp_matches`・既存テスト（職業廃止に伴い更新するものを除く）を壊さない。
- 既存の DB カラム `rpg_profiles.job` は `DROP` せず未使用のまま残す。
- 派閥から外された／変更された場合も所持アイテム（`rpg_inventory`）は一切削除しない。
- `colorless` の基本能力・スキルは `null` とし、UI に「準備中」と明示する（`fairy` は象徴・特典すべて確定済み）。
- `story.ts` 406行目の学院祭NPC名 `'吟遊詩人'` は演出用NPC名のため残す。
- `npm run build` 後に `dashboard/next-env.d.ts` が変更された場合はコミット前に `git checkout -- dashboard/next-env.d.ts` で戻す。
- テスト実行は `cd dashboard && npm test`、型・ビルド確認は `cd dashboard && npm run build`。

## Review Focus

1. **評価落ちロール（`DOWNGRADE_ROLE_ID`）と派閥ロールの同時所持**: 評価落ちロールがある間は派閥ロールが残っていても最優先で `'none'`（未所属・学生）になること（Task 1・Task 2 でテスト）。
2. **デプロイ前の進行中 PvP 対戦データ（`rpg_pvp_matches.state`）の後方互換**: `atk_buff_turns` / `def_buff_turns` / `debuff_turns` / `endure_used` / `endure_once` が未定義の旧 `PvpBattle` で `resolveTurn` / `playVsAi` が `NaN` や例外を出さずに進行できること（Task 3 でテスト）。
3. **土の「不動の加護（致命傷1回耐え）」の境界条件**: HP が 2 以上から致死ダメージを受けた最初の 1 回だけ HP 1 で耐え、HP 1 からの被弾や 2 回目の致死ダメージでは普通に倒れること（Task 3・Task 4 でテスト）。
4. **割合ダメージの最小値・上限・軽減ルール**: 残り HP 1 でも最低 1 ダメージ保証、2D ボスでは `maxhp * 0.08` 上限で Lv1 によるボス瞬殺を防ぎ、防御バフ・デバフ・乱数を無視しつつ PvP の明示的 `guard` 時のみ半減すること（Task 3・Task 4 でテスト）。
5. **ブラウザキャッシュ（`sessionStorage`）に旧形式の `RpgProfileView` が残っている場合のメンバー画面表示**: `faction` / `faction_options` / `dark_style` が `undefined` でも `RpgFaction` がクラッシュせず未所属（学生）として安全に描画されること（Task 6 でテスト）。

---

### Task 1: Core Faction Definitions & Pure Logic

**Files:**
- Create: `dashboard/src/lib/rpg/factions.ts`
- Modify: `dashboard/src/lib/rpg/shared.ts:1-145` (add `faction_roles`; keep `job_roles` until Task 2 deletes `jobs.ts` and all callers atomically)
- Test: `dashboard/src/lib/rpg/factions.test.ts`

**Interfaces:**
- Consumes: `RpgRank` (`./items`), `EMPTY_ALLOC`, `type RpgAlloc` (`./stats`)
- Produces (`dashboard/src/lib/rpg/factions.ts`):
  - `RPG_FACTIONS = ['light', 'fire', 'ice', 'thunder', 'wind', 'earth', 'dark', 'colorless', 'fairy'] as const`
  - `type RpgFaction = (typeof RPG_FACTIONS)[number]`
  - `type RpgFactionState = RpgFaction | 'none'`
  - `DARK_STYLES = ['offense', 'magic', 'guard'] as const`, `type DarkStyle = (typeof DARK_STYLES)[number]`
  - `type FactionShopDiscountCategory = 'heal' | 'attack' | 'defense' | 'explore' | null`
  - `type FactionBonus = RpgAlloc & { spd: number }`
  - `interface FactionPerk { text: string; phase: 1 | 2 | 3 }`
  - `interface FactionSkillSpec { id: string; name: string; mp: number; kind: 'attack' | 'heal'; target: 'one' | 'self'; power: number; desc: string; color: string; hybrid?: boolean; atk_scale?: number; mag_scale?: number; def_scale?: number; pct_hp?: number; self_heal_pct?: number; self_buff?: 'atk' | 'def'; debuff?: boolean }`
  - `interface FactionDef { id: RpgFaction; name: string; shortName: string; color: string; symbol: string | null; roleLabel: string | null; perks: FactionPerk[] | null; shopDiscountCategory: FactionShopDiscountCategory; passiveSummary: string | null; skill: FactionSkillSpec | null }`
  - `FACTION_DEFS: Record<RpgFaction, FactionDef>`
  - `DARK_STYLE_LABELS: Record<DarkStyle, { label: string; summary: string }>`
  - `isRpgFaction(v: unknown): v is RpgFaction`
  - `sanitizeDarkStyle(v: unknown): DarkStyle`
  - `sanitizeFactionRoles(raw: unknown): Record<string, RpgFaction>`
  - `suggestFaction(roleName: string): RpgFaction | null`
  - `factionOptions(roles: string[], map: Record<string, RpgFaction>, rank: RpgRank, downgraded?: boolean): RpgFactionState[]`
  - `resolveFaction(options: RpgFactionState[], chosen: unknown): RpgFactionState`
  - `factionBonus(faction: RpgFactionState, darkStyle?: DarkStyle): FactionBonus`
  - `factionHealRate(faction: RpgFactionState): number` (`light` / `fairy` は `1.15`、その他は `1`)
  - `factionSkill(faction: RpgFactionState): FactionSkillSpec | null`
  - `factionEndureOnce(faction: RpgFactionState): boolean`
  - `factionFirstStrikeBonus(faction: RpgFactionState): number`
- Produces (`dashboard/src/lib/rpg/shared.ts`):
  - `RpgSettings.faction_roles: Record<string, RpgFaction>` (既定 `{}`、`normalizeRpgSettings` で `sanitizeFactionRoles` を通す)

- [ ] **Step 1: Write failing tests in `dashboard/src/lib/rpg/factions.test.ts`**

以下のケースをすべて検証するテストを書く：
- `factionOptions`:
  - 仮メン（`rank: 'new'`, 派閥ロールなし）→ `['none']`
  - 卒業済み（`rank: 'sub'` / `'main'`, 派閥ロールなし）→ `['colorless']`
  - 卒業済み＋炎ロール → `['fire']`
  - 複数派閥ロール → 重複排除して両方返し、`resolveFaction` は本人の選択を優先
  - **[Review Focus #1]** `downgraded: true` なら炎ロールや `main` ランクを持っていても `['none']` を返す
  - `rank: 'none'`（未設定/違反者）＋派閥ロールなし → `['none']`
  - 明示的な `colorless` ロール → `['colorless']`
- 全9派閥の定義確認：
  - `FACTION_DEFS.colorless.roleLabel === null` かつ `skill === null` かつ `symbol === '静かに秘めたる力'` かつ `perks?.length === 4`
  - `FACTION_DEFS.fairy.name === 'Ⅸ. 妖聖の派閥'` かつ `symbol === '幻想・自然・精霊・調和'` かつ `roleLabel === 'ヒール＋サポ'` かつ `perks?.length === 4` かつ `skill?.id === 'fac_fairy'`
  - 各派閥の `shopDiscountCategory`（`light: 'heal'`, `fire: 'attack'`, `ice: 'defense'`, `wind: 'explore'`, `earth: 'defense'`, 他 `null`）
  - 各派閥の `factionBonus` / `factionHealRate`（`light`・`fairy` が `1.15`、その他 `1`）/ `factionEndureOnce('earth') === true` / `factionFirstStrikeBonus('thunder') === 0.2`
  - 闇の3スタイル（`offense`: `atk: 4`, `magic`: `mag: 4`, `guard`: `def: 4, hp: 15`）と不正値の既定フォールバック（`'offense'`）
- `sanitizeFactionRoles` / `suggestFaction` / `normalizeRpgSettings({ faction_roles: ... })`

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/lib/rpg/factions.test.ts`
Expected: FAIL (module `./factions` not found).

- [ ] **Step 3: Implement `dashboard/src/lib/rpg/factions.ts` and add `faction_roles` to `dashboard/src/lib/rpg/shared.ts`**

- `factions.ts` に Spec セクション 4・5.1・5.2 の正確な文言・数値・フェーズ・スキル仕様をすべて実装する（職業廃止に伴い `combinedHealRate` は作らない）。
  - 固有スキルの計算係数（Spec 5.2）：
    - `fac_light`: `{ id: 'fac_light', name: '導きの光', mp: 8, kind: 'heal', target: 'self', power: 32, self_buff: 'atk', color: '#ffe58f', desc: 'HPを回復し、3ターン攻魔を20%上げる' }`
    - `fac_fire`: `{ id: 'fac_fire', name: '情熱の烈火', mp: 9, kind: 'attack', target: 'one', power: 22, hybrid: true, atk_scale: 0.9, mag_scale: 0.9, def_scale: 0.4, color: '#ff6a3d', desc: '物理と魔力の複合攻撃で大ダメージを与える' }`
    - `fac_ice`: `{ id: 'fac_ice', name: '静寂の氷槍', mp: 9, kind: 'attack', target: 'one', power: 24, mag_scale: 1.1, def_scale: 0.25, debuff: true, color: '#7dd3fc', desc: '魔力攻撃と同時に3ターン敵を弱体化させる' }`
    - `fac_thunder`: `{ id: 'fac_thunder', name: '閃光連撃', mp: 8, kind: 'attack', target: 'one', power: 18, hybrid: true, atk_scale: 0.5, mag_scale: 0.6, def_scale: 0.3, self_heal_pct: 0.12, color: '#fde047', desc: '攻撃しつつ自分のHPを最大HPの12%回復する' }`
    - `fac_wind`: `{ id: 'fac_wind', name: '自由の烈風', mp: 9, kind: 'attack', target: 'one', power: 14, hybrid: true, atk_scale: 0.6, mag_scale: 0, def_scale: 0.3, pct_hp: 0.12, color: '#6ee7b7', desc: '斬撃に加えて敵の現在HP12%の割合ダメージ' }`
    - `fac_earth`: `{ id: 'fac_earth', name: '大地の重圧', mp: 9, kind: 'attack', target: 'one', power: 0, pct_hp: 0.1, self_buff: 'def', color: '#d97706', desc: '現在HP10%の割合ダメージ＋3ターン被ダメ20%軽減' }`
    - `fac_dark`: `{ id: 'fac_dark', name: '虚無の侵食', mp: 10, kind: 'attack', target: 'one', power: 14, hybrid: true, atk_scale: 0.6, mag_scale: 0.6, def_scale: 0.35, pct_hp: 0.1, color: '#a855f7', desc: '複合攻撃＋敵の現在HP10%の割合ダメージ' }`
    - `fac_fairy`: `{ id: 'fac_fairy', name: '妖聖の祈り', mp: 8, kind: 'heal', target: 'self', power: 28, self_buff: 'def', color: '#f9a8d4', desc: 'HPを回復し、3ターン被ダメージを20%軽減する' }`
- `shared.ts` の `RpgSettings` / `DEFAULT_RPG_SETTINGS` / `normalizeRpgSettings` に `faction_roles` を追加する。

- [ ] **Step 4: Run tests to verify pass**

Run: `cd dashboard && npx vitest run src/lib/rpg/factions.test.ts src/lib/rpg/rpg.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add dashboard/src/lib/rpg/factions.ts dashboard/src/lib/rpg/factions.test.ts dashboard/src/lib/rpg/shared.ts
git commit -m "RPG派閥の定義・判定ロジックと設定項目を追加する"
```

---

### Task 2: Replace 職業 System Atomically + Faction DB Schema, Profile & Member API

既存の職業システム（`jobs.ts` / `JobRoles` / `RpgJob` / `rpg/job` API / クラフト・市場・ドロップの職業ボーナス / `job_roles` / `story.ts` 案内文）をこのタスクで一括撤去し、同時に派閥の DB スキーマ・`loadRpgProfile`・`saveRpgFaction`・`POST /rpg/faction` を導入する（全コミット時点で常に型・テストが緑になる構成）。

**Files:**
- Delete:
  - `dashboard/src/lib/rpg/jobs.ts`
  - `dashboard/src/lib/rpg/jobs.test.ts`
  - `dashboard/src/app/dashboard/[guild_id]/rpg/JobRoles.tsx`
  - `dashboard/src/app/dashboard/[guild_id]/rpg/JobRoles.test.tsx`
  - `dashboard/src/app/member/[guild_id]/RpgJob.tsx`
  - `dashboard/src/app/member/[guild_id]/RpgJob.test.tsx`
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/job/route.ts`
- Modify:
  - `dashboard/src/lib/rpg/shared.ts` (`job_roles` と `jobs` import を削除)
  - `dashboard/src/lib/rpg/server.ts` (`job` 系削除＋`faction` / `dark_style` 追加。`rpg_profiles.job` カラム自体は `DROP` しない)
  - `dashboard/src/lib/rpg/memberApi.ts` (`job` 削除＋`loadRoleKinds` メモ化と `downgraded` 追加＋`rankOfMember` 戻り値拡張)
  - `dashboard/src/lib/rpg/market.ts` & `dashboard/src/lib/rpg/market.test.ts` (`job` 引数・`jobFeePct` 削除)
  - `dashboard/src/lib/rpg/craftServer.ts` & `dashboard/src/lib/rpg/craftServer.test.ts` (`job` 引数・`jobRecipeInputs` 削除)
  - `dashboard/src/lib/rpg/pvpServer.ts:180-195` (`loadFighter` から `job_bonus` 参照を削除。Task 3 で派閥反映)
  - `dashboard/src/lib/rpg/game/engine.ts:32,802-808,3092-3100` (`RPG_JOB_LABELS` / `job_bonus` / `profile.job` 参照を削除。Task 4 で派閥反映)
  - `dashboard/src/lib/rpg/game/story.ts:309` (`商人の職業なら手数料が半分！` 文言を削除。406行目の NPC 名 `'吟遊詩人'` は残す)
  - `dashboard/src/app/dashboard/[guild_id]/rpg/page.tsx` (`JobRoles` セクションを一旦除去し、市場手数料ラベルから `。商人は半分` を削除。`export interface GuildRole` は `page.tsx` 内に移すか Task 5 で `FactionRoles.tsx` へ移す)
  - `dashboard/src/app/member/[guild_id]/RpgTab.tsx` (`RpgJob` の import・描画を除去。Task 6 で `RpgFaction` を配置)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/route.ts` (`downgraded` を `loadRpgProfile` へ渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/stats/route.ts` (`downgraded` を渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/inventory/route.ts` (`downgraded` を渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/learn/route.ts` (`downgraded` を渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/rewards/route.ts` (`downgraded` を渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/pvp/start/route.ts` (`downgraded` を渡す)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/craft/route.ts` (`job` / `jobRecipeInputs` 削除)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/market/route.ts` (`c.job()` 削除)
  - `dashboard/src/app/api/member/guilds/[guild_id]/rpg/drop/route.ts` (`jobDropLimit` / `c.job()` 削除)
- Create: `dashboard/src/app/api/member/guilds/[guild_id]/rpg/faction/route.ts`
- Test: `dashboard/src/lib/rpg/server.test.ts`

**Interfaces:**
- Consumes: Task 1 の `factions.ts` 全エクスポート、`RpgSettings.faction_roles`、`RoleKinds` (`@/lib/memberRoles`)
- Produces (`dashboard/src/lib/rpg/server.ts`):
  - `RpgProfileView`: `job` / `job_options` / `job_bonus` を持たず、以下を追加:
    - `faction: RpgFactionState`
    - `faction_options: RpgFactionState[]`
    - `faction_bonus: FactionBonus`
    - `faction_skill: FactionSkillSpec | null`
    - `dark_style: DarkStyle`
    - `endure_once: boolean`
    - `first_strike_bonus: number`
    - `heal_rate: number` (`factionHealRate(fs.faction)`)
  - `loadRpgProfile(pool, guildId, userId, settings, rank, roles = [], downgraded = false): Promise<RpgProfileView>`
  - `saveRpgAlloc(pool, guildId, userId, next, settings, rank, opts: { maxCost?: number; roles?: string[]; downgraded?: boolean } = {}): Promise<SaveAllocResult>`
  - `type SaveFactionResult = { ok: true; profile: RpgProfileView } | { ok: false; error: string; status: number }`
  - `saveRpgFaction(pool, guildId, userId, input: { faction?: unknown; dark_style?: unknown }, settings, rank, roles, downgraded = false): Promise<SaveFactionResult>`
- Produces (`dashboard/src/lib/rpg/memberApi.ts`):
  - `RpgMemberContext.downgraded: () => Promise<boolean>`（`loadRoleKinds` はリクエスト内でメモ化して1回だけ読む）
  - `rankOfMember` の戻り値型: `{ rank: RpgRank; roles: string[]; downgraded: boolean } | null`
- Produces (`POST /api/member/guilds/[guild_id]/rpg/faction`):
  - Request body: `{ faction?: RpgFaction; dark_style?: DarkStyle }`
  - Response: `200 { success: true, profile: RpgProfileView }` / `400 { error: string }`

- [ ] **Step 1: Update tests in `dashboard/src/lib/rpg/server.test.ts` (replace 職業 tests with 派閥 tests)**

以下のケースを追加：
- 卒業済み（`rank: 'main'`）＋派閥ロール無し → `p.faction === 'colorless'`, `p.faction_skill === null`
- 仮メン（`rank: 'new'`）＋派閥ロール無し → `p.faction === 'none'`
- **[Review Focus #1]** 派閥ロール所持でも `downgraded = true` → `p.faction === 'none'`, `p.faction_options === ['none']`, `p.faction_skill === null`
- 光派閥・妖聖派閥 → `p.heal_rate === 1.15`、その他は `1`
- 複数派閥ロール所持で `saveRpgFaction` が一覧内の派閥を保存し、一覧外の派閥は `400` で拒否する
- 闇派閥で `saveRpgFaction(..., { dark_style: 'magic' }, ...)` が保存され `faction_bonus.mag === 4` になり、他派閥時は `dark_style` 指定が `400` で拒否される（`faction` も `dark_style` も未指定なら `400`）
- `RPG_PROFILE_COLUMNS` に `faction` と `dark_style` が含まれ、既設スキーマ判定のパラメータに渡される
- `normalizeRpgSettings({})` に `faction_roles: {}` が含まれ `job_roles` が含まれないこと

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/lib/rpg/server.test.ts`
Expected: FAIL (`saveRpgFaction` not exported / `p.faction` undefined).

- [ ] **Step 3: Implement faction server/API layer and remove the old 職業 system**

- `server.ts`: `RPG_PROFILE_COLUMNS` に `'faction'`, `'dark_style'` を追加、`applyRpgSchemaDdl` に `ALTER TABLE rpg_profiles ADD COLUMN IF NOT EXISTS faction TEXT` / `dark_style TEXT` を追加（既存 `job` カラムは `DROP` しない）。`readFaction` と `saveRpgFaction` を実装し、`job` 系コード（`readJob` / `loadRpgJob` / `saveRpgJob`）を削除。
- `memberApi.ts`: 1リクエスト内で `loadRoleKinds(pool, guildId)` をメモ化し、`rank()` と `downgraded()` で共有。`rankOfMember` も `{ rank, roles, downgraded }` を返す。`job()` を削除。
- `market.ts` / `craftServer.ts` / `craft/route.ts` / `market/route.ts` / `drop/route.ts` から職業ボーナス・引数を削除し、対応するテスト（`market.test.ts` / `craftServer.test.ts`）を更新。
- `pvpServer.ts` / `engine.ts` / `story.ts` / `rpg/page.tsx` / `RpgTab.tsx` / `shared.ts` から旧職業参照を削除し、不要7ファイルを `rm` で削除。
- `dashboard/src/app/api/member/guilds/[guild_id]/rpg/faction/route.ts` を新設。

- [ ] **Step 4: Run full test suite & verify zero leftover job imports**

Run: `cd dashboard && npm test`
Expected: PASS（全テストファイル成功）。

- [ ] **Step 5: Commit**

```bash
git add -A dashboard/src/
git commit -m "既存の職業システムを廃止して派閥のDB保存・切り替えAPIへ置き換える"
```

---

### Task 3: Arena PvP Battle Engine & Server Integration

**Files:**
- Modify: `dashboard/src/lib/rpg/battle/pvp.ts:17-238`
- Modify: `dashboard/src/lib/rpg/pvpServer.ts:20-35,180-245`
- Test: `dashboard/src/lib/rpg/battle/pvp.test.ts`
- Test: `dashboard/src/lib/rpg/pvpServer.test.ts`

**Interfaces:**
- Consumes: Task 1 `FactionSkillSpec` / `RpgFactionState`, Task 2 `loadRpgProfile` / `RpgProfileView`
- Produces (`dashboard/src/lib/rpg/battle/pvp.ts`):
  - `PvpSpell` オプショナル項目追加: `hybrid?: boolean; atk_scale?: number; mag_scale?: number; def_scale?: number; pct_hp?: number; self_heal_pct?: number; self_buff?: 'atk' | 'def'; debuff?: boolean`
  - `PvpFighter` オプショナル項目追加: `faction?: RpgFactionState; endure_once?: boolean; first_strike_bonus?: number`
  - `PvpFighterState` オプショナル項目追加: `atk_buff_turns?: number; def_buff_turns?: number; debuff_turns?: number; endure_used?: boolean`
  - `PvpEvent` の `attack` に `endured?: boolean`、`spell` に `self_heal?: number; buff?: 'atk' | 'def'; debuff?: boolean; endured?: boolean` を追加
  - `buildFighter` 引数にオプショナル追加: `spd_bonus?: number; faction?: RpgFactionState; faction_skill?: FactionSkillSpec | null; endure_once?: boolean; first_strike_bonus?: number`

- [ ] **Step 1: Add failing tests to `dashboard/src/lib/rpg/battle/pvp.test.ts` and `pvpServer.test.ts`**

以下のケースを追加：
- `buildFighter` に `faction_skill` と `spd_bonus` を渡すと `spells` に固有スキルが追加され `spd` が増加する。
- 光（`fac_light`）：回復＋攻魔バフ（次ターンの攻撃ダメージが約1.2倍、回復魔法自体は上がらない）。
- 氷（`fac_ice`）：攻撃＋デバフ（対象からの与ダメ約0.85倍・対象への通常被ダメ約1.15倍）。
- バフ・デバフのターン減算：各ターン開始時に 1 減算され、付与ターン＋次 2 ターン有効・4 ターン目開始時に 0 になる（先攻・後攻どちらでも同じターン数）。
- 雷（`fac_thunder`）：攻撃＋最大HP12%の自己小回復イベント（`self_heal`）、かつ 1 ターン目の行動順で `first_strike_bonus: 0.2` が効く。
- **[Review Focus #4]** 風（`fac_wind`）・土（`fac_earth`）・闇（`fac_dark`）：割合ダメージが固定値（最小1、最大 `Math.floor(foe.maxhp * 0.15)`）、防御バフ・デバフを無視し、`guard` 中のみ半減される。
- **[Review Focus #3]** 土の `endure_once`：HP ≥ 2 から致死ダメで HP=1・`endured: true` が1回だけ発動し、HP=1 からの被弾や 2 回目の致死ダメでは 0 になり敗北する。
- **[Review Focus #2]** 旧形式（新オプショナル項目なし）の `PvpBattle` JSON を `resolveTurn` / `playVsAi` に渡してもエラー・`NaN` なしで正常動作する。
- `pvpServer.test.ts`：`startPvpMatch` で派閥ロールを持つ選手の `faction_skill`・`faction_bonus` が対戦者 `PvpFighter` に載る。
- （既存 `pvp.test.ts` の「職業（PvP）」テスト見出しを「派閥の回復倍率（PvP）」等に整える）

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/lib/rpg/battle/pvp.test.ts src/lib/rpg/pvpServer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement PvP combat extensions in `pvp.ts` and `pvpServer.ts`**

- `pvp.ts`:
  - `resolveTurn` の最初（`guard` 処理の前・降参判定の後）で両者の `atk_buff_turns` / `def_buff_turns` / `debuff_turns` を `Math.max(0, (v ?? 0) - 1)` 減算する。
  - `s.turn === 0`（1ターン目）の行動順比較で `spd * (1 + (first_strike_bonus ?? 0))` を適用する。
  - ダメージ計算：通常攻撃・攻撃魔法の基礎ダメージに攻撃側の `atk_buff_turns > 0 ? 1.2 : 1`・`debuff_turns > 0 ? 0.85 : 1`、防御側の `def_buff_turns > 0 ? 0.8 : 1`・`debuff_turns > 0 ? 1.15 : 1` を乗算。`pct_hp` がある場合は `Math.max(1, Math.min(Math.max(1, Math.floor(foe.maxhp * 0.15)), Math.round(foe.hp * sp.pct_hp)))` を別途計算して合算（`guard` のみ両方を半減）。
  - `hurt(target, dmg)` は `target.endure_once && !target.endure_used && target.hp >= 2 && applied >= target.hp` のとき `target.hp = 1`, `target.endure_used = true` にして `{ dmg: applied, endured: true }` を返す。
  - `chooseAiMove` で `pct_hp`・`hybrid`・`debuff`・`self_buff` 付きスキルを評価できるようにする。
- `pvpServer.ts`: `RankOf` の型に `downgraded?: boolean` を追加し、`loadFighter` で `p.faction_bonus`（`hp`/`atk`/`mag`/`def`/`spd`）・`p.faction`・`p.faction_skill`・`p.endure_once`・`p.first_strike_bonus` を `buildFighter` に渡す。

- [ ] **Step 4: Run tests to verify pass**

Run: `cd dashboard && npx vitest run src/lib/rpg/battle/pvp.test.ts src/lib/rpg/pvpServer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add dashboard/src/lib/rpg/battle/pvp.ts dashboard/src/lib/rpg/battle/pvp.test.ts dashboard/src/lib/rpg/pvpServer.ts dashboard/src/lib/rpg/pvpServer.test.ts
git commit -m "闘技場PvPに派閥パッシブと固有スキルを反映する"
```

---

### Task 4: 2D Story RPG Engine Integration

**Files:**
- Modify: `dashboard/src/lib/rpg/game/engine.ts:486-523,800-836,1990-2027,2131-2220,2398-2516,3085-3144`
- Test: `dashboard/src/lib/rpg/game/engineFaction.test.ts`

**Interfaces:**
- Consumes: Task 1 `FACTION_DEFS`, `FactionSkillSpec`, Task 2 `RpgProfileView`, Task 3 `PvpEvent` 新フィールド
- Produces: 2D RPG 内の `stats()`, `spells()`, `spellDef()`, ソロ戦闘・PvP演出・ステータス画面の派閥対応

- [ ] **Step 1: Write failing tests in `dashboard/src/lib/rpg/game/engineFaction.test.ts`**

`Game.prototype` のメソッドを軽量モックオブジェクトに対して呼ぶ（`engineSpells.test.ts` と同じ手法）テストを書く：
- `stats()` は `profile.faction_bonus`（`hp`, `atk`, `mag`, `def`, `spd`）を加算するが、`this.bonus`（`enemyScales` に渡す値）には含めない。
- `spells()` と `spellDef()` が `profile.faction_skill`（例：`fac_light`）を返す。
- **[Review Focus #4]** `playerTurn` で `fac_wind` を使ったとき、通常敵は `maxhp * 0.20` 上限、ボス（`b.boss === true`）は `maxhp * 0.08` 上限の割合ダメージが乗り、HP 1 の敵でも最低 1 ダメージになる。
- `playerTurn` で `fac_light` を使うと `b.pAtkBuff === 3`、`fac_ice` で `enemy.debuffTurns === 3`、`fac_thunder` で自己HP回復、`fac_fairy` で `b.pDefBuff === 3` になる。
- **[Review Focus #3]** `enemiesTurn` で `b.pDefBuff > 0` なら被ダメ約0.8倍、`enemy.debuffTurns > 0` なら物理・ボス魔法スキルとも与ダメ約0.85倍、`endure_once: true` なら HP ≥ 2 からの致死ダメージで 1 回だけ HP = 1 で耐え、HP = 1 からの追撃では 0 になる。

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/lib/rpg/game/engineFaction.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement 2D engine faction integration in `dashboard/src/lib/rpg/game/engine.ts`**

- `BEnemy` に `debuffTurns?: number`、`BattleState` に `pAtkBuff?: number; pDefBuff?: number; endureUsed?: boolean` を追加。
- `stats()` で `this.o.profile?.faction_bonus`（`hp`, `atk`, `mag`, `def`, `spd`）を加算し、`get bonus()` には含めない（`enemyScales` に影響させない）。
- `spells()` / `spellDef()` に `this.o.profile?.faction_skill` を組み込む。
- `fight()` のターン開始時に `b.pAtkBuff` / `b.pDefBuff` / 各敵の `debuffTurns` を 1 減算し、1 ターン目の先攻判定で `first_strike_bonus` を `st.spd` に乗算する。
- `playerTurn()` に `FactionSkillSpec` 対応（攻魔バフ、防御バフ、敵デバフ、複合攻撃、上限付き固定割合ダメージ、自己小回復）と通常攻撃/魔法へのバフ・デバフ倍率を追加する。
- `enemiesTurn()` に防御バフ（×0.8）、敵デバフ（×0.85、魔法スキル `sk.power` 含む）、土の「不動の加護」（HP ≥ 2 から致死ダメで HP=1・メッセージ表示、1戦闘1回）を追加する。
- PvP 演出ループ（lines 1991-2026）に `e.buff`・`e.debuff`・`e.self_heal`・`e.endured` のメッセージ演出を追加する。
- `drawStatus()` で `faction !== 'none'` のとき `FACTION_DEFS[faction].shortName`（`'none'` なら `学生`）を表示し、派閥補正があれば表示する。

- [ ] **Step 4: Run tests to verify pass**

Run: `cd dashboard && npx vitest run src/lib/rpg/game/engineFaction.test.ts src/lib/rpg/game/engineSpells.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add dashboard/src/lib/rpg/game/engine.ts dashboard/src/lib/rpg/game/engineFaction.test.ts
git commit -m "2Dストーリー戦闘と闘技場演出に派閥パッシブ・固有スキルを反映する"
```

---

### Task 5: Admin Dashboard Faction Role Settings UI

**Files:**
- Create: `dashboard/src/app/dashboard/[guild_id]/rpg/FactionRoles.tsx`
- Modify: `dashboard/src/app/dashboard/[guild_id]/rpg/page.tsx`
- Test: `dashboard/src/app/dashboard/[guild_id]/rpg/FactionRoles.test.tsx`

**Interfaces:**
- Consumes: Task 1 `RPG_FACTIONS`, `FACTION_DEFS`, `suggestFaction`, `type RpgFaction` (`@/lib/rpg/factions`)
- Produces: `export interface GuildRole`, `FactionRoles({ guildId, roles, value, onChange })` コンポーネント

- [ ] **Step 1: Write failing tests in `dashboard/src/app/dashboard/[guild_id]/rpg/FactionRoles.test.tsx`**

以下を検証：
- `@everyone`（`id === guildId`）と `managed: true` ロールは一覧から除外される。
- ロール名（例：「炎の騎士」「無色の庭」「妖聖」）から提案チップが表示され、「案を当てはめる」ボタンで一括反映される。
- セレクトに全9派閥（無色の庭・妖聖含む）が並び、変更すると `onChange` が更新後のマップで呼ばれる。

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/app/dashboard/\[guild_id\]/rpg/FactionRoles.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `FactionRoles.tsx` and wire into `dashboard/src/app/dashboard/[guild_id]/rpg/page.tsx`**

- `FactionRoles.tsx` を Spec セクション 7 のテキストスケッチ通りに実装（仮メン・評価落ち＝未所属(学生)、卒業済みロール無し＝無色の庭、妖聖は確定済み・無色の庭のみ基本能力準備中の旨が分かるラベル）。
- `page.tsx` に `<Section icon={Shield} title="派閥（ロール連動）">` で `FactionRoles` を配置し、`value={s.faction_roles}` / `onChange={(v) => set('faction_roles', v)}` を接続する。

- [ ] **Step 4: Run tests to verify pass**

Run: `cd dashboard && npx vitest run src/app/dashboard/\[guild_id\]/rpg/FactionRoles.test.tsx src/app/dashboard/\[guild_id\]/rpg/page.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add dashboard/src/app/dashboard/\[guild_id\]/rpg/FactionRoles.tsx dashboard/src/app/dashboard/\[guild_id\]/rpg/FactionRoles.test.tsx dashboard/src/app/dashboard/\[guild_id\]/rpg/page.tsx
git commit -m "管理ダッシュボードのRPG設定に派閥ロール設定を追加する"
```

---

### Task 6: Member RPG Faction Card (`RpgFaction.tsx`) & Full Verification

**Files:**
- Create: `dashboard/src/app/member/[guild_id]/RpgFaction.tsx`
- Modify: `dashboard/src/app/member/[guild_id]/RpgTab.tsx`
- Test: `dashboard/src/app/member/[guild_id]/RpgFaction.test.tsx`

**Interfaces:**
- Consumes: Task 1 `FACTION_DEFS`, `DARK_STYLES`, `DARK_STYLE_LABELS`, Task 2 `POST /api/member/guilds/[guild_id]/rpg/faction`, `RpgProfileView`, `clearRpgInfoCache`
- Produces: `RpgFaction({ guildId, profile, onChange })` コンポーネント

- [ ] **Step 1: Write failing tests in `dashboard/src/app/member/[guild_id]/RpgFaction.test.tsx`**

以下を検証：
- `light` 派閥：派閥名・象徴・基本能力（バフ＋ヒール）・第1弾効果（回復+15%・導きの光）・特典4件と `第2弾予定` / `第3弾予定` バッジが表示される。
- `colorless` 派閥：象徴と特典4件が表示され、基本能力欄に `準備中` バッジが表示される。
- `fairy` 派閥：象徴（幻想・自然・精霊・調和）・基本能力（ヒール＋サポ）・第1弾効果・専用購買特権4件（`第2弾予定` バッジ）が表示される。
- `dark` 派閥：戦闘スタイルボタン（剛撃・深淵・影守）が表示され、クリックで `POST /api/member/guilds/[guild_id]/rpg/faction` に `{ dark_style: 'magic' }` が送られ `onChange` が呼ばれる。
- 複数派閥ロール時（`faction_options: ['fire', 'ice']`）：プルダウンで切り替えられ、`{ faction: 'ice' }` が送信される。
- `none`（未所属・学生）：未所属メッセージが表示される。
- **[Review Focus #5]** キャッシュされた旧 `profile`（`faction` 等が `undefined`）を渡しても例外を出さず「未所属（学生）」表示になる。

- [ ] **Step 2: Run test to verify it fails**

Run: `cd dashboard && npx vitest run src/app/member/\[guild_id\]/RpgFaction.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `RpgFaction.tsx` and wire into `RpgTab.tsx`**

- `RpgFaction.tsx` を Spec セクション 7 に沿って実装。操作成功時に `clearRpgInfoCache(guildId)` と `onChange?.(d.profile)` と `toast.success(...)` を呼ぶ。
- `RpgTab.tsx` に `{info.profile && <RpgFaction guildId={guildId} profile={info.profile} onChange={onProfile} />}` を配置する。

- [ ] **Step 4: Run full test suite & Next.js production build**

Run:
```bash
cd dashboard && npm test
cd dashboard && npm run build
```
Expected: All test files PASS, `npm run build` exits 0 with zero TypeScript or Next.js errors. If `dashboard/next-env.d.ts` was modified by `next build`, revert it with `git checkout -- dashboard/next-env.d.ts`.

- [ ] **Step 5: Commit**

```bash
git add dashboard/src/app/member/\[guild_id\]/RpgFaction.tsx dashboard/src/app/member/\[guild_id\]/RpgFaction.test.tsx dashboard/src/app/member/\[guild_id\]/RpgTab.tsx
git commit -m "メンバー画面のRPGタブに派閥カードと切り替えUIを追加する"
```
