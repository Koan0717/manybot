# RPG 段階1: VC ポイントの振り分けと強さに合わせた難しさ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** VC レベルに応じたポイントを体力・攻撃力・魔力・防御力に振り分けられるようにし、その上乗せをストーリーに反映しつつ、強さと戦いぶりに合わせて敵を強くする。

**Architecture:** ポイントの計算・検査・難しさの式は DOM を使わない純粋な関数（`lib/rpg/stats.ts`, `lib/rpg/difficulty.ts`）に置き、サーバー（`lib/rpg/server.ts` + member API）とブラウザ（`game/engine.ts`, メンバー画面）の両方から使う。振り分けはサーバーの新テーブル `rpg_profiles` に保存し、使えるポイントは毎回 `users.vc_level` から計算する。挑戦度はストーリー専用なのでセーブ（`RpgSave`）に持つ。

**Tech Stack:** Next.js 14 (app router), TypeScript, pg, vitest。

**Spec:** `docs/superpowers/specs/2026-12-03-rpg-server-integration-design.md`（6.1 と 6.2.1）

**全体の段階（このファイルは段階1のみ）:** ①VC ポイント（本計画）→ ②持ち物・運営ショップ・イベント報酬 → ③クラフト → ④PvP → ⑤職業・市場・従業員/統括。②以降はそれぞれ前の段階が動いてから別の計画ファイルにする。

## Global Constraints

- コメント・画面の文言は日本語。既存の RPG ファイルと同じく、やさしい言葉で書く。
- 整形: `npx prettier --single-quote --print-width 160 --trailing-comma es5 --object-wrap collapse --write <files>`（リポジトリに設定ファイルが無いので、必ずこのオプションで）。
- テスト: `cd dashboard && npx vitest run src/lib/rpg`。型: `npx tsc --noEmit -p .`。
- コミット前に `git checkout next-env.d.ts`（ビルドで書きかわるため）。コミットの末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と `Claude-Session: https://claude.ai/code/session_01CFGvrTe5mP3XAdnxKwKhMp`。
- 初期値（spec 6.1）: 1レベルあたり **3** ポイント、振り直し **1000**、1ポイントあたり 体力 **+5**（最大HP）・攻撃力 **+1**・魔力 **+1**・防御力 **+1**。すべて RPG 設定で変更可。
- もらえるポイント合計 = `(vc_level - 1) × points_per_level`。
- 通貨の増減は `withTransaction` の中で、`balance >= 値段` を条件にした `UPDATE` で行う。
- 既存のセーブ・受け取り済みの節目の報酬を壊さない（新しい項目は無ければ初期値）。

## Review Focus

1. `users` に行が無い人（Bot がまだ記録していない）→ VC レベル 1 として 0 ポイント。エラーにしない。（Task 2 のテスト）
2. VC レベルがリセットされて振り分けが使えるポイントを超えた → 無料で白紙に戻り、1回だけお知らせが出る。（Task 2）
3. 振り直し（どれかを減らす）で残高が足りない → 何も変わらず「通貨が足りません」。減らさず足すだけなら無料。（Task 1, 2）
4. 送られた振り分けに負の数・小数・文字列・巨大な数・余計なキー → 正しく丸めるか拒否する。（Task 1）
5. 古いセーブ（`challenge` が無い）を読む → 挑戦度 0 で今までどおり遊べる。（Task 3）

---

### Task 1: ポイントと難しさの純粋な関数・設定項目

**Files:**
- Create: `dashboard/src/lib/rpg/stats.ts`
- Create: `dashboard/src/lib/rpg/difficulty.ts`
- Modify: `dashboard/src/lib/rpg/shared.ts`（`RpgSettings` / `DEFAULT_RPG_SETTINGS` / `normalizeRpgSettings`、`RpgSave` / `sanitizeRpgSave`）
- Test: `dashboard/src/lib/rpg/stats.test.ts`, `dashboard/src/lib/rpg/difficulty.test.ts`

