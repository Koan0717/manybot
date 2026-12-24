# RPG 第3弾（ストーリー後のエンドコンテンツ5種＋第3弾派閥特権）設計書

- 作成日: 2026-12-24
- 対象リポジトリ: `Koan0717/manybot`（`dashboard/`）
- 位置づけ: RPG 大幅拡張（全3弾）の **第3弾（完結編）**
- ブランチ: `feat/rpg-endgame`（PR #96 マージ後の `main` から分岐）

## 1. 背景と目的（Intent & Why）

第1弾（PR #95）で全9派閥の所属・パッシブ・固有技を導入し、第2弾（PR #96）で3系統9店舗＋無色の庭専用交換所・魔装具スロット・消耗品・強化工房・第2弾購買特権を実装した。

第3弾では、ストーリー第3章（「虚無の魔導士ノクス」撃破）クリア後のやり込み要素として **5つのエンドコンテンツ** を追加し、第1弾から予約されていた **光・氷・雷・風・土・闇の第3弾派閥特権** と、第2弾で受け皿を用意した **状態異常（`cure`）・鍵束（`adv_key_bundle`）・ボス専用アイテム（`boss_only`）** をすべて回収・連動させる。

1. **無限迷宮（Endless Labyrinth）** — 階層選択型ローグライク探索＋状態異常＋鍵付き宝箱
2. **討伐戦レイド（Guild Raid）** — ギルド全員でHPを削る週次協力ボス戦＋非同期パーティ支援
3. **魔導闘技場コロシアム（Colosseum）** — NPC強敵連戦による6段階ランク昇格チャレンジ
4. **秘境探索（Uncharted Expedition）** — 時間経過＆方針選択型の希少素材探索
5. **伝説武具収集（Legendary Gear Collection）** — 4コンテンツの証で鍛造する最上位装備10種＋図鑑報酬

## 2. ゴール / 非ゴール / アンチゴール

### ゴール
- **解放条件の統一**: `rpg_saves.chapter >= 3`（ストーリー第3章クリア後）でエンドコンテンツ5種を一斉解放する。未クリアのメンバーにもエンドコンテンツの案内カードと現在進行度を表示し、クリアへの動機づけにする。
- **Web UI 中心の操作体験（案1・ユーザー承認済み）**:
  - 既存の `RpgTab.tsx` に `RpgEndgame.tsx` を追加し、5つのサブタブ（無限迷宮 / 討伐戦レイド / コロシアム / 秘境探索 / 伝説武具）でスマホ・iPad・PC から快適に遊べるサーバー検証付き UI を提供する。
  - **2D ゲーム（`engine.ts` / `story.ts`）側** は、エピローグ（`chapter >= 3`）の会話にエンドコンテンツ解放の案内を追加し、入手した伝説武具の装備ステータスを既存の `RpgProfileView` 経由で自動反映する。
- **全派閥の第3弾特権を完全発動**:
  - `RpgFaction.tsx` の `PHASE_BADGE[3]` を `発動中`（緑バッジ）に切り替え、光・氷・雷・風・土・闇の `phase: 3` 特権（全8項目）すべてに実効ロジックを実装する。
- **第2弾資産の完全活用**:
  - `cure: true` 消耗品（`potion_cure`, `ice_still_ward`, `adv_trap_kit`）で迷宮・レイドの状態異常を回復可能にする。
  - `adv_key_bundle`（解錠の鍵束）を無限迷宮の鍵付き宝箱で使用可能にする。
  - `boss_only: true` 消耗品（`fire_boss_seal` 等）を無限迷宮の階層ボス戦・討伐戦レイドで使用可能にする。

### 非ゴール
- 2D Canvas での手続き生成ダンジョンマップ・新規フィールドマップの描画（案3・今回は採用しない）
- リアルタイム同期型のマルチプレイ戦闘（WebSocket / 同時接続パーティ）— 討伐戦レイドは非同期共闘で実現する
- 評価落ちロール（`DOWNGRADE_ROLE_ID`）や無色の派閥の固有技・基本能力の確定（引き続き「準備中」）

### アンチゴール
- 既存テーブルの破壊的変更（`DROP` / 型変更）や、既存セーブデータ（`rpg_saves`）・進行中の闘技場対戦（`rpg_pvp_matches`）の破損
- ブラウザ側からのダメージ・階層・報酬の改ざんが可能な設計（乱数・勝敗・報酬計算はすべてサーバー側で完結させる）
- 伝説武具の市場転売によるエンドコンテンツ未到達者へのバイパス（伝説武具は市場出品不可とする）

