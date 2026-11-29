/**
 * Dashboard DB Migration Helpers
 * 
 * ダッシュボードAPIルートからアクセスする際に、
 * Botのinit_db()が未実行の専用Supabase DBでも動作するよう
 * 各テーブルとカラムを自動作成・追加・移行する関数群。
 */

/**
 * rank_settings テーブルの全カラムを保証する
 */
export async function ensureRankSettingsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS rank_settings (
        guild_id BIGINT PRIMARY KEY,
        whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        enable_exclude_rank_role BOOLEAN NOT NULL DEFAULT FALSE,
        exclude_rank_role_ids BIGINT[] NOT NULL DEFAULT '{}',
        ephemeral_rank_commands BOOLEAN NOT NULL DEFAULT FALSE
      )
    `);

    // 古いカラム名 (whitelist_channels等) からのリネームまたは新規追加
    const renameQueries = [
      `ALTER TABLE rank_settings RENAME COLUMN whitelist_channels TO whitelist_channel_ids`,
      `ALTER TABLE rank_settings RENAME COLUMN blacklist_channels TO blacklist_channel_ids`,
      `ALTER TABLE rank_settings RENAME COLUMN whitelist_categories TO whitelist_category_ids`,
      `ALTER TABLE rank_settings RENAME COLUMN blacklist_categories TO blacklist_category_ids`,
    ];
    for (const sql of renameQueries) {
      try { await pool.query(sql); } catch {}
    }

    const cols = [
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS enable_exclude_rank_role BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS exclude_rank_role_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS ephemeral_rank_commands BOOLEAN NOT NULL DEFAULT FALSE`,
    ];
    for (const sql of cols) { 
      try { await pool.query(sql); } catch {} 
    }
  } catch (e) {
    console.error('Failed to ensure rank_settings schema:', e);
  }
}

/**
 * evaluation_settings テーブルの全カラムを保証する
 */
export async function ensureEvaluationSettingsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS evaluation_settings (
        guild_id BIGINT PRIMARY KEY,
        forum_channel_ids BIGINT[] DEFAULT '{}',
        self_intro_channel_ids BIGINT[] DEFAULT '{}',
        is_enabled BOOLEAN DEFAULT TRUE,
        auto_generate_period BOOLEAN DEFAULT TRUE,
        auto_fail_on_deadline BOOLEAN DEFAULT FALSE
      )
    `);
    const cols = [
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS forum_channel_ids BIGINT[] DEFAULT '{}'`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS self_intro_channel_ids BIGINT[] DEFAULT '{}'`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN DEFAULT TRUE`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS auto_generate_period BOOLEAN DEFAULT TRUE`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS auto_fail_on_deadline BOOLEAN DEFAULT FALSE`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS evaluation_duration_days INT DEFAULT 14`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS period_button_enabled BOOLEAN DEFAULT FALSE`,
      `ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS period_channel_ids BIGINT[] DEFAULT '{}'`,
    ];
    for (const sql of cols) { 
      try { await pool.query(sql); } catch {} 
    }
  } catch (e) {
    console.error('Failed to ensure evaluation_settings schema:', e);
  }
}

/**
 * antigrief_settings テーブルの全カラムを保証する
 */
export async function ensureAntigriefSettingsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS antigrief_settings (
        guild_id BIGINT PRIMARY KEY,
        target_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        target_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        exempt_role_ids BIGINT[] NOT NULL DEFAULT '{}'
      )
    `);
    const cols = [
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS target_category_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS target_channel_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS exempt_role_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS ng_keywords TEXT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS admin_channel_id BIGINT`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_action TEXT NOT NULL DEFAULT 'kick'`,
      `ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_allowed_user_ids BIGINT[] NOT NULL DEFAULT '{}'`,
    ];
    for (const sql of cols) {
      try { await pool.query(sql); } catch {}
    }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS antigrief_approved_bots (
        guild_id BIGINT NOT NULL,
        bot_id BIGINT NOT NULL,
        bot_name TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'manual',
        approved_by BIGINT,
        approved_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (guild_id, bot_id)
      )
    `);
  } catch (e) {
    console.error('Failed to ensure antigrief_settings schema:', e);
  }
}

/**
 * NGワードルール（antigrief_ng_rules）テーブルを保証し、旧形式のNGキーワードを移行する
 */
