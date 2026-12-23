# RPG 第2弾（9つの専門店・強化工房・無色の庭専用交換所・派閥購買特権）設計書

- 作成日: 2026-12-23
- 対象リポジトリ: `Koan0717/manybot`（`dashboard/`）
- 位置づけ: RPG 大幅拡張（全3弾）の **第2弾**
- ブランチ: `feat/rpg-shops-enchant`（PR #95 マージ後の `main` から分岐）

## 1. 背景と目的（Intent & Why）

第1弾（PR #95・マージ済み）で全9派閥の所属・ロール連動・パッシブ・固有技・UI を導入し、既存「職業」システムから派閥へ一本化した。

第2弾では、ユーザー要望の以下を一貫して実装し、装備ビルド・アイテム運用・通貨循環の楽しさを完成させる。

1. **3系統9つの専門店＋特別枠（無色の庭 専用交換所）**
2. **魔装具 (`accessory`) スロットの追加**（武器・防具・魔装具・称号の4枠）
3. **消耗品 (`consumable`) の 2D RPG フィールド＆戦闘使用**（サーバー検証付き）
4. **強化工房｜エンチャント**（`+1`〜`+10` 強化：失敗あり・破損/低下なし ＋ 刻印エンチャント付与）
5. **全9派閥の第2弾購買特権の完全発動**（15%割引・派閥限定品・無色の庭専用交換所）

## 2. ゴール / 非ゴール / アンチゴール

### ゴール
- 既存の単一「サーバーショップ」を **3系統9店舗＋特別枠（無色の庭 専用交換所）** に拡張する。
  - **装備系**:
    - `武装鍛冶店｜アームズ・フォージ` (`arms_forge`)
    - `防具工房｜ガーディアン` (`guardian`)
    - `魔装具店｜アルカナ・アトリエ` (`arcana_atelier`)
  - **回復・消耗品系**:
    - `薬品調合店｜ポーション・ラボ` (`potion_lab`)
    - `魔導具店｜マギア・ストア` (`magia_store`)
    - `冒険用品店｜トラベラーズ` (`travelers`)
  - **強化・育成系**:
    - `強化工房｜エンチャント` (`enchant_workshop`) — 購入ではなく強化・刻印 UI を提供
    - `魔石商｜クリスタル・ヴェイン` (`crystal_vein`)
    - `古物商｜ロスト・レリック` (`lost_relic`)
  - **特別枠**:
    - `無色の庭 専用交換所` (`colorless_exchange`) — 無色の派閥（`colorless`）限定
- **初期プリセット自動投入＋運営・ショップ従業員による編集可能**（ユーザー決定 A）:
  - 初回アクセス時に全店舗の品物・出品を自動で投入し、すぐに遊べる状態にする。
  - 運営・ショップ従業員が削除・編集したプリセット出品が、再アクセスや再シードで復活・上書きされない仕組み（`rpg_shop_seeds`）を持つ。
- **装備スロット拡張**: 武器 (`weapon`)・防具 (`armor`)・称号 (`title`) に **魔装具 (`accessory`)** を追加する。
- **消耗品 (`consumable`)**: 回復・バフ・攻撃巻物・弱体・逃走・ボス戦専用アイテムを `rpg_inventory` に持ち、2D RPG の「どうぐ」メニュー（フィールド＆戦闘）からサーバー検証付きで使用できるようにする。
- **強化工房｜エンチャント**（ユーザー決定 B）:
  - 武器・防具・魔装具を `+1`〜`+10` まで強化できる。高段階では失敗ありだが、**装備の破損・強化値ダウンは一切なし**（消費されるのは通貨と強化素材のみ）。
  - 属性魔石・希少素材と通貨を消費して、1枠のエンチャント（刻印）を100%付与・上書きできる。
- **全9派閥の第2弾購買特権をすべて発動**し、`RpgFaction.tsx` の第2弾バッジを「発動中」に切り替える。

### 非ゴール（第3弾で実施・今回はやらないこと）
- ストーリー後のエンドコンテンツ5種（無限迷宮・レイドバトル・コロシアム拡張・秘境探索・伝説武具収集）
- ダンジョン探索系・パーティ参戦系の第3弾派閥特権（光/氷/雷/風/土/闇の `phase: 3` 特典）
- 独自の汎用状態異常エンジン、罠・鍵・暗闇視界拡大・マップワープシステム
- 評価落ちロール（`DOWNGRADE_ROLE_ID`）の将来ルール確定（当面は未所属・学生のまま）
- 無色の派閥の基本能力・固有技（引き続き「準備中」）

### アンチゴール
- 強化失敗で装備が壊れたり、強化値が下がること
- 派閥変更・降格で既に持っている品物・装備が消えたり使えなくなること
- 既存 DB カラムの `DROP` や、既存セーブデータ（`rpg_saves`）・進行中の闘技場対戦（`rpg_pvp_matches`）・既存ショップ出品の破壊
- 運営が削除・編集した初期プリセット商品が再シードで勝手に復活・上書きされること

## 3. 採用アプローチ（Approaches）