## 3. 採用アプローチ（Approaches）

| 案 | 概要 | トレードオフ | 採否 |
|---|---|---|---|
| **案1** | Web UI 中心でエンドコンテンツ5種＋全派閥の第3弾特権を一括設計・実装。2D側は案内と伝説武具ステータス反映 | モバイル・iPad 操作性が高く、サーバー検証も堅牢。全5種と第3弾特権が最初から綺麗に連動する | **採用（ユーザー承認済み）** |
| **案2** | 第3弾A（無限迷宮＋レイド＋派閥特権）と第3弾B（コロシアム＋秘境＋伝説武具）の2PRに分割 | 1PRの差分は小さくなるが、伝説武具の4種の証が揃うまで完結しない | 不採用 |
| **案3** | 2D Canvas の新規マップ／手続き生成ダンジョンも含めて全5種を実装 | 演出面は豪華だが実装・テスト規模が過大 | 不採用 |

## 4. 第3弾派閥特権の連動マトリクス

`dashboard/src/lib/rpg/factions.ts` に定義済みの `phase: 3` 特権8項目を、以下のようにエンドコンテンツへ完全連動させる。

| 派閥 | `phase: 3` 特権テキスト（既存定義） | 発動コンテンツ | 具体的な効果（サーバー計算） |
|---|---|---|---|
| **光（導き）** | パーティ参戦時、味方への回復効果が上昇する | 討伐戦レイド | 支援パーティ編成時、自分および支援仲間からの回復効果 **+25%**（通常パッシブ +15% に加算） |
| **光（導き）** | ダンジョンで一度だけ仲間のHPを一定量回復できる | 無限迷宮 | 1挑戦につき1回、「導きの祈り」アクションで HP を最大HPの **40%** 即時回復（戦闘外） |
| **氷（静寂）** | ダンジョンで罠や危険区域を見抜く補助能力を得られる | 無限迷宮 | ルート選択肢に罠・危険区域アイコンを事前開示＋罠を踏んだ際の回避率 **+50%**（回避時ノーダメージ） |
| **雷（閃光）** | ダンジョンの探索時に追加行動の権利を得られる | 無限迷宮 | 階層クリア時に「閃光ステップ（追加探索）」を発動可能（1挑戦最大3回）。HP/MPを15%回復しボーナス宝箱または安全前進を獲得 |
| **風（自由）** | ダンジョンで分岐ルートの情報を得られる | 無限迷宮 | 全分岐ルートの詳細（敵の強さ・報酬種別・罠有無）を事前開示 |
| **風（自由）** | 一部の探索イベントで追加報酬を獲得できる | 無限迷宮・秘境探索 | 探索イベント・秘境探索完了時の通貨および素材報酬が **+25%**（切り上げ） |
| **土（不動）** | パーティ参戦時、味方全体の防御力を補助できる | 討伐戦レイド | 支援パーティ編成時、味方全体の被ダメージを **-15%** 軽減する「不動の守護陣」を自動発動 |
| **闇** | 通常とは異なる特殊なダンジョン報酬を獲得できる | 無限迷宮・秘境探索 | 迷宮の5階層ボス撃破時・秘境探索完了時に、通常枠とは別に「深淵報酬枠（`abyss_shard` や希少刻印素材）」を追加抽選 |

> 備考: 炎・無色の庭・妖聖は第1弾・第2弾で全特権が発動済み（無色の庭の基本能力・固有技のみ「準備中」維持）。

## 5. 各エンドコンテンツの詳細仕様

### 5.1 共通仕様（解放条件・戦闘ステータス・状態異常）

- **解放条件**: `rpg_saves.chapter >= 3`（サーバー API でも毎回検証し、未達時は `403` `ストーリー第3章をクリアすると解放されます` を返す）。
- **プレイヤー戦闘ステータス算出**:
  - 既存の `buildFighter()`（`pvp.ts`）をベースに、エンドコンテンツ専用ヘルパー `buildEndgameFighter()` を作成する。
  - `rpg_saves.level`（最大50）と `rpg_profiles` の VC 振り分け（`alloc`）・装備4枠（武器/防具/魔装具/称号＋強化値＋刻印）・派閥パッシブ・習得魔法（レベル習得＋魔導書＋派閥固有技）をすべて反映する。
