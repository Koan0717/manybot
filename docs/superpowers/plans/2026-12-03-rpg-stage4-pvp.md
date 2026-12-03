# RPG 段階4: PvP（闘技場・非同期）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 学院の闘技場で、他のメンバー（の能力・装備・魔法をコンピューターが動かす相手）と対戦でき、勝敗がサーバーで決まり戦績とランキングに残る。

**Architecture:** 戦闘ルールは `lib/rpg/battle/` の純粋な関数（種つき乱数、DOM・DB なし）。サーバーは対戦を `rpg_pvp_matches` に持ち、1ターンごとにプレイヤーの行動を受けて `resolveTurn` で計算し、出来事（events）だけ返す。ブラウザ（ゲーム）は events を演出するだけ。将来のリアルタイム対戦（B）は `resolveTurn(state, moveA, moveB)` の上に「2人の行動を集める仕組み」を足すだけで作れる。

**Tech Stack:** Next.js 14 app router, pg, vitest, @testing-library/react, canvas のゲームエンジン（engine.ts）

**Spec:** docs/superpowers/specs/2026-12-03-rpg-server-integration-design.md（6.4）

## Global Constraints

- PvP の強さは「VC 振り分けの上乗せ ＋ サーバー装備の上乗せ ＋ 魔導書の魔法」と、属性の決まった基本能力だけ。ストーリーのレベル・装備・魔法・回復薬は使わない。
- 属性の Lv1 の魔法（ATTRS[attr].spells の lv === 1）は全員が使える。
- 勝敗の計算はサーバー。乱数の状態（rng）はブラウザに渡さない。
- RPG を始めた人（rpg_saves がある人）なら誰でも参加できる。「挑戦を受けない」（pvp_opt_out）がオンの人は相手の一覧に出ず、オンのままでは自分も挑めない。
- 同じ相手への挑戦は1日 `pvp_daily_per_opponent` 回まで（初期値 3、1〜20、日本時間で区切る）。
- 結果は `rpg_pvp_matches` と `user_game_stats`（game_type `'rpg_pvp'`）に書く。挑んだ側も挑まれた側も勝ち・負けが付く。ランキングは勝ち数、同じなら勝率。
- 勝っても通貨・持ち物は増えない。
- 画面の言葉はやさしい日本語。

## Review Focus

1. 書きかえた通信（他人の match_id、終わった対戦、持っていない魔法、MP 不足、知らない行動）で勝ちを増やせない — サーバーが断る。
2. 対戦の途中で抜けて次を始めると、前の対戦は負けになる（負けを消せない）。
3. 1日の回数制限が同時に何度も挑んでもすり抜けられない（挑む人ごとのロック）。
4. 相手がサーバーを抜けた・「挑戦を受けない」にした・セーブを消したときは挑めない。
5. どちらも倒れないまま長引いたら上限ターンで終わる（HP の割合で勝敗、同じなら引き分け）。

---

### Task 1: 共通の戦闘ルール `lib/rpg/battle/`

**Files:**
- Create: `dashboard/src/lib/rpg/battle/rng.ts`, `dashboard/src/lib/rpg/battle/pvp.ts`
- Test: `dashboard/src/lib/rpg/battle/pvp.test.ts`

**Interfaces:**
- Produces:
  - `class SeededRng { constructor(state: number); state: number; next(): number }`（mulberry32、[0,1)）
  - `PVP_BASE_LEVEL = 10`, `PVP_MAX_TURNS = 30`
  - `interface PvpSpell { id; name; mp; kind: 'attack'|'heal'; power; color }`
  - `interface PvpFighter { user_id; name; attr: RpgAttr; maxhp; maxmp; atk; def; mag; spd; spells: PvpSpell[] }`
  - `interface PvpFighterState extends PvpFighter { hp; mp; guard: boolean }`
  - `type PvpSide = 'a'|'b'`; `interface PvpBattle { v: 1; turn; rng: number; a; b; over: boolean; winner: PvpSide|'draw'|null }`
  - `type PvpMove = {kind:'attack'}|{kind:'guard'}|{kind:'spell'; spell_id: string}|{kind:'surrender'}`
  - `type PvpEvent = {t:'attack'; by; dmg; crit} | {t:'miss'; by} | {t:'spell'; by; spell_id; name; color; dmg?; heal?} | {t:'guard'; by; mp} | {t:'surrender'; by} | {t:'timeout'} | {t:'end'; winner}`
  - `buildFighter(p: { user_id; name; attr; bonus: RpgAlloc; learned: RpgLearnedSpell[] }): PvpFighter`
  - `startBattle(a: PvpFighter, b: PvpFighter, seed: number): PvpBattle`
  - `sanitizeMove(f: PvpFighterState, raw: unknown): PvpMove | null`
  - `chooseAiMove(self: PvpFighterState, foe: PvpFighterState, rng: SeededRng): PvpMove`
  - `resolveTurn(s: PvpBattle, moveA: PvpMove, moveB: PvpMove): { state: PvpBattle; events: PvpEvent[] }`（入力を変えない）
  - `playVsAi(s: PvpBattle, moveA: PvpMove): { state; events }`（b の行動を AI が s.rng で選ぶ）