| 案 | 概要 | トレードオフ | 採否 |
|---|---|---|---|
| **案1** | 9店舗＋無色の庭専用交換所＋魔装具スロット＋強化＆エンチャント＋2D戦闘でのサーバー消耗品使用まで一貫して実装 | 改修範囲は中〜大だが、9店舗すべての品物・第2弾派閥特典・強化工房が最初から連動して遊べる | **採用（ユーザー承認済み）** |
| **案2** | ショップ9店舗＋割引＋強化工房のみ先行し、消耗品・魔装具スロットは後回し | 差分は小さいが、薬品調合店・魔導具店・冒険用品店・魔装具店の中身が2Dで活きない | 不採用 |
| **案3** | 第2弾と第3弾（エンドコンテンツ5種）を同時実装 | 1回で全部揃うが、差分が巨大化し検証・リリースが遅れる | 不採用 |

### ユーザーと確定済みの前提
- **カタログ運用（A）**: 全店舗に初期プリセットを自動投入してすぐ遊べるようにしつつ、運営・ショップ従業員が価格・在庫・店舗・派閥限定・出品追加/削除を編集可能にする。
- **強化仕様（B）**: 高段階は失敗ありだが、装備の破損・強化値ダウンはなし（通貨と強化素材のみ消費）。

## 4. 技術設計と確定仕様

### 4.1 品物タイプと `RpgItemDef` 拡張（`dashboard/src/lib/rpg/items.ts`）

- `RPG_ITEM_TYPES = ['weapon', 'armor', 'accessory', 'consumable', 'material', 'tome', 'title'] as const`
- `RPG_ITEM_TYPE_LABELS`:
  - `weapon: '武器'`, `armor: '防具'`, `accessory: '魔装具'`, `consumable: '消耗品'`, `material: '素材'`, `tome: '魔導書'`, `title: '称号'`
- `EquipSlot`: `'weapon' | 'armor' | 'accessory' | 'title'`
- ヘルパー関数:
  - `isGearType(t)`: `t === 'weapon' || t === 'armor' || t === 'accessory'`（能力値・強化・エンチャント対象）
  - `isStackableType(t)`: `t === 'material' || t === 'consumable'`（`rpg_inventory` で1行合算、上限 `MAX_MATERIAL = 9999`）
- `RpgItemDef` に任意フィールドを追加（既存 DB の JSONB と100%後方互換）:
  - `spd?: number`（`-999..999` の整数、装備のみ有効、0 は省略）
  - `discount_cat?: 'heal' | 'attack' | 'defense' | 'explore'`（未指定時は店舗の既定割引カテゴリを使用）
  - `effect?: RpgConsumableEffect`（`type === 'consumable'` のとき必須）

#### `RpgConsumableEffect` の厳密な型と計算式

```ts
export interface RpgConsumableEffect {
  hp?: number;          // 0..9999 の整数。HP 回復基礎量
  mp?: number;          // 0..9999 の整数。MP 固定回復量
  atk_buff?: number;    // 0..10 の整数ターン数。攻魔 +20%（b.pAtkBuff）
  def_buff?: number;    // 0..10 の整数ターン数。被ダメ -20%（b.pDefBuff）
  spd_buff?: number;    // 0..10 の整数ターン数。素早さ +30%（b.pSpdBuff）
  dmg?: number;         // 0..300 の整数基礎威力。敵への攻撃ダメージ
  dmg_target?: 'one' | 'all'; // dmg > 0 または debuff > 0 の対象（未指定は 'one'）
  debuff?: number;      // 0..10 の整数ターン数。敵弱体化（e.debuffTurns）
  cure?: boolean;       // 戦闘中の弱体解除＋加護メッセージ（第3弾の状態異常対応の受け皿）
  escape?: boolean;     // 通常戦闘（!noEscape かつ !boss）から確実逃走
  boss_only?: boolean;  // ボス戦（opts.boss === true）専用
  battle_only?: boolean;// 戦闘中のみ使用可能
}
```

- **バリデーション（`sanitizeItemDef`）**:
  - 各数値は整数に丸めて上限・下限クランプせず範囲外は `null` とする（または `sanitizeConsumableEffect` で厳密検査）。
  - すべての数値が `0/未設定` かつ `cure/escape` も `false` の消耗品は不正として `null` を返す。
  - `dmg > 0 || atk_buff > 0 || def_buff > 0 || spd_buff > 0 || debuff > 0 || escape || boss_only` のいずれかを持つ消耗品は戦闘中限定（`battle_only: true` 相当）として扱う。