- **状態異常（無限迷宮・討伐戦レイド共通）**:
  - `poison`（毒: ターン終了時に最大HPの 8% ダメージ、3ターン）
  - `seal`（封印: 魔法使用不可、2ターン）
  - `weaken`（衰弱: 攻魔 -20%、3ターン）
  - `cure: true` の消耗品使用で、付与中の全状態異常を即時解除する。

### 5.2 無限迷宮（Endless Labyrinth）

- **挑戦回数**: 1日 **3回** まで新規開始可能（JST 0時リセット）。進行中のランは DB に保持され、途中で画面を閉じても再開できる。
- **進行フロー**:
  1. ラン開始（1階層目からスタート、現在HP/MPは最大値で開始）。
  2. 各階層で **2〜3つの分岐ルート** が提示される（種別: `battle` 戦闘 / `chest` 宝箱 / `locked_chest` 鍵付き宝箱 / `trap` 罠 / `spring` 癒しの泉 / `boss` 5階層ごとの階層ボス）。
     - 風の派閥は全ルートの詳細・報酬期待値を表示、氷の派閥は `trap` と強敵の危険マークを表示。
  3. ルートを選択するとサーバー側で決定論的に解決（`SeededRng`）。
     - 戦闘・ボス戦は 1クリック／ターン選択式のサーバーバトル（攻撃 / 魔法 / どうぐ / 防御）。`boss` 戦では `boss_only: true` 消耗品が使用可能。
     - `locked_chest` ではインベントリの `adv_key_bundle`（解錠の鍵束）を1個消費して開錠可能（未所持の場合は通常スキップ）。
  4. 階層クリア後、「次の階層へ進む」または「撤退して報酬を持ち帰る」を選択可能。
     - 敗北（HP 0）時はその挑戦で獲得した未確定報酬の **50%** を持ち帰って終了（装備ロストなし）。
- **難易度スケーリング**: 階層 `f` に応じて敵ステータスが `1 + (f - 1) * 0.14` 倍（5階層ごとのボスはさらに HP 1.8倍・スキル持ち）。
- **報酬**:
  - 各階層クリアごとに通貨＋素材を累積。
  - 5階層ごとのボス撃破で `labyrinth_crest`（迷宮の証）×1〜3（階層に応じて増加）＋初回到達ボーナス。
  - ギルド内「最高到達階層ランキング（上位10名）」。

### 5.3 討伐戦レイド（Guild Raid）

- **週次ローテーション**: 毎週月曜 JST 0時に自動で新しい週次レイドボスが生成される（`week_key = YYYY-Www`）。
  - 全4種のボスをローテーション:
    1. `raid_star_dragon`: **星喰いの巨竜・アストラ**（火・全体魔法主体）
    2. `raid_nox_abyss`: **虚無の王ノクス・覚醒**（闇・状態異常「封印」「衰弱」主体）
    3. `raid_frost_titan`: **氷獄の魔神・グラキエス**（氷・高防御＋毒）
    4. `raid_thunder_valkyrie`: **雷帝ヴァルキリー**（雷・高速連撃）
- **ボス最大HP**: ギルド規模に合わせて初回生成時に自動設定（直近アクティブRPGプレイヤー数 × 12,000、下限 30,000 / 上限 500,000）。
- **出撃仕様**:
  - 1人1日 **3回** 出撃可能（JST 0時リセット）。
  - 出撃時、直近に同じレイドへ参加した他メンバー（最大2名）が **支援パーティ** として自動参加（他参加者がいない場合は学院の仲間 NPC リオ/ミナが支援）。
    - 支援メンバーに **光** がいる（または自分が光）場合: 回復効果 +25%。
    - 支援メンバーに **土** がいる（または自分が土）場合: 味方全体の被ダメ -15%。
  - 1回の出撃は **最大10ターン** の自動＋事前方針選択（全力攻撃 / バランス / 耐久支援）＋持ち込み消耗品1枠（`boss_only` 対応）でサーバー側が一括シミュレーションし、バトルログと合計与ダメージを返す。
  - 与ダメージをトランザクション内で `rpg_raids.cur_hp = GREATEST(0, cur_hp - dmg)` に反映し、0になった瞬間に `defeated_at = NOW()` を記録する。