**Interfaces:**
- Produces（`stats.ts`）:
  - `export const RPG_STAT_KEYS = ['hp', 'atk', 'mag', 'def'] as const; export type RpgStatKey`
  - `export type RpgAlloc = Record<RpgStatKey, number>`
  - `export const EMPTY_ALLOC: RpgAlloc`（全部 0）
  - `export function availablePoints(vcLevel: number, perLevel: number): number` — `max(0, floor(vcLevel) - 1) * perLevel`。vcLevel が数でなければ 1 扱い。
  - `export function sanitizeAlloc(raw: unknown): RpgAlloc | null` — 4つのキーだけ読む。各値は 0 以上の整数（0〜100000）。整数でない・負・数でない値があれば `null`。オブジェクトでなければ `null`。余計なキーは無視。
  - `export function allocTotal(a: RpgAlloc): number`
  - `export function allocBonus(a: RpgAlloc, gain: RpgAlloc): RpgAlloc` — キーごとに `a[k] * gain[k]`
  - `export type AllocChange = { ok: true; cost: number } | { ok: false; error: string }`
  - `export function planAllocChange(current: RpgAlloc, next: RpgAlloc, available: number, reallocCost: number): AllocChange` — 合計が available を超えたら `{ok:false, error:'ポイントが足りません'}`。どれか1つでも current より減っていれば cost = reallocCost、そうでなければ 0。
- Produces（`difficulty.ts`）:
  - `export function strengthScale(base: { maxhp: number; atk: number; mag: number; def: number }, bonus: RpgAlloc): number` — 上乗せ前後の比を平均した値（1 以上）。式: `((hp+bhp)/hp + (atk+mag+batk+bmag)/(atk+mag) + (def+bdef)/def) / 3`。分母が 0 以下のときはその項を 1 とする。
  - `export const MAX_CHALLENGE = 5`
  - `export interface ChallengeState { challenge: number; streak: number }`
  - `export interface BattleOutcome { result: 'win' | 'lose' | 'escape'; turns: number; hpLostRatio: number }`
  - `export function nextChallenge(s: ChallengeState, o: BattleOutcome): ChallengeState` — 楽勝（win かつ turns ≤ 3 かつ hpLostRatio < 0.15）なら streak+1、streak が 3 になったら challenge+1（上限 MAX_CHALLENGE）して streak 0。lose なら challenge-1（下限 0）、streak 0。それ以外の win は streak 0。escape は変えない。
  - `export function challengeEnemyRate(challenge: number): number` — `1 + 0.15 * challenge`
  - `export function challengeRewardRate(challenge: number): number` — `1 + 0.1 * challenge`（経験値・ゴールド・ドロップ確率にかける）
- Produces（`shared.ts`）:
  - `RpgSettings` に `points_per_level: number`（初期値 3、0〜20）、`realloc_cost: number`（初期値 1000、0〜`MAX_RPG_REWARD`）、`stat_gain: RpgAlloc`（初期値 `{hp:5, atk:1, mag:1, def:1}`、hp は 1〜50、ほかは 1〜10）。
  - `RpgSave` に `challenge: number`（0〜MAX_CHALLENGE、初期値 0）、`streak: number`（0〜10、初期値 0）。

- [ ] **Step 1: 失敗するテストを書く**