export async function ensureAntigriefNgRulesSchema(pool: any) {
  await ensureAntigriefSettingsSchema(pool);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS antigrief_ng_rules (
      id SERIAL PRIMARY KEY,
      guild_id BIGINT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      keywords TEXT[] NOT NULL DEFAULT '{}',
      target_category_ids BIGINT[] NOT NULL DEFAULT '{}',
      target_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
      exempt_role_ids BIGINT[] NOT NULL DEFAULT '{}',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS antigrief_ng_rules_guild_idx ON antigrief_ng_rules (guild_id)`);

  // 旧形式（antigrief_settings.ng_keywords）を1つのルールとして移行（Bot側と同じ処理）
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      INSERT INTO antigrief_ng_rules (guild_id, name, keywords, target_category_ids, target_channel_ids, exempt_role_ids)
      SELECT s.guild_id, 'NGワード（移行）', s.ng_keywords,
             COALESCE(s.target_category_ids, '{}'), COALESCE(s.target_channel_ids, '{}'), COALESCE(s.exempt_role_ids, '{}')
      FROM antigrief_settings s
      WHERE cardinality(COALESCE(s.ng_keywords, '{}')) > 0
        AND NOT EXISTS (SELECT 1 FROM antigrief_ng_rules r WHERE r.guild_id = s.guild_id)
    `);
    await client.query(`UPDATE antigrief_settings SET ng_keywords = '{}' WHERE cardinality(COALESCE(ng_keywords, '{}')) > 0`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Failed to migrate legacy NG keywords:', e);
  } finally {
    client.release();
  }
}

/**
 * vc_coins_settings テーブルの全カラムを保証する
 */
export async function ensureVcCoinsSettingsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vc_coins_settings (
        guild_id BIGINT PRIMARY KEY,
        is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        whitelist_channels JSONB DEFAULT '[]',
        blacklist_channels JSONB DEFAULT '[]',
        whitelist_categories JSONB DEFAULT '[]',
        blacklist_categories JSONB DEFAULT '[]'
      )
    `);
    const cols = [
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS whitelist_channels JSONB DEFAULT '[]'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS blacklist_channels JSONB DEFAULT '[]'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS whitelist_categories JSONB DEFAULT '[]'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS blacklist_categories JSONB DEFAULT '[]'`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS use_common_reward BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS role_scope_per_rule BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS stack_multiple_roles BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS common_reward_amount INT NOT NULL DEFAULT 100`,
      `ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS common_reward_interval INT NOT NULL DEFAULT 10`,
    ];
    for (const sql of cols) {
      try { await pool.query(sql); } catch {}
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS vc_coins_role_rewards (
        id SERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        role_id BIGINT NOT NULL,
        reward_amount INT NOT NULL DEFAULT 100,
        reward_interval INT NOT NULL DEFAULT 10,
        is_whitelist_mode BOOLEAN NOT NULL DEFAULT TRUE,
        whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
        blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}'
      )
    `);
  } catch (e) {
    console.error('Failed to ensure vc_coins_settings schema:', e);
  }
}

/**
 * アンケート（surveys / survey_responses）テーブルを保証する。Bot側 cogs/survey.py と同じ定義。
 */