- **報酬**:
  - 出撃ごと: 参加賞（通貨 `150`＋素材）。
  - 討伐達成時（`defeated_at IS NOT NULL`）: 1回以上参加したメンバー全員が受取可能 — `raid_crest`（討伐の証）×3＋通貨 `1,000`（与ダメージ上位1〜3位はさらに証 +1〜2）。

### 5.4 魔導闘技場コロシアム（Colosseum）

- **構成**: 既存の `pvp.ts`（純粋バトルエンジン）を流用し、NPC チャンピオンと戦う **6段階ランク昇格チャレンジ** を追加。
  - ランク一覧:
    1. `bronze`（ブロンズ・推奨Lv18）
    2. `silver`（シルバー・推奨Lv24）
    3. `gold`（ゴールド・推奨Lv30）
    4. `platinum`（プラチナ・推奨Lv36）
    5. `master`（マスター・推奨Lv42）
    6. `grandmaster`（グランドマスター・推奨Lv48）
- **挑戦回数**: 1日 **5回** まで挑戦可能（JST 0時リセット）。
- **バトル方式**: サーバー側で `pvp.ts` ベースのターン制バトル（コマンド選択またはオート実行）を行い、3連戦勝利で次ランクへ昇格。
- **報酬**:
  - 1勝ごと: 通貨＋コロシアムポイント（ランキング用）。
  - 各ランク初回昇格: `colosseum_crest`（闘技の証）×2〜5＋通貨ボーナス＋昇格称号。
  - ギルド内「コロシアムランキング（最高ランク・ポイント上位10名）」。

### 5.5 秘境探索（Uncharted Expedition）

- **秘境エリア（全4種）**:
  1. `star_valley`: **星屑の渓谷**（魔石・強化素材が豊富）
  2. `forgotten_ruins`: **忘却の遺跡**（`relic_core`・古代系素材が出やすい）
  3. `abyss_rift`: **深淵の裂け目**（高難度・闇の希少素材 `abyss_shard` が出やすい）
  4. `spirit_sanctuary`: **精霊の聖域**（`fairy_moon_blossom`・回復/精霊系素材が出やすい）
- **派遣仕様**:
  - 同時進行は1人1枠。所要時間は **2時間 / 4時間 / 8時間** から選択（長いほど報酬量と希少ドロップ率が上昇）。
  - 方針を **安全重視 / 素材重視 / 希少狙い** の3種から選択。
  - `ends_at` 到達後に「帰還して報酬を受け取る」を押すとサーバー側で探索イベントログ（2〜4件）と獲得報酬を生成して付与。
- **派閥特権連動**:
  - **風**: 探索イベントでの通貨・素材報酬 +25%＋レア発見率アップ。
  - **闇**: 完了時に特殊報酬枠（`abyss_shard` 等の追加ドロップ）を必ず1枠抽選。
- **報酬**: `expedition_crest`（秘境の証）×1〜3（時間に応じる）＋各種希少素材＋通貨。

### 5.6 伝説武具収集（Legendary Gear Collection）

- **新規アイテム定義（`items.ts` の `BASE_ITEM_DEFS` に追加）**:
  - **4種の証（`material`）**:
    - `labyrinth_crest`（迷宮の証）
    - `raid_crest`（討伐の証）
    - `colosseum_crest`（闘技の証）
    - `expedition_crest`（秘境の証）
    - `abyss_shard`（深淵の結晶 — 闇特権＆秘境・迷宮高層の希少素材）
  - **伝説武具（計10種・すべて `legendary: true`、市場出品不可、強化・刻印可能）**:
    - **武器（4種）**:
      1. `leg_star_blade`（星詠みの聖剣: ATK+26, MAG+22, SPD+4）
      2. `leg_inferno_staff`（業火の覇杖: ATK+14, MAG+32, HP+20）
      3. `leg_thunder_spear`（雷帝の閃槍: ATK+28, SPD+10）
      4. `leg_void_scythe`（虚無の大鎌: ATK+24, MAG+24, DEF+6）
    - **防具（3種）**:
      5. `leg_aegis_plate`（不動の神鎧: HP+70, DEF+26）
      6. `leg_astral_robe`（星穹の法衣: HP+45, DEF+18, MAG+14）
      7. `leg_glacier_mail`（氷獄の聖衣: HP+55, DEF+22, MAG+10）
    - **魔装具（3種）**:
      8. `leg_elysia_crown`（エリシアの星冠: HP+40, MAG+14, DEF+10, SPD+6）
      9. `leg_wind_wings`（自由の蒼翼: ATK+10, SPD+14, HP+25）
      10. `leg_abyss_heart`（深淵の魔核: ATK+14, MAG+14, DEF+8, SPD+4）
  - **図鑑コンプ称号（`title`）**:
    - `title_endgame_seeker`（深淵の探究者 — 伝説武具3種収集）
    - `title_endgame_legend`（エリシアの伝説 — 伝説武具10種コンプリート）