`stats.test.ts`:
```ts
it('もらえるポイントは (VCレベル-1)×1レベルあたり', () => {
  expect(availablePoints(1, 3)).toBe(0);
  expect(availablePoints(11, 3)).toBe(30);
  expect(availablePoints(NaN as any, 3)).toBe(0);
});
it('おかしな振り分けは null', () => {
  expect(sanitizeAlloc({ hp: -1, atk: 0, mag: 0, def: 0 })).toBeNull();
  expect(sanitizeAlloc({ hp: 1.5, atk: 0, mag: 0, def: 0 })).toBeNull();
  expect(sanitizeAlloc({ hp: '3', atk: 0, mag: 0, def: 0 })).toBeNull();
  expect(sanitizeAlloc('x')).toBeNull();
  expect(sanitizeAlloc({ hp: 2, atk: 1, extra: 9 })).toEqual({ hp: 2, atk: 1, mag: 0, def: 0 });
});
it('足すだけなら無料、減らすと振り直しの値段', () => {
  const cur = { hp: 2, atk: 1, mag: 0, def: 0 };
  expect(planAllocChange(cur, { hp: 3, atk: 1, mag: 1, def: 0 }, 6, 1000)).toEqual({ ok: true, cost: 0 });
  expect(planAllocChange(cur, { hp: 0, atk: 3, mag: 0, def: 0 }, 6, 1000)).toEqual({ ok: true, cost: 1000 });
  expect(planAllocChange(cur, { hp: 5, atk: 2, mag: 0, def: 0 }, 6, 1000).ok).toBe(false);
});
it('上乗せは ポイント×上がり幅', () => {
  expect(allocBonus({ hp: 2, atk: 1, mag: 0, def: 3 }, { hp: 5, atk: 1, mag: 1, def: 1 })).toEqual({ hp: 10, atk: 1, mag: 0, def: 3 });
});
```
`difficulty.test.ts`:
```ts
it('上乗せが無ければ 1', () => expect(strengthScale({ maxhp: 40, atk: 10, mag: 10, def: 8 }, EMPTY_ALLOC)).toBe(1));
it('上乗せが大きいほど大きい', () => {
  const s = strengthScale({ maxhp: 40, atk: 10, mag: 10, def: 8 }, { hp: 40, atk: 10, mag: 10, def: 8 });
  expect(s).toBeCloseTo(2);
});
it('楽勝3回で挑戦度+1、負けると-1', () => {
  const easy = { result: 'win', turns: 2, hpLostRatio: 0.05 } as const;
  let s = { challenge: 0, streak: 0 };
  s = nextChallenge(s, easy); s = nextChallenge(s, easy);
  expect(s).toEqual({ challenge: 0, streak: 2 });
  s = nextChallenge(s, easy);
  expect(s).toEqual({ challenge: 1, streak: 0 });
  expect(nextChallenge(s, { result: 'lose', turns: 5, hpLostRatio: 1 })).toEqual({ challenge: 0, streak: 0 });
  expect(nextChallenge({ challenge: 0, streak: 0 }, { result: 'lose', turns: 5, hpLostRatio: 1 }).challenge).toBe(0);
  expect(nextChallenge({ challenge: 5, streak: 2 }, easy).challenge).toBe(5);
});
```
`rpg.test.ts`（既存の「RPG の設定・セーブデータ」に追加）:
```ts
it('新しい設定項目の初期値と範囲', () => {
  const s = normalizeRpgSettings({ points_per_level: 999, realloc_cost: -5, stat_gain: { hp: 0, atk: 99 } });
  expect(s.points_per_level).toBe(20);
  expect(s.realloc_cost).toBe(0);
  expect(s.stat_gain).toEqual({ hp: 1, atk: 10, mag: 1, def: 1 });
  expect(normalizeRpgSettings({}).stat_gain).toEqual({ hp: 5, atk: 1, mag: 1, def: 1 });
});
it('古いセーブは挑戦度 0', () => {
  const s = sanitizeRpgSave({ attr: 'fire' })!;
  expect(s.challenge).toBe(0);
  expect(s.streak).toBe(0);
  expect(sanitizeRpgSave({ attr: 'fire', challenge: 99 })!.challenge).toBe(5);
});
```
（範囲外の値の扱いは既存の `int(v, fallback, min, max)` に合わせて「範囲に丸める」。`stat_gain` の欠けたキーは初期値。）

- [ ] **Step 2: 失敗を確認** — `npx vitest run src/lib/rpg` → 関数が無い・項目が無いで FAIL。
- [ ] **Step 3: `stats.ts` / `difficulty.ts` を作り、`shared.ts` に項目を足す**（`shared.ts` は `stats.ts` から `RpgAlloc` を import。循環しないよう `stats.ts` は `shared.ts` を import しない。`MAX_CHALLENGE` は `difficulty.ts` から import）。
- [ ] **Step 4: テストが通ることを確認** — `npx vitest run src/lib/rpg` → PASS、`npx tsc --noEmit -p .` → エラーなし。
- [ ] **Step 5: 整形してコミット** — `RPG: VCポイントと挑戦度の計算を追加する`

---

### Task 2: サーバー側の保存と API

**Files:**
- Modify: `dashboard/src/lib/rpg/server.ts`（`rpg_profiles` テーブルと関数）
- Modify: `dashboard/src/app/api/member/guilds/[guild_id]/rpg/route.ts`（GET に `profile` を足す）
- Create: `dashboard/src/app/api/member/guilds/[guild_id]/rpg/stats/route.ts`（PUT）
- Test: `dashboard/src/lib/rpg/server.test.ts`

**Interfaces:**
- Consumes: Task 1 の `availablePoints`, `sanitizeAlloc`, `planAllocChange`, `allocTotal`, `allocBonus`, `EMPTY_ALLOC`, `RpgSettings.points_per_level / realloc_cost / stat_gain`。
- Produces（`server.ts`）:
  - テーブル `rpg_profiles (guild_id BIGINT, user_id BIGINT, alloc JSONB NOT NULL DEFAULT '{}', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (guild_id, user_id))`。`ensureRpgSchema` に足す。以降の段階でも列を足して使う。
  - `export interface RpgProfileView { vc_level: number; available: number; alloc: RpgAlloc; bonus: RpgAlloc; reset_notice: boolean }`
  - `export async function loadRpgProfile(pool: Pool, guildId: string, userId: string, settings: RpgSettings): Promise<RpgProfileView>` — `users.vc_level`（行が無ければ 1）と `rpg_profiles.alloc` を読む。振り分け合計が available を超えていたら `alloc` を `EMPTY_ALLOC` に書き戻して `reset_notice: true`（その回だけ）。
  - `export type SaveAllocResult = { ok: true; profile: RpgProfileView; cost: number; balance: number | null } | { ok: false; error: string; status: number }`
  - `export async function saveRpgAlloc(pool: Pool, guildId: string, userId: string, next: RpgAlloc, settings: RpgSettings): Promise<SaveAllocResult>` — 1つのトランザクションで: vc_level と今の振り分けを `FOR UPDATE` で読む → `planAllocChange` → cost > 0 なら `UPDATE users SET balance = balance - $cost WHERE ... AND balance >= $cost`（0行なら `{ok:false, error:'通貨が足りません', status:400}`）→ `rpg_profiles` を upsert。