export async function ensureSurveySchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS surveys (
        id SERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        questions JSONB NOT NULL DEFAULT '[]'::jsonb,
        is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
        allow_edit BOOLEAN NOT NULL DEFAULT TRUE,
        is_open BOOLEAN NOT NULL DEFAULT TRUE,
        closes_at TIMESTAMPTZ,
        button_label TEXT NOT NULL DEFAULT '回答する',
        channel_id BIGINT,
        message_id BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS survey_responses (
        id SERIAL PRIMARY KEY,
        survey_id INT NOT NULL,
        guild_id BIGINT NOT NULL,
        user_id BIGINT NOT NULL,
        user_name TEXT NOT NULL DEFAULT '',
        answers JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (survey_id, user_id)
      )
    `);
    // パネル投稿・更新リクエストでアンケートIDを渡すために使う
    await pool.query(`ALTER TABLE panel_requests ADD COLUMN IF NOT EXISTS panel_id BIGINT`);
  } catch (e) {
    console.error('Failed to ensure survey schema:', e);
  }
}

/**
 * 評価シート記入パネル（eval_report_settings）テーブルを保証する。Bot側 cogs/eval_report.py と同じ定義。
 */
export async function ensureEvalReportSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS eval_report_settings (
        guild_id BIGINT PRIMARY KEY,
        items JSONB NOT NULL DEFAULT '[]'::jsonb,
        output_channel_id BIGINT,
        panel_title TEXT NOT NULL DEFAULT '',
        panel_description TEXT NOT NULL DEFAULT '',
        button_label TEXT NOT NULL DEFAULT ''
      )
    `);
    await pool.query(`ALTER TABLE eval_report_settings ADD COLUMN IF NOT EXISTS rating_scale INT NOT NULL DEFAULT 5`);
    // シートは1サーバー複数件。パネルはシートごとに設置する
    await pool.query(`
      CREATE TABLE IF NOT EXISTS eval_report_sheets (
        id SERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        items JSONB NOT NULL DEFAULT '[]'::jsonb,
        output_channel_id BIGINT,
        panel_title TEXT NOT NULL DEFAULT '',
        panel_description TEXT NOT NULL DEFAULT '',
        button_label TEXT NOT NULL DEFAULT '',
        rating_scale INT NOT NULL DEFAULT 5,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    // 旧設定（1サーバー1件）を最初のシートとして移す。DELETE ... RETURNING で取り出すので、Botと同時に動いても二重にならない
    await pool.query(`
      WITH moved AS (DELETE FROM eval_report_settings RETURNING *)
      INSERT INTO eval_report_sheets (guild_id, name, items, output_channel_id, panel_title, panel_description, button_label, rating_scale)
      SELECT guild_id, '評価シート', items, output_channel_id, panel_title, panel_description, button_label, rating_scale FROM moved
    `);
    // 評価員の階級ごとの送信先（{"tier3": チャンネルID, ...}）。空の階級は output_channel_id に送る
    await pool.query(`ALTER TABLE eval_report_sheets ADD COLUMN IF NOT EXISTS tier_channel_ids JSONB NOT NULL DEFAULT '{}'::jsonb`);
    // パネル設置リクエストでシートIDを渡すために使う
    await pool.query(`ALTER TABLE panel_requests ADD COLUMN IF NOT EXISTS panel_id BIGINT`);
  } catch (e) {
    console.error('Failed to ensure eval_report_settings schema:', e);
  }
}

/**
 * VC浮上報酬（vc_float_*）テーブルを保証する。Bot側 cogs/vc_float.py と同じ定義。
 */
export async function ensureVcFloatSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vc_float_settings (
        guild_id BIGINT PRIMARY KEY,
        is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        is_whitelist_mode BOOLEAN NOT NULL DEFAULT TRUE,
        channel_ids BIGINT[] NOT NULL DEFAULT '{}',
        category_ids BIGINT[] NOT NULL DEFAULT '{}',
        required_minutes INT NOT NULL DEFAULT 30,
        daily_limit INT NOT NULL DEFAULT 1,
        reset_on_leave BOOLEAN NOT NULL DEFAULT FALSE,
        exclude_muted BOOLEAN NOT NULL DEFAULT FALSE,
        exclude_deafened BOOLEAN NOT NULL DEFAULT FALSE
      )
    `);
    for (const col of ['exclude_muted', 'exclude_deafened']) {
      await pool.query(`ALTER TABLE vc_float_settings ADD COLUMN IF NOT EXISTS ${col} BOOLEAN NOT NULL DEFAULT FALSE`);
    }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vc_float_rewards (
        id SERIAL PRIMARY KEY,
        guild_id BIGINT NOT NULL,
        reward_type TEXT NOT NULL DEFAULT 'coin',
        label TEXT NOT NULL DEFAULT '',
        amount INT NOT NULL DEFAULT 0,
        weight DOUBLE PRECISION NOT NULL DEFAULT 1
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vc_float_users (
        guild_id BIGINT NOT NULL,
        user_id BIGINT NOT NULL,
        progress_minutes INT NOT NULL DEFAULT 0,
        claim_date DATE,
        claim_count INT NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id)
      )
    `);
  } catch (e) {
    console.error('Failed to ensure vc_float schema:', e);
  }
}

/**
 * evaluation_periods テーブルの全カラムを保証する
 */
export async function ensureEvaluationPeriodsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS evaluation_periods (
        guild_id BIGINT,
        user_id BIGINT,
        PRIMARY KEY (guild_id, user_id),
        start_time TIMESTAMP,
        end_time TIMESTAMP
      )
    `);
    const renames = [
      'ALTER TABLE evaluation_periods RENAME COLUMN start_date TO start_time',
      'ALTER TABLE evaluation_periods RENAME COLUMN end_date TO end_time',
      'ALTER TABLE evaluation_periods RENAME COLUMN member_id TO user_id',
      'ALTER TABLE evaluation_periods RENAME COLUMN target_user_id TO user_id',
      'ALTER TABLE evaluation_periods RENAME COLUMN target_id TO user_id',
      'ALTER TABLE evaluation_periods RENAME COLUMN server_id TO guild_id',
    ];
    for (const sql of renames) {
      try { await pool.query(sql); } catch {}
    }
    const cols = [
      'ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS guild_id BIGINT',
      'ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS user_id BIGINT',
      'ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS start_time TIMESTAMP',
      'ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS end_time TIMESTAMP',
    ];
    for (const sql of cols) {
      try { await pool.query(sql); } catch {}
    }
  } catch (e) {
    console.error('Failed to ensure evaluation_periods schema:', e);
  }
}