- **鍛造ルール**:
  - 各伝説武具は対応する証（合計 6〜12 個）＋希少素材（`relic_core`, `abyss_shard`, `fairy_moon_blossom` 等）＋通貨（`2,000`〜`5,000`）を消費して鍛造する（1種につき初回は図鑑登録、2本目以降も鍛造可能）。
- **図鑑達成報酬（1人1回）**:
  - 1種: 通貨 `1,000`
  - 3種: 称号「深淵の探究者」＋通貨 `2,000`
  - 5種: 通貨 `4,000`＋強化素材セット
  - 7種: 通貨 `6,000`＋希少刻印素材セット
  - 10種（コンプ）: 称号「エリシアの伝説」＋通貨 `10,000`

## 6. データベース設計（`dashboard/src/lib/rpg/server.ts`）

既存の `ensureRpgSchema()` に非破壊で以下6テーブルを追加する（`RPG_TABLES` にも登録）。

```sql
-- 無限迷宮の進行状態・最高記録・日次挑戦回数
CREATE TABLE IF NOT EXISTS rpg_labyrinth_state (
  guild_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  best_floor INTEGER NOT NULL DEFAULT 0,
  daily_date TEXT NOT NULL DEFAULT '',
  daily_count INTEGER NOT NULL DEFAULT 0,
  active_run JSONB NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);

-- ギルド週次レイドボス
CREATE TABLE IF NOT EXISTS rpg_raids (
  guild_id BIGINT NOT NULL,
  week_key TEXT NOT NULL,
  boss_id TEXT NOT NULL,
  max_hp BIGINT NOT NULL,
  cur_hp BIGINT NOT NULL,
  defeated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, week_key)
);

-- ギルド週次レイド参加記録
CREATE TABLE IF NOT EXISTS rpg_raid_contributions (
  guild_id BIGINT NOT NULL,
  week_key TEXT NOT NULL,
  user_id BIGINT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  faction TEXT NULL,
  total_damage BIGINT NOT NULL DEFAULT 0,
  daily_date TEXT NOT NULL DEFAULT '',
  daily_count INTEGER NOT NULL DEFAULT 0,
  reward_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, week_key, user_id)
);

-- コロシアム進行・ランキング
CREATE TABLE IF NOT EXISTS rpg_colosseum_progress (
  guild_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  rank_idx INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  claimed_ranks JSONB NOT NULL DEFAULT '[]'::jsonb,
  daily_date TEXT NOT NULL DEFAULT '',
  daily_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);

-- 秘境探索
CREATE TABLE IF NOT EXISTS rpg_expeditions (
  guild_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  area_id TEXT NOT NULL,
  duration_hours INTEGER NOT NULL,
  strategy TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL,
  completed_count INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (guild_id, user_id)
);

-- 伝説武具図鑑・達成報酬
CREATE TABLE IF NOT EXISTS rpg_legendary_unlocks (
  guild_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  unlocked_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  claimed_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);
```

- **市場保護（`market.ts`）**: `RpgItemDef` に `legendary?: boolean` を追加し、`legendary === true` の装備は市場出品時に `400` エラーで拒否する。

## 7. API エンドポイント設計

すべて `requireMember()` でメンバー認証を行い、`rpg_saves.chapter >= 3` を検証する。