- **戦闘・フィールドでの計算式（`engine.ts`）**:
  - `hp`: `Math.round(effect.hp * (profile?.heal_rate ?? 1))`（光・妖聖 `+15%`、光の刻印・妖精の刻印 `+8%`/部位 を反映）。
  - `mp`: `effect.mp` をそのまま加算（`maxmp` でクランプ）。
  - `atk_buff`: `b.pAtkBuff = Math.max(b.pAtkBuff ?? 0, effect.atk_buff)`（既存ルールと同じ攻魔 +20%）。
  - `def_buff`: `b.pDefBuff = Math.max(b.pDefBuff ?? 0, effect.def_buff)`（既存ルールと同じ被ダメ -20%）。
  - `spd_buff`: `b.pSpdBuff = Math.max(b.pSpdBuff ?? 0, effect.spd_buff)`（新規。先攻判定と回避率で素早さ +30%。ターン開始時に1減算）。
  - `dmg`: 既存魔法と同じスケーリングを用いて敵のスケール上昇でも陳腐化しないようにする:
    `Math.max(1, Math.round((effect.dmg + st.mag * 0.6 - e.df * 0.25) * (0.9 + Math.random() * 0.2) * pAtkMult * eDebMult))`
  - `debuff`: `dmg_target`（`'one'` なら選択対象1体、`'all'` なら生存敵全体）の `e.debuffTurns = Math.max(e.debuffTurns ?? 0, effect.debuff)`。`dmg` が無い `debuff` のみの消耗品も `dmg_target` に従う。
  - `cure`: 第2弾では独自状態異常を導入しないため、戦闘中は加護メッセージを表示（将来拡張の受け皿）し、プリセット品（`清浄薬`・`静寂の護符`）は `hp` や `def_buff` を併設して第2弾単体でも即戦力にする。
  - `escape`: `!noEscape && !boss` の通常戦闘を即 `'escape'` 終了させる。`boss` や逃げられない戦闘では使用前に拒否し消費しない。
  - `boss_only`: `opts.boss === true` でのみ使用可能。通常戦闘・フィールドでは使用前に拒否し消費しない。

### 4.2 DB スキーマ・マイグレーション・初期シード（`dashboard/src/lib/rpg/server.ts`）

- **既存テーブル拡張**（すべて `ADD COLUMN IF NOT EXISTS`、既存カラムは `DROP` しない）:
  - `rpg_profiles`:
    - `ADD COLUMN IF NOT EXISTS equip_accessory BIGINT`
  - `rpg_inventory`:
    - `ADD COLUMN IF NOT EXISTS enhance_lv INTEGER NOT NULL DEFAULT 0`
    - `ADD COLUMN IF NOT EXISTS enchant_id TEXT`
  - `rpg_shop`:
    - `ADD COLUMN IF NOT EXISTS shop_id TEXT NOT NULL DEFAULT 'arms_forge'`
    - `ADD COLUMN IF NOT EXISTS faction_only TEXT`
    - `ADD COLUMN IF NOT EXISTS preset_key TEXT`
    - `CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_shop_preset ON rpg_shop (guild_id, preset_key) WHERE preset_key IS NOT NULL`
- **新規テーブル**:
  - `rpg_shop_seeds`:
    ```sql
    CREATE TABLE IF NOT EXISTS rpg_shop_seeds (
      guild_id BIGINT PRIMARY KEY,
      seeded_version INTEGER NOT NULL DEFAULT 0,
      seeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    ```
- **`isRpgSchemaReady` 更新（必須）**:
  - `RPG_TABLES` に `'rpg_shop_seeds'` を追加する。
  - `RPG_PROFILE_COLUMNS` に `'equip_accessory'` を追加する。
  - さらに `rpg_inventory`（`enhance_lv`, `enchant_id`）および `rpg_shop`（`shop_id`, `faction_only`, `preset_key`）のカラム存在も検査し、既存 DB で確実に DDL が走るようにする。
- **既存ギルドへの安全なマイグレーション＆初期シード（`seedShopListings`、`CURRENT_SHOP_SEED_VERSION = 1`）**:
  - ギルド単位のアドバイザリロック付きトランザクション内で `rpg_shop_seeds.seeded_version` を確認する。
  - `seeded_version >= 1` なら即終了する（運営・従業員が削除・編集した出品を二度と復活・上書きしない）。
  - 初回（`seeded_version < 1`）のみ以下を順に実行する:
    1. 既存の手動出品（`preset_key IS NULL`）の `shop_id` を、`rpg_item_defs` の `type` に応じて自動振り分けバックフィルする（`armor → guardian`, `accessory → arcana_atelier`, `consumable → potion_lab`, `tome → magia_store`, `material → crystal_vein`, その他 → `arms_forge`）。
    2. そのギルドの `rpg_shop` に既に存在する `item_id` 集合を取得し、`BASE_SHOP_LISTINGS` のうち既に同じ `item_id` が出品済みのものはスキップして重複出品を防ぐ。未出品のプリセットのみ `ON CONFLICT (guild_id, preset_key) WHERE preset_key IS NOT NULL DO NOTHING` で投入する。
    3. `rpg_shop_seeds` の `seeded_version` を `1` に upsert する。

### 4.3 9店舗定義・派閥割引・派閥限定（`shops.ts`, `shop.ts`, `api/.../rpg/shop/route.ts`）

- `dashboard/src/lib/rpg/shops.ts`（純粋モジュール、DB・DOM 非依存）:
  - `RPG_SHOP_IDS`: 9店舗 ID
  - `RPG_SHOP_GROUPS`: 3系統（`equip: '装備系'`, `consumable: '回復・消耗品系'`, `growth: '強化・育成系'`）
  - `SHOP_DEFS`: 各店舗の `id`, `name`, `shortName`, `group`, `kind: 'shop' | 'workshop'`, `desc`, `defaultDiscountCat: FactionShopDiscountCategory`
    - `arms_forge`: `group: 'equip'`, `kind: 'shop'`, `defaultDiscountCat: 'attack'`
    - `guardian`: `group: 'equip'`, `kind: 'shop'`, `defaultDiscountCat: 'defense'`
    - `arcana_atelier`: `group: 'equip'`, `kind: 'shop'`, `defaultDiscountCat: null`
    - `potion_lab`: `group: 'consumable'`, `kind: 'shop'`, `defaultDiscountCat: 'heal'`
    - `magia_store`: `group: 'consumable'`, `kind: 'shop'`, `defaultDiscountCat: 'attack'`
    - `travelers`: `group: 'consumable'`, `kind: 'shop'`, `defaultDiscountCat: 'explore'`
    - `enchant_workshop`: `group: 'growth'`, `kind: 'workshop'`, `defaultDiscountCat: null`
    - `crystal_vein`: `group: 'growth'`, `kind: 'shop'`, `defaultDiscountCat: null`
    - `lost_relic`: `group: 'growth'`, `kind: 'shop'`, `defaultDiscountCat: null`