Rules (values fixed here):
- 基本能力 = `statsAt(attr, PVP_BASE_LEVEL)`。maxhp = hp + bonus.hp、atk/mag/def に bonus を足す。どれも最低 1。
- 物理: 回避 `clamp((守る側spd − 攻める側spd)×0.01, 0.03, 0.2)`、会心 7%（×1.8）、`max(1, round((atk − def×0.5) × (0.85+r×0.3) × crit))`。
- 攻撃魔法: `max(1, round((power + mag×1.1 − def×0.25) × (0.9+r×0.2)))`。回復: `round(power + mag×0.8)`（最大 HP まで）。
- 防御: そのターン受けるダメージ半分（切り上げ、最低 1）、MP を `ceil(maxmp×0.1)` 回復。防御と降参はいつも先。それ以外は `a.spd×(0.8+r×0.4) >= b.spd×(0.8+r×0.4)` で a が先。
- 倒れた側は動かない。ターンの終わりで turn+1、`turn >= PVP_MAX_TURNS` なら timeout → HP 割合が高い方の勝ち、同じなら draw。
- AI: HP 40% 未満で使える回復魔法があり r<0.8 → 回復。r<0.08 → 防御。使える攻撃魔法の見込み（power+mag×1.1−def×0.25）が物理（atk−def×0.5）の 1.1 倍を超え r<0.85 → 一番強い魔法。ほかは攻撃。

- [ ] **Step 1: Write failing tests** `pvp.test.ts`: SeededRng は同じ種で同じ列; buildFighter（fire, bonus atk+5、学んだ魔法が spells に入り、Lv1 の fire がある、water は aqua と heal）; 同じ種・同じ行動なら resolveTurn の結果が同じ; 入力の state を変えない; MP 不足・持っていない魔法・知らない kind は sanitizeMove が null; 防御でダメージ半分・MP 回復; 降参で相手の勝ち; HP 0 で end; 30 ターンで timeout（HP 割合で勝ち、同じなら draw）; 終わった対戦に resolveTurn しても変わらない（events 空）; chooseAiMove は MP の足りない魔法を選ばない。
- [ ] **Step 2: Run** `npx vitest run src/lib/rpg/battle` — Expected: FAIL（モジュールなし）
- [ ] **Step 3: Implement** rng.ts / pvp.ts
- [ ] **Step 4: Run** — Expected: PASS
- [ ] **Step 5: Commit** `RPG: PvP の共通の戦闘ルールを足す`

### Task 2: サーバー（テーブル・設定・対戦）

**Files:**
- Modify: `lib/rpg/server.ts`（rpg_pvp_matches、rpg_profiles.pvp_opt_out）, `lib/rpg/shared.ts`（`pvp_daily_per_opponent` 3, 1〜20）
- Create: `lib/rpg/pvpServer.ts`
- Test: `lib/rpg/pvpServer.test.ts`, `lib/rpg/rpg.test.ts`（設定）