| エンドポイント | メソッド | 役割 |
|---|---|---|
| `/api/member/guilds/[guild_id]/rpg/endgame` | `GET` | 解放状態・5コンテンツのサマリー（現在階層・今週レイドHP・現在ランク・探索残り時間・図鑑進捗）を一括返却 |
| `/api/member/guilds/[guild_id]/rpg/labyrinth` | `GET` / `POST` | 迷宮状態＋ランキング取得 / `action`: `start`, `choose_route`, `battle_move`, `light_heal`, `thunder_extra`, `retreat` |
| `/api/member/guilds/[guild_id]/rpg/raid` | `GET` / `POST` | 今週のレイド状況・貢献ランキング取得 / `action`: `attack`（方針＋任意消耗品）, `claim`（討伐報酬受取） |
| `/api/member/guilds/[guild_id]/rpg/colosseum` | `GET` / `POST` | コロシアム状況・ランキング取得 / `action`: `challenge`（対象ランクへの挑戦） |
| `/api/member/guilds/[guild_id]/rpg/expedition` | `GET` / `POST` | 秘境探索状況取得 / `action`: `start`（エリア・時間・方針）, `claim`（完了報酬受取） |
| `/api/member/guilds/[guild_id]/rpg/legendary` | `GET` / `POST` | 伝説武具一覧・レシピ・図鑑進捗取得 / `action`: `forge`（武具鍛造）, `claim_milestone`（図鑑達成報酬） |

## 8. ファイル構成と変更計画

### 新規作成
- `dashboard/src/lib/rpg/endgame.ts` — 共通定数・`buildEndgameFighter()`・状態異常計算・週次キー/JST日次キー
- `dashboard/src/lib/rpg/labyrinth.ts` / `labyrinthServer.ts` — 無限迷宮の純粋ロジック＆DB処理
- `dashboard/src/lib/rpg/raid.ts` / `raidServer.ts` — 討伐戦レイドの純粋ロジック＆DB処理
- `dashboard/src/lib/rpg/colosseum.ts` / `colosseumServer.ts` — コロシアムの純粋ロジック＆DB処理
- `dashboard/src/lib/rpg/expedition.ts` / `expeditionServer.ts` — 秘境探索の純粋ロジック＆DB処理
- `dashboard/src/lib/rpg/legendary.ts` / `legendaryServer.ts` — 伝説武具レシピ・図鑑マイルストーン＆DB処理
- `dashboard/src/app/api/member/guilds/[guild_id]/rpg/{endgame,labyrinth,raid,colosseum,expedition,legendary}/route.ts`
- `dashboard/src/app/member/[guild_id]/RpgEndgame.tsx` — エンドコンテンツ5種統合 UI（サブタブ構成）
- 各ロジックの単体テスト（`labyrinth.test.ts`, `raid.test.ts`, `colosseum.test.ts`, `expedition.test.ts`, `legendary.test.ts`）

### 既存ファイルの更新
- `dashboard/src/lib/rpg/items.ts` — 4種の証・`abyss_shard`・伝説武具10種・図鑑称号2種・`legendary?: boolean` 追加
- `dashboard/src/lib/rpg/server.ts` — 6テーブルの DDL 追加、`RPG_TABLES` 更新
- `dashboard/src/lib/rpg/market.ts` — `legendary` 装備の出品禁止チェック追加
- `dashboard/src/app/member/[guild_id]/RpgFaction.tsx` — `PHASE_BADGE[3]` を `発動中`（緑バッジ）に変更
- `dashboard/src/app/member/[guild_id]/RpgTab.tsx` — `RpgEndgame` コンポーネントを配置（アイテム・ショップとの `reloadKey` 連動）
- `dashboard/src/lib/rpg/game/story.ts` — 第3章クリア後（エピローグ）の学院長・セイラ会話にエンドコンテンツ解放の案内セリフを追加

## 9. テスト・検証計画

1. **単体テスト（Vitest）**:
   - 無限迷宮: 氷（罠可視化・回避+50%）・雷（追加行動）・風（ルート開示・追加報酬+25%）・闇（深淵ボス報酬）・光（1回HP40%回復）・`adv_key_bundle` 消費・`cure` 状態異常解除
   - 討伐戦レイド: 光（回復+25%）・土（被ダメ-15%）・`boss_only` アイテム使用・HP0討伐判定・重複受取防止
   - コロシアム: 6ランク昇格・初回昇格報酬の重複防止・日次回数制限
   - 秘境探索: 所要時間検証・早期受取拒否・風/闇の特権報酬
   - 伝説武具: 証・素材・通貨のトランザクション消費・図鑑登録・マイルストーン重複防止・市場出品拒否
   - `RpgFaction.test.tsx`: 第3弾バッジが「発動中」になることを確認
2. **型チェック・全テスト実行**:
   - `cd dashboard && npx tsc --noEmit`（今回追加・変更ファイルで 0 エラー）
   - `cd dashboard && npm test`（全テストファイル通過）