- **割引計算 `effectiveShopPrice(listing, faction)`**:
  - `cat = listing.item.discount_cat ?? SHOP_DEFS[listing.shop_id].defaultDiscountCat`
  - `faction !== 'none' && cat !== null && FACTION_DEFS[faction].shopDiscountCategory === cat` のとき **15% OFF**:
    `price === 0 ? 0 : Math.max(1, Math.floor(price * 0.85))`
  - それ以外は定価。
- **`buyListing(pool, guildId, userId, listingId, rank, faction)`**:
  - `listing.faction_only` が設定されている場合、`faction !== listing.faction_only` なら HTTP 403（`'この商品は指定派閥限定です'`）。
  - 割引後の価格をサーバー側で必ず再計算し、残高確認・引き落とし・在庫減算・付与を1トランザクションで実行する。
- **`GET /api/member/guilds/[guild_id]/rpg/shop`**:
  - 既存フィールド（`listings`, `rank`, `balance`, `currency_name`）を維持（`RpgLoadError.test.tsx` 互換）。
  - 追加フィールド: `faction`, 各 listing の `discounted_price`, `discount_pct`、`exchanges`（無色の庭交換所定義）、`material_counts`（所持素材・消耗品数）。

### 4.4 強化工房｜エンチャント（`enchant.ts`, `enchantServer.ts`, `api/.../rpg/enchant/route.ts`）

- 対象: 所持中の `weapon | armor | accessory`（**装備中のままでも強化・エンチャント可**、即 `RpgProfileView` に反映）。
- **強化上限**: `MAX_ENHANCE_LV = 10`
- **強化ステータス上昇 `enhanceStatBonus(item, enhanceLv)`**:
  - `enhanceLv <= 0` ならすべて 0。
  - `item.stats[k] > 0` の各項目について:
    - `hp`: `Math.max(enhanceLv * 3, Math.round(item.stats.hp * 0.12 * enhanceLv))`
    - `atk / mag / def`: `Math.max(enhanceLv, Math.round(item.stats[k] * 0.12 * enhanceLv))`
  - すべての基礎値が `<= 0` のカスタム装備は、`weapon → atk`, `armor → def`, `accessory → mag` に `+enhanceLv`。
- **強化コストと成功率 `ENHANCE_TABLE[1..10]`**:

| 強化後 | 成功率 | 通貨コスト | 必要素材 |
|---:|---:|---:|---|
| +1 | 100% | 100 | `enhance_shard` ×1 |
| +2 | 100% | 150 | `enhance_shard` ×1 |
| +3 | 100% | 220 | `enhance_shard` ×2 |
| +4 | 90% | 320 | `enhance_shard` ×2 |
| +5 | 80% | 450 | `enhance_shard` ×3 |
| +6 | 70% | 650 | `enhance_crystal` ×1 |
| +7 | 60% | 900 | `enhance_crystal` ×2 |
| +8 | 50% | 1,250 | `enhance_crystal` ×2 |
| +9 | 40% | 1,700 | `enhance_crystal` ×3 |
| +10 | 30% | 2,400 | `enhance_crystal` ×4 |

  - 失敗時は通貨と素材のみ消費し、**`enhance_lv` は維持・装備の破損は一切なし**。
  - 1トランザクション内で装備行と素材行を `FOR UPDATE` でロックし、残高不足・素材不足・上限到達時は何も消費せず返す。

- **エンチャント10種 `ENCHANT_DEFS`（100%成功・1枠上書き）**:

| ID | 名前 | 必要素材 | 通貨 | 効果 |
|---|---|---|---:|---|
| `flame` | 炎の刻印 | `stone_fire` ×1 | 300 | ATK +3, MAG +2 |
| `frost` | 氷の刻印 | `stone_ice` ×1 | 300 | DEF +3, MAG +2 |
| `bolt` | 雷の刻印 | `stone_thunder` ×1 | 300 | SPD +3, ATK +2 |
| `gale` | 風の刻印 | `stone_wind` ×1 | 300 | SPD +4, HP +10 |
| `terra` | 土の刻印 | `stone_earth` ×1 | 300 | DEF +4, HP +15 |
| `radiant` | 光の刻印 | `stone_light` ×1 | 300 | HP +15, 回復効果 +8% |
| `abyss` | 闇の刻印 | `stone_dark` ×1 | 300 | ATK +3, MAG +3, HP -10 |
| `prism` | 無色の刻印 | `colorless_ether_core` ×1 | 400 | HP +10, ATK +2, MAG +2, DEF +2, SPD +2 |
| `sylph` | 妖精の刻印 | `fairy_moon_blossom` ×1 | 300 | HP +15, DEF +2, 回復効果 +8% |
| `ancient` | 古代の刻印 | `relic_core` ×1 | 450 | ATK +4, MAG +4, DEF +2 |