- Produces（API）:
  - `GET /api/member/guilds/[guild_id]/rpg` の返り値に `profile: RpgProfileView` を足す。
  - `PUT /api/member/guilds/[guild_id]/rpg/stats` `{ alloc }` → `sanitizeAlloc` が null なら 400 `振り分けが不正です`。RPG が無効なら 403。成功で `{ success: true, profile, cost, balance }`。

- [ ] **Step 1: 失敗するテストを書く**（`server.test.ts`。DB は使わず、`query(sql, params)` を受けて SQL の内容で返す行を決める小さな偽の `Pool`/client を作る。`withTransaction` は `pool.connect()` を使うので、偽物にも `connect()`（`query` と `release` を持つ client を返す）を用意する）
  - `users に行が無い人は VCレベル1・0ポイント`: `loadRpgProfile` → `{ vc_level: 1, available: 0, alloc: EMPTY_ALLOC, reset_notice: false }`
  - `振り分けが使えるポイントを超えていたら白紙に戻す`: vc_level 2（3pt）、alloc `{hp:5,...}` → `reset_notice: true`、`rpg_profiles` への UPDATE/INSERT が `EMPTY_ALLOC` で呼ばれる。
  - `減らす変更で残高が足りなければ失敗し、保存しない`: balance の UPDATE が 0 行 → `{ ok: false, error: '通貨が足りません' }`、`rpg_profiles` への書き込みが呼ばれない。
  - `足すだけなら通貨は動かない`: balance の UPDATE が呼ばれず、`cost: 0`。
- [ ] **Step 2: 失敗を確認** — `npx vitest run src/lib/rpg/server.test.ts` → FAIL。
- [ ] **Step 3: `server.ts` に実装し、API を足す**（API の認証・エラーの返し方は既存の `rpg/route.ts` と `rpg/reward/route.ts` と同じ形）。
- [ ] **Step 4: テストと型を確認** — `npx vitest run src/lib/rpg` → PASS、`npx tsc --noEmit -p .` → エラーなし。
- [ ] **Step 5: 整形してコミット** — `RPG: VCポイントの振り分けをサーバーに保存する`

---

### Task 3: ゲームへの反映（上乗せ・難しさ・ゲーム内の振り分け）

**Files:**
- Modify: `dashboard/src/lib/rpg/game/engine.ts`
- Modify: `dashboard/src/app/member/[guild_id]/rpg/page.tsx`

**Interfaces:**
- Consumes: Task 1 の `strengthScale`, `nextChallenge`, `challengeEnemyRate`, `challengeRewardRate`, `MAX_CHALLENGE`, `RPG_STAT_KEYS`, `allocBonus`; Task 2 の `RpgProfileView` と PUT `/rpg/stats`。
- Produces（`GameOptions` に追加）:
  - `profile?: RpgProfileView | null`
  - `onAllocate?: (alloc: RpgAlloc) => Promise<RpgProfileView | string>` — 成功なら新しい profile、失敗なら表示する文。