/**
 * room_panels テーブルを保証する
 */
export async function ensureRoomPanelsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS room_panels (
        guild_id BIGINT,
        channel_id BIGINT,
        message_id BIGINT,
        panel_type VARCHAR(50) DEFAULT 'inn',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, panel_type)
      )
    `);
    const cols = [
      'ALTER TABLE room_panels ADD COLUMN IF NOT EXISTS channel_id BIGINT',
      'ALTER TABLE room_panels ADD COLUMN IF NOT EXISTS message_id BIGINT',
      'ALTER TABLE room_panels ADD COLUMN IF NOT EXISTS panel_type VARCHAR(50) DEFAULT \'inn\'',
      'ALTER TABLE room_panels ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
    ];
    for (const sql of cols) {
      try { await pool.query(sql); } catch {}
    }
  } catch (e) {
    console.error('Failed to ensure room_panels schema:', e);
  }
}

/**
 * role_salary_settings テーブルの全カラムを保証する
 */
export async function ensureRoleSalarySettingsSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS role_salary_settings (
        guild_id BIGINT PRIMARY KEY,
        payday INT NOT NULL DEFAULT 1,
        entries JSONB NOT NULL DEFAULT '[]'
      )
    `);
    const cols = [
      `ALTER TABLE role_salary_settings ADD COLUMN IF NOT EXISTS payday INT NOT NULL DEFAULT 1`,
      `ALTER TABLE role_salary_settings ADD COLUMN IF NOT EXISTS entries JSONB NOT NULL DEFAULT '[]'`,
    ];
    for (const sql of cols) {
      try { await pool.query(sql); } catch {}
    }
  } catch (e) {
    console.error('Failed to ensure role_salary_settings schema:', e);
  }
}

/**
 * VCトリガー (auto_vc_triggers / auto_vc_config) テーブルを保証する
 */
export async function ensureAutoVcSchema(pool: any) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auto_vc_triggers (
        channel_id BIGINT PRIMARY KEY
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auto_vc_config (
        channel_id BIGINT PRIMARY KEY,
        base_name TEXT DEFAULT '',
        allow_rename BOOLEAN DEFAULT TRUE,
        include_owner_name BOOLEAN DEFAULT TRUE,
        use_numbering BOOLEAN DEFAULT FALSE,
        allow_limit_change BOOLEAN DEFAULT TRUE,
        show_panel BOOLEAN DEFAULT TRUE,
        is_invite_only BOOLEAN DEFAULT FALSE,
        invite_visible_role_ids BIGINT[] DEFAULT '{}',
        allowed_role_ids BIGINT[] DEFAULT '{}'
      )
    `);
    // 画面共有の許可（Bot の database.py と同じ列）
    await pool.query('ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS allow_stream BOOLEAN DEFAULT TRUE');
  } catch (e) {
    console.error('Failed to ensure auto_vc schema:', e);
  }
}

/**
 * すべての基本スキーマを一括保証する
 */
export async function ensureAllSchemas(pool: any) {
  await Promise.allSettled([
    ensureAutoVcSchema(pool),
    ensureRankSettingsSchema(pool),
    ensureEvaluationSettingsSchema(pool),
    ensureEvaluationPeriodsSchema(pool),
    ensureAntigriefSettingsSchema(pool),
    ensureVcCoinsSettingsSchema(pool),
    ensureVcFloatSchema(pool),
    ensureSurveySchema(pool),
    ensureEvalReportSchema(pool),
    ensureRoomPanelsSchema(pool),
    ensureRoleSalarySettingsSchema(pool),
  ]);
}