- **`RpgProfileView` への反映（`server.ts`, `pvpServer.ts`, `engine.ts`）**:
  - `equipment` に `accessory: RpgEquippedGear | null` を追加。`weapon / armor / accessory` は `RpgItemDef & { enhance_lv?: number; enchant_id?: string | null }` を保持（既存互換）。
  - `gear_bonus` = 武器・防具・魔装具の基礎値 ＋ `enhanceStatBonus` ＋ エンチャント補正の合計。
  - `gear_spd: number` を追加 = 装備3部位の `spd` ＋ エンチャントの `spd` 合計。`engine.ts` の `stats()` と `pvpServer.ts` の `loadFighter()` で `spd` に加算する。
  - `heal_rate` = `factionHealRate(faction) + 装着中エンチャントの heal_rate 合計`。
  - `gear_blocked` に `'accessory'` を含める。

### 4.5 無色の庭 専用交換所（`COLORLESS_EXCHANGES`, `POST /api/member/guilds/[guild_id]/rpg/exchange`）

- 定義はコード固定（`ENHANCE_TABLE` / `ENCHANT_DEFS` と同様。運営編集 UI・専用DBテーブルは作らない）。
- サーバー側で `faction === 'colorless'` を厳密チェックし、他派閥からの要求は HTTP 403 で拒否する。
- 既存の採集・ドロップ素材を中心に交換できる5レシピ（1トランザクションで素材・通貨を消費しアイテム付与）:

| ID | 交換品 | 必要素材 | 通貨 |
|---|---|---|---:|
| `ex_ether_core` | 無垢のエーテル核 ×1 | `magic_crystal` ×3, `wisp_dust` ×2 | 0 |
| `ex_enhance_crystal` | 強化結晶 ×1 | `iron_ore` ×4, `magic_crystal` ×1 | 0 |
| `ex_prism_orb` | 無色のプリズム ×2 | `wisp_dust` ×3, `herb` ×3 | 50 |
| `ex_blank_ring` | 無銘の魔装環 ×1 | `colorless_ether_core` ×2, `iron_ore` ×4 | 200 |
| `ex_astral_blade` | 無色の星剣 ×1（**交換所限定**） | `colorless_ether_core` ×3, `wolf_fang` ×5, `magic_crystal` ×3 | 500 |

### 4.6 画面と 2D RPG の役割分担

- **Web UI（メンバー画面 RPG タブ）**:
  - `RpgShop.tsx`: 3系統のタブ（装備系・回復/消耗品系・強化/育成系）＋ 各店舗ボタン ＋ 無色の庭専用交換所タブ（無色の庭所属時のみ交換実行可、他派閥は案内表示）。派閥割引（15% OFF の取消線＋割引価格表示）と派閥限定バッジを表示。`enchant_workshop` 選択時は `RpgEnchant.tsx` を表示する。
  - `RpgEnchant.tsx`: 強化（成功率・必要通貨/素材・破損/低下なしの明記・結果トースト）とエンチャント刻印（10種選択・上書き確認）。強化工房・無色の庭専用交換所は Web UI 専用（`RpgMarket.tsx`・`RpgFaction.tsx` と同じ位置づけ）。
  - `RpgItems.tsx`: 魔装具 (`accessory`) の装備/解除ボタン、強化値 (`+N`)・刻印名バッジ、消耗品 (`consumable`) の所持数・効果概要を表示。
  - `RpgFaction.tsx`: `PHASE_BADGE[2]` を `{ label: '発動中', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' }` に変更する。
- **2D RPG（`engine.ts`, `RpgServerApi`, `app/member/[guild_id]/rpg/page.tsx`）**:
  - `serverShop()`: 店舗選択（8つの購入店舗）→ 商品一覧（派閥割引価格・派閥限定ロック表示・購入）の2段階メニューに拡張する。
  - `gearMenu()`・`drawStatus()`: 魔装具 (`accessory`) スロットと強化値 (`+N`) 表示に対応する。
  - `itemMenu()`・`chooseAction()`・`playerTurn()`・`enemiesTurn()`:
    - サーバー消耗品 API `POST /api/member/guilds/[guild_id]/rpg/use`（リクエスト `{ inv_id, in_battle, is_boss }`、レスポンス `{ item, remaining_qty }`）を追加し、ローカル道具（`save.items`）と統合して「どうぐ」に表示する。
    - **バフ減算の競合防止**: 戦闘中は `chooseAction()` で選択のみ行い（単体攻撃/単体弱体アイテムは消費前に `pickTarget()` し、キャンセル時は消費しない）、実際のサーバー消費 API 呼び出しと効果適用は `playerTurn(b, act)` 内で行う（`act.kind === 'item'` は従来通り敵より先に行動）。
    - `BattleState` に `pSpdBuff?: number` を追加し、ターン開始時に `Math.max(0, (b.pSpdBuff ?? 0) - 1)` で減算、先攻判定と回避率で素早さ `+30%` を適用する。
    - `escape: true` の消耗品は通常戦闘（`!noEscape && !boss`）で即 `'escape'` 終了させる。