**Interfaces:**
- Consumes: Task 1 の全部。`loadRpgProfile`, `recordGameResult`, `ensureCasinoTables`, `withTransaction`.
- Produces:
  - `type RankOf = (userId: string) => Promise<RpgRank | null>`（null = サーバーにいない）
  - `interface PvpView { match_id: string; turn; me: PvpFighterState; foe: PvpFighterState; over; result: 'win'|'lose'|'draw'|null }`
  - `pvpOverview(pool, g, me, settings): Promise<{ opt_out; record: {wins; losses; draws}; opponents: {user_id; name; attr; wins; losses; left_today}[]; ranking: {user_id; name; wins; losses; rate}[]; active: PvpView | null; daily_limit }>`
  - `setPvpOptOut(pool, g, me, value: boolean)`
  - `startPvpMatch(pool, g, me, opponentId: unknown, settings, myRank, rankOf): Promise<{ok:true; view: PvpView} | Fail>`
  - `pvpAct(pool, g, me, matchId: unknown, rawMove: unknown): Promise<{ok:true; events: PvpEvent[]; view: PvpView} | Fail>`
- Table: `rpg_pvp_matches (id BIGSERIAL PK, guild_id, challenger_id, opponent_id BIGINT, state JSONB, status TEXT 'active'|'done', winner TEXT, created_at, updated_at)` + index (guild_id, challenger_id, created_at).
- 相手の振り分けが VC レベルより多いときは上乗せなし（loadRpgProfile の白紙戻しと同じ）。
- 新しい対戦を始めると、自分の active な対戦は負けで終わる（相手に勝ちが付く）。1日の回数は `pg_advisory_xact_lock(hashtext('pvp:'||g||':'||me))` の中で数える。

- [ ] **Step 1: Failing tests** — fakePool で: 自分には挑めない(400); 相手が opt_out/セーブなし(404); 相手が rankOf=null(404); 自分が opt_out(400); 1日の上限(429、文言「今日は」); ロックの SQL が出る; 前の active を負けで閉じて戦績を2人に書く; act: 他人/なし(404), done(409), 変な行動(400), 勝ったら status done と戦績（挑んだ側 win・相手 loss）; view に rng が無い; overview の active。設定 `pvp_daily_per_opponent` の初期値と範囲。
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npx vitest run src/lib/rpg` — PASS
- [ ] **Step 5: Commit** `RPG: PvP の対戦をサーバーで計算する`

### Task 3: API・メンバー画面・運営設定

**Files:**
- Create: `app/api/member/guilds/[guild_id]/rpg/pvp/route.ts`（GET overview / POST {opt_out}）, `.../rpg/pvp/start/route.ts`（POST {opponent_id}）, `.../rpg/pvp/act/route.ts`（POST {match_id, move}）
- Create: `app/member/[guild_id]/RpgArena.tsx`（戦績、挑戦を受けない切り替え、ランキング上位10）; Modify `RpgTab.tsx` で表示
- Modify: `app/dashboard/[guild_id]/rpg/page.tsx`（「闘技場」欄: 同じ相手に1日に挑める回数）
- Test: `app/member/[guild_id]/RpgTab.test.tsx`（闘技場カード: 戦績表示・切り替えで POST）

- rankOf は `botRequest('/guilds/g/members/u')` → `rankOf(member.roles, loadRoleKinds)`、404/403 なら null。
- [ ] Steps: failing component test → implement → `npx vitest run` + `npx tsc --noEmit -p .` → commit `RPG: 闘技場の API とメンバー画面・設定を足す`

### Task 4: ゲームの闘技場

**Files:**
- Modify: `lib/rpg/game/maps.ts`（`arena` マップ、受付 `arena_clerk`、訓練場の上の壁に入口）, `lib/rpg/game/story.ts`（`arena_clerk` → `g.arena()`）, `lib/rpg/game/engine.ts`（RpgServerApi に `pvp?`, `pvpStart?`, `pvpOptOut?`, `pvpAct?`; `arena()` と `pvpFight(view)`; BEnemy に相手の見た目; 戦闘の上の窓を PvP の HP/MP に）, `app/member/[guild_id]/rpg/page.tsx`（フック）
- Test: `lib/rpg/game/maps.test.ts`（arena と訓練場が行き来できる・受付がいる）

- 受付: 「挑む」「戦績とランキング」「挑戦を受けない: オン/オフ」「やめる」。終わっていない対戦があれば続きから。
- 戦闘コマンド: こうげき / まほう / ぼうぎょ / こうさん（確認あり）。ストーリーの HP/MP は変えない。
- [ ] Steps: failing map test → implement → vitest + tsc + `next build` → ブラウザで入場→挑戦→決着を確認 → commit `RPG: ゲームに闘技場を足す`