- [ ] **Step 1: `stats()` に `profile.bonus` を足す** — maxhp に hp、atk/mag/def にそれぞれ。profile が無ければ今と同じ。
- [ ] **Step 2: `fight()` の敵の強さに掛ける** — `rate = DIFFICULTY_RATE[...] * (opts.scale ?? 1) * strengthScale(上乗せ前の能力, bonus) * challengeEnemyRate(save.challenge)`。上乗せ前の能力は `statsAt` ＋ストーリー装備（今の `stats()` から bonus を除いたもの）。敵スキルのダメージ（`DIFFICULTY_RATE[...]` を使っている 2か所）にも同じ倍率を掛ける。
- [ ] **Step 3: 戦闘の結果で挑戦度を進める** — `fight()` でターン数（`for` ループの回数）と戦闘開始時の HP を数え、終わったら `nextChallenge` で `save.challenge / streak` を更新。`sparring` の戦いも含める。勝ったときの経験値・ゴールドと、ドロップ判定の確率に `challengeRewardRate(save.challenge)` を掛ける。挑戦度が上がった・下がったときは `bmsg` で「（難しさが ★n になった）」と出す。
- [ ] **Step 4: 表示** — メニューの「ステータス」画面に `難しさ ★(challenge+1)` と、VC ポイントの上乗せ（例: `VCボーナス 体+10 攻+1 魔+0 防+3`）を出す。
- [ ] **Step 5: ゲーム内の振り分け** — メニュー（`['ステータス', 'まほう', ...]`）に「のうりょく」を足す。残りポイントがあれば 4項目から選んで +1 し、確定で `onAllocate` を呼ぶ。ゲーム内では**足すだけ**（減らす振り直しはメンバー画面で行う、と案内文を出す）。残りが 0 なら「VC（通話）でレベルを上げるとポイントがもらえます」。
- [ ] **Step 6: 白紙のお知らせ** — 開始時に `profile.reset_notice` なら、最初のマップに入った直後に「VCレベルが変わったため、能力ポイントを白紙に戻しました。メニューの『のうりょく』から振り直してください。」を1回出す。
- [ ] **Step 7: `rpg/page.tsx`** — GET の `profile` を `Game` に渡し、`onAllocate` で PUT `/rpg/stats` を呼ぶ（`memberFetch`）。
- [ ] **Step 8: 動かして確認** — `npx next build && npx next start -p 3100` で起動し、Playwright（scratchpad の `drive.js` と同じやり方。API はページの fetch を route で差し替えて `profile` を返す）で: (a) bonus ありでステータス画面に上乗せと ★ が出る (b) 「のうりょく」で +1 して `onAllocate` が呼ばれる (c) reset_notice のお知らせが出る、をスクリーンショットで確かめる。終わったら `pkill -f next-server; pkill -f "next start"`。
- [ ] **Step 9: 型・テスト・整形してコミット** — `RPG: VCポイントの上乗せと強さに合わせた難しさをストーリーに反映する`

---

### Task 4: メンバー画面と RPG 設定画面

**Files:**
- Create: `dashboard/src/app/member/[guild_id]/RpgStats.tsx`
- Modify: `dashboard/src/app/member/[guild_id]/RpgTab.tsx`（`RpgInfo` に `profile` を足し、`RpgStats` を置く）
- Modify: `dashboard/src/app/dashboard/[guild_id]/rpg/page.tsx`（設定項目）

**Interfaces:**
- Consumes: Task 2 の `RpgProfileView`, PUT `/rpg/stats`; Task 1 の `RpgSettings` 新項目、`RPG_STAT_KEYS`, `planAllocChange`。
- Produces: `export default function RpgStats({ guildId, settings, currencyName, profile, onChange }: { guildId: string; settings: RpgSettings; currencyName: string; profile: RpgProfileView; onChange: (p: RpgProfileView) => void })`

- [ ] **Step 1: `RpgStats`** — VC レベル、使えるポイント／残り、4項目それぞれに −/＋ ボタンと「1ポイントで +n」の説明。下書きを `planAllocChange` で判定し、cost > 0 のときは保存ボタンの横に「振り直しには {realloc_cost} {currencyName} かかります」と出し、保存時に `confirm`。保存は PUT `/rpg/stats`（`memberFetch`）、失敗は `toast.error`。`reset_notice` なら上にお知らせを出す。見た目は `RpgTab` の既存カードに合わせる。
- [ ] **Step 2: `RpgTab` に置く**（あらすじカードの下、報酬一覧の上）。プロフィールタブ（`ProfileTab` の `rpg` prop）経由でも同じ `RpgInfo` が渡るので、そちらにも出す。
- [ ] **Step 3: RPG 設定画面** — 「VCポイント」の区画を足す: 1レベルあたりのポイント（0〜20）、振り直しの値段（0〜）、1ポイントあたりの上がり幅 4つ（体力 1〜50、ほか 1〜10）。既存の `exp_rate` の入力欄と同じ作り。説明文「VC（通話）のレベルが1上がるごとにポイントがもらえ、メンバーが自分で振り分けます」。
- [ ] **Step 4: 確認** — `npx vitest run`（既存の `page.test.tsx` など全体）→ PASS、`npx tsc --noEmit -p .`、`npx next lint` → エラーなし。メンバー画面の RPG タブを Playwright で開き（API を差し替え）、振り分けカードのスクリーンショットを撮る。
- [ ] **Step 5: 整形してコミット** — `RPG: メンバー画面とRPG設定にVCポイントの振り分けを追加する`