### 4.7 市場・ショップ管理・運営ダッシュボード

- **市場（`market.ts`, `staff.ts`, `RpgMarket.tsx`）**:
  - 装備中チェックに `eq.accessory` を追加（`createListing` および `staff.ts` の `revertSale`）。
  - 強化済み（`enhance_lv > 0`）またはエンチャント済み（`enchant_id IS NOT NULL`）の装備は出品不可とし、HTTP 400 `'強化・エンチャント済みの装備は市場に出品できません'` を返す。
  - `consumable` は `material` と同じくスタック扱い（複数個出品・所持上限チェック・取引取消）にする。
  - 未強化の派閥限定品は通常のプレイヤー市場で出品・購入可能とする（所有品保護ポリシーと整合）。
- **運営ショップ管理（`dashboard/[guild_id]/rpg/shop/page.tsx`）＆ ショップ管理タブ（`RpgStaff.tsx`）**:
  - `shop_id`（購入8店舗の選択）と `faction_only`（指定なし／全9派閥）の表示・フィルタ・編集に対応する。
  - 既存レコードの編集・保存時に `shop_id` と `faction_only` を欠落させない。
- **運営品物管理（`dashboard/[guild_id]/rpg/items/page.tsx`）**:
  - `accessory`（ステータス＋任意 `spd`）と `consumable`（`effect` 入力欄）の追加・編集に対応する。

### 4.8 全9店舗＋交換所の初期プリセット商品一覧

#### 装備系 3店舗

| 店舗 | ID | 名前 | 種別 | 主な能力 | 定価 | 派閥限定 |
|---|---|---|---|---|---:|---|
| `arms_forge` | `oak_staff` | 樫の杖 | weapon | 攻+2 魔+4 | 180 | なし |
| `arms_forge` | `iron_sword` | 鉄の剣 | weapon | 攻+6 | 240 | なし |
| `arms_forge` | `steel_spear` | 鋼の槍 | weapon | 攻+9 | 420 | なし |
| `arms_forge` | `battle_axe` | 戦斧 | weapon | 攻+12 防-1 | 520 | なし |
| `arms_forge` | `gale_dagger` | 疾風の短剣 | weapon | 攻+7 速+3 | 460 | なし |
| `arms_forge` | `crystal_wand` | 水晶の杖 | weapon | 攻+2 魔+9（サブ以上） | 650 | なし |
| `arms_forge` | `fire_greatsword` | 紅蓮の大剣 | weapon | 攻+14 魔+4 | 900 | **炎 (`fire`)** |
| `arms_forge` | `thunder_lance` | 雷鳴の槍 | weapon | 攻+11 速+5 | 900 | **雷 (`thunder`)** |
| `arms_forge` | `dark_eclipse_blade` | 蝕影の魔剣 | weapon | 攻+12 魔+10 体-10 | 1,100 | **闇 (`dark`)** |
| `guardian` | `leather_coat` | 革のコート | armor | 体+10 防+4 | 200 | なし |
| `guardian` | `mage_robe` | 魔導のローブ | armor | 防+3 魔+3 | 280 | なし |
| `guardian` | `iron_chainmail` | 鉄兜と鎖帷子 | armor | 体+18 防+7 | 480 | なし |
| `guardian` | `knight_plate` | 騎士の重鎧 | armor | 体+28 防+11 | 780 | なし |
| `guardian` | `ice_crystal_mail` | 氷晶の鎧 | armor | 体+20 防+10 魔+4 | 920 | **氷 (`ice`)** |
| `guardian` | `earth_bastion_armor` | 不動の重鎧 | armor | 体+40 防+14 | 960 | **土 (`earth`)** |
| `arcana_atelier` | `silver_ring` | 銀の指輪 | accessory | 魔+4 | 260 | なし |
| `arcana_atelier` | `ruby_necklace` | 紅玉の首飾り | accessory | 攻+4 体+10 | 380 | なし |
| `arcana_atelier` | `guard_charm` | 守護のお守り | accessory | 防+4 体+12 | 380 | なし |
| `arcana_atelier` | `arcana_brooch` | 魔導のブローチ | accessory | 魔+7 速+1 | 560 | なし |
| `arcana_atelier` | `thunder_anklet` | 雷光の脚輪 | accessory | 攻+3 速+6 | 720 | **雷 (`thunder`)** |
| `arcana_atelier` | `earth_greatshield` | 大地の重盾 | accessory | 体+25 防+9 | 760 | **土 (`earth`)** |
| `arcana_atelier` | `dark_abyss_ring` | 深淵の指輪 | accessory | 攻+6 魔+6 速+2 体-8 | 880 | **闇 (`dark`)** |
| `arcana_atelier` | `colorless_blank_ring` | 無銘の魔装環 | accessory | 体+12 攻+4 魔+4 防+4 速+2 | 750 | **無色 (`colorless`)** |
| `arcana_atelier` | `fairy_blessing_crown` | 妖精の加護冠 | accessory | 体+20 魔+5 防+5 | 820 | **妖聖 (`fairy`)** |

#### 回復・消耗品系 3店舗

| 店舗 | ID | 名前 | 種別 | 効果 | 定価 | 派閥限定 |
|---|---|---|---|---|---:|---|
| `potion_lab` | `potion_hp` | 回復薬 | consumable | HP +60 | 80 | なし |
| `potion_lab` | `potion_hi_hp` | 上回復薬 | consumable | HP +140 | 180 | なし |
| `potion_lab` | `potion_mp` | 魔力回復薬 | consumable | MP +25 | 120 | なし |
| `potion_lab` | `potion_cure` | 清浄薬 | consumable | HP +40 + 弱体解除 | 100 | なし |
| `potion_lab` | `light_elixir` | 導きの霊薬 | consumable | HP +260 + MP +35 | 260 | **光 (`light`)** |
| `potion_lab` | `fire_rage_tonic` | 情熱の闘気薬 | consumable | 攻魔+20% (3T, 戦闘用) | 220 | **炎 (`fire`)** |
| `potion_lab` | `ice_still_ward` | 静寂の護符 | consumable | 防御+20% (3T) + 弱体解除 (戦闘用) | 220 | **氷 (`ice`)** |
| `potion_lab` | `thunder_swift_tonic` | 閃光の迅薬 | consumable | 素早さ+30% (3T, 戦闘用) | 220 | **雷 (`thunder`)** |
| `magia_store` | `scroll_flame` | 火炎の巻物 | consumable | 単体攻撃 威力38 (戦闘用) | 160 | なし |
| `magia_store` | `scroll_storm` | 嵐の巻物 | consumable | 全体攻撃 威力26 (戦闘用) | 240 | なし |
| `magia_store` | `tome_frost` | フロストの書 | tome | 氷魔法「フロスト」習得 | 420 | なし |
| `magia_store` | `tome_cure` | キュアの書 | tome | 回復魔法「キュア」習得 | 420 | なし |
| `magia_store` | `fire_hell_scroll` | 業火の巻物 | consumable | 全体攻撃 威力55 (戦闘用) | 340 | **炎 (`fire`)** |
| `magia_store` | `fire_boss_seal` | 烈火の決戦印 | consumable | 単体威力80 + 攻魔+20%(3T) (ボス専用) | 480 | **炎 (`fire`)** |
| `magia_store` | `ice_silence_orb` | 静寂の氷玉 | consumable | 単体威力40 + 弱体(3T) (戦闘用) | 300 | **氷 (`ice`)** |
| `magia_store` | `dark_tri_scroll` | 三属収束の巻物 | consumable | 全体威力48 + 弱体(2T) (戦闘用) | 380 | **闇 (`dark`)** |
| `magia_store` | `dark_void_orb` | 虚無の魔導球 | consumable | 単体威力65 + 攻魔+20%(2T) (戦闘用) | 360 | **闇 (`dark`)** |
| `magia_store` | `colorless_prism_orb` | 無色のプリズム | consumable | HP+120 + MP+30 + 弱体(2T) (戦闘用) | 320 | **無色 (`colorless`)** |
| `magia_store` | `fairy_spirit_bell` | 幻想の精霊鈴 | consumable | HP+180 + 防御+20%(3T) (戦闘用) | 280 | **妖聖 (`fairy`)** |
| `magia_store` | `tome_fairy_glow` | 幻想光波の書 | tome | 全体光魔法「幻想光波」習得 | 680 | **妖聖 (`fairy`)** |
| `travelers` | `adv_torch` | 冒険者の松明 | consumable | 単体攻撃 威力20 + 素早さ+30%(2T) | 90 | なし |
| `travelers` | `adv_rope` | 脱出の縄 | consumable | 通常戦闘から確実に逃走 | 100 | なし |
| `travelers` | `adv_key_bundle` | 解錠の鍵束 | material | 探索用素材（将来拡張対応） | 120 | なし |
| `travelers` | `adv_trap_kit` | 罠解除道具 | consumable | 防御+20%(2T) + 弱体解除 | 140 | なし |
| `travelers` | `wind_feather` | 自由の風羽 | consumable | 確実逃走 + 素早さ+30%(3T) | 180 | **風 (`wind`)** |

#### 強化・育成系 2購入店舗（＋`enchant_workshop` は強化 UI 専用）

| 店舗 | ID | 名前 | 種別 | 用途・能力 | 定価 | 派閥限定 |
|---|---|---|---|---|---:|---|
| `crystal_vein` | `enhance_shard` | 強化の欠片 | material | +1〜+5 強化素材 | 120 | なし |
| `crystal_vein` | `enhance_crystal` | 強化結晶 | material | +6〜+10 強化素材 | 450 | なし |
| `crystal_vein` | `stone_fire` | 炎の魔石 | material | 炎の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_ice` | 氷の魔石 | material | 氷の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_thunder` | 雷の魔石 | material | 雷の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_wind` | 風の魔石 | material | 風の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_earth` | 土の魔石 | material | 土の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_light` | 光の魔石 | material | 光の刻印素材 | 350 | なし |
| `crystal_vein` | `stone_dark` | 闇の魔石 | material | 闇の刻印素材 | 350 | なし |
| `crystal_vein` | `colorless_ether_core` | 無垢のエーテル核 | material | 無色の刻印・交換所素材 | 500 | **無色 (`colorless`)** |
| `crystal_vein` | `fairy_moon_blossom` | 月光の精霊花 | material | 妖精の刻印素材 | 420 | **妖聖 (`fairy`)** |
| `lost_relic` | `relic_blade` | 古代の銘剣 | weapon | 攻+16 魔+6（メイン以上） | 1,600 | なし |
| `lost_relic` | `relic_cloak` | 星屑の外套 | armor | 体+30 防+12 魔+6（メイン以上） | 1,500 | なし |
| `lost_relic` | `relic_monocle` | 古の単眼鏡 | accessory | 魔+8 速+5（サブ以上） | 1,200 | なし |
| `lost_relic` | `relic_elixir` | 古代の秘薬 | consumable | HP +350 + MP +60 | 520 | なし |
| `lost_relic` | `relic_core` | 古遺物の核 | material | 古代の刻印素材 | 680 | なし |

#### 無色の庭 専用交換所限定品

| ID | 名前 | 種別 | 能力 | 入手 |
|---|---|---|---|---|
| `colorless_astral_blade` | 無色の星剣 | weapon | 攻+13 魔+11 速+3 | 交換所 `ex_astral_blade` のみ |

#### 全9派閥の第2弾特典（`factions.ts` `phase: 2`）対応チェック

| 派閥 | `phase: 2` 特典 | 第2弾での実現先 |
|---|---|---|
| Ⅰ. 光 | 回復系アイテム割引 / 上位回復薬 | `potion_lab` 15%OFF / `light_elixir` |
| Ⅱ. 炎 | 攻撃系割引 / 炎限定武器・魔導具 / 攻撃一時上昇 / ボス専用攻撃補助 | `arms_forge`・`magia_store` 15%OFF / `fire_greatsword`・`fire_hell_scroll` / `fire_rage_tonic` / `fire_boss_seal` |
| Ⅲ. 氷 | 防御系割引 / 氷防具・魔導具 / 状態異常防止特殊アイテム | `guardian` 15%OFF / `ice_crystal_mail`・`ice_silence_orb` / `ice_still_ward` |
| Ⅳ. 雷 | 素早さ上昇アイテム / 雷限定武器 | `thunder_swift_tonic`・`thunder_anklet` / `thunder_lance` |
| Ⅴ. 風 | 探索系割引 / 移動・探索限定アイテム | `travelers` 15%OFF / `wind_feather` |
| Ⅵ. 土 | 防御・耐久割引 / 土重装備・盾 | `guardian` 15%OFF / `earth_bastion_armor`・`earth_greatshield` |
| Ⅶ. 闇 | 特殊装備 / 複数属性魔導具 | `dark_eclipse_blade`・`dark_abyss_ring` / `dark_tri_scroll`・`dark_void_orb` |
| Ⅷ. 無色 | 無色限定魔導具 / 特殊素材 / 特殊装備 / 専用交換所 | `colorless_prism_orb` / `colorless_ether_core` / `colorless_blank_ring`・`colorless_astral_blade` / `colorless_exchange` |
| Ⅸ. 妖聖 | 妖聖限定魔導具 / 幻想魔法特殊アイテム / 妖精の加護限定装備 / 希少植物・素材 | `fairy_spirit_bell` / `tome_fairy_glow` / `fairy_blessing_crown` / `fairy_moon_blossom`（妖精の刻印素材） |

## 5. こちらで判断した細部の設計決定（ご確認用）

ビルダーチェックの結果を踏まえ、以下の6点をこちらで確定しています。変えたい点があればお知らせください。

1. **`cure`（状態異常回復）・冒険用品（松明/鍵束/罠解除/風羽）の扱い**: 第2弾では独自の汎用状態異常・罠・暗闇視界拡大・マップワープまでは作らず、既存戦闘システムで今すぐ役立つ効果（HP回復・防御/素早さバフ・攻撃・確定逃走）を付与し、`cure` フラグと `解錠の鍵束` は第3弾以降の受け皿とする。
2. **強化工房・無色の庭専用交換所の提供場所**: メンバー画面の RPG タブ（Web UI）専用とし（`RpgMarket`・`RpgFaction` と同じ位置づけ）、2D ゲーム内は店舗別ショップ・魔装具装備・消耗品使用に対応する。
3. **無色の庭専用交換所のレシピ管理**: `ENHANCE_TABLE`・`ENCHANT_DEFS` と同様のコード定義（運営編集 UI なし）とし、採集・ドロップ素材を活用できる構成にする。
4. **既存ギルドへの初期プリセット投入**: 既存の手動出品の `shop_id` を種類別に自動振り分けし、同じ `item_id` がすでに出品済みの場合はプリセット投入をスキップして重複を防ぐ。
5. **市場出品ルール**: 強化済み・エンチャント済み装備は市場への出品不可（`400` エラー）。未強化の派閥限定品は市場取引可（所有品保護ポリシーと整合）。
6. **希少素材の即時活用**: 妖聖限定の「月光の精霊花」と古物商の「古遺物の核」は、強化工房の専用エンチャント（妖精の刻印・古代の刻印）の素材としてすぐ使えるようにする。

## 6. ビルダーへの委任事項

- 個別アイテムの色コード・説明文・並び順 `sort` の微調整
- UI の細かなレスポンシブクラス・アイコン選択
- テストのモック構成（`dashboard/src/lib/rpg/*.test.ts` およびコンポーネントテスト）
