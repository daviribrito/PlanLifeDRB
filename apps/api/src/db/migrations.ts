/**
 * Migrações versionadas via PRAGMA user_version. Nunca edite uma migração já publicada —
 * adicione uma nova ao final do array.
 */
export const migrations: string[] = [
  /* 1 — esquema inicial */ `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    timezone      TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL UNIQUE,
    expires_at  TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );

  -- Rotina / Agenda --------------------------------------------------------
  CREATE TABLE plans (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT,
    kind        TEXT NOT NULL DEFAULT 'custom',
    start_date  TEXT NOT NULL,
    end_date    TEXT NOT NULL,
    source      TEXT NOT NULL DEFAULT 'manual',
    meta        TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX idx_plans_user ON plans(user_id);

  CREATE TABLE habits (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    description     TEXT,
    icon            TEXT,
    color           TEXT,
    category        TEXT,
    template_key    TEXT,
    frequency_type  TEXT NOT NULL,
    weekdays        TEXT,
    times_per_week  INTEGER,
    target_minutes  INTEGER,
    reminder_time   TEXT,
    start_date      TEXT NOT NULL,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX idx_habits_user ON habits(user_id);

  CREATE TABLE habit_checkins (
    habit_id    TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    date        TEXT NOT NULL,
    value       INTEGER,
    note        TEXT,
    created_at  TEXT NOT NULL,
    PRIMARY KEY (habit_id, date)
  );

  CREATE TABLE events (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title            TEXT NOT NULL,
    description      TEXT,
    kind             TEXT NOT NULL DEFAULT 'event',
    category         TEXT,
    color            TEXT,
    date             TEXT NOT NULL,
    start_time       TEXT,
    end_time         TEXT,
    recurrence       TEXT,
    important        INTEGER NOT NULL DEFAULT 0,
    reminder_minutes INTEGER,
    plan_id          TEXT REFERENCES plans(id) ON DELETE CASCADE,
    habit_id         TEXT REFERENCES habits(id) ON DELETE CASCADE,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  );
  CREATE INDEX idx_events_user_date ON events(user_id, date);
  CREATE INDEX idx_events_plan ON events(plan_id);
  CREATE INDEX idx_events_habit ON events(habit_id);

  CREATE TABLE event_exceptions (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    date     TEXT NOT NULL,
    PRIMARY KEY (event_id, date)
  );

  CREATE TABLE event_completions (
    event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (event_id, date)
  );

  -- Finanças --------------------------------------------------------------
  CREATE TABLE accounts (
    id                    TEXT PRIMARY KEY,
    user_id               TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name                  TEXT NOT NULL,
    type                  TEXT NOT NULL,
    initial_balance_cents INTEGER NOT NULL DEFAULT 0,
    archived              INTEGER NOT NULL DEFAULT 0,
    created_at            TEXT NOT NULL
  );

  CREATE TABLE transactions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id   TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    type         TEXT NOT NULL CHECK (type IN ('income','expense')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    category     TEXT NOT NULL,
    description  TEXT,
    date         TEXT NOT NULL,
    created_at   TEXT NOT NULL
  );
  CREATE INDEX idx_tx_user_date ON transactions(user_id, date);

  CREATE TABLE goals (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'other',
    target_cents INTEGER NOT NULL CHECK (target_cents > 0),
    deadline     TEXT,
    description  TEXT,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
  );

  CREATE TABLE goal_contributions (
    id           TEXT PRIMARY KEY,
    goal_id      TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
    date         TEXT NOT NULL,
    note         TEXT,
    created_at   TEXT NOT NULL
  );
  CREATE INDEX idx_contrib_goal ON goal_contributions(goal_id);

  CREATE TABLE budgets (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    month       TEXT NOT NULL,
    category    TEXT NOT NULL,
    limit_cents INTEGER NOT NULL CHECK (limit_cents > 0),
    UNIQUE (user_id, month, category)
  );

  -- Cofre de senhas -------------------------------------------------------
  CREATE TABLE vault_config (
    user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    salt             TEXT NOT NULL,
    kdf              TEXT NOT NULL,
    wrapped_dek      TEXT NOT NULL,
    totp_secret_enc  TEXT NOT NULL,
    totp_confirmed   INTEGER NOT NULL DEFAULT 0,
    last_totp_step   INTEGER NOT NULL DEFAULT 0,
    failed_attempts  INTEGER NOT NULL DEFAULT 0,
    locked_until     TEXT,
    rotation_days    INTEGER NOT NULL DEFAULT 90,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  );

  CREATE TABLE vault_entries (
    id                  TEXT PRIMARY KEY,
    user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data_enc            TEXT NOT NULL,
    created_at          TEXT NOT NULL,
    password_changed_at TEXT NOT NULL,
    updated_at          TEXT NOT NULL
  );
  CREATE INDEX idx_vault_user ON vault_entries(user_id);

  -- Notificações ----------------------------------------------------------
  CREATE TABLE notifications (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT,
    link        TEXT,
    severity    TEXT NOT NULL DEFAULT 'info',
    dedupe_key  TEXT NOT NULL,
    due_at      TEXT,
    read_at     TEXT,
    created_at  TEXT NOT NULL,
    UNIQUE (user_id, dedupe_key)
  );
  CREATE INDEX idx_notif_user ON notifications(user_id, read_at);

  -- IA --------------------------------------------------------------------
  CREATE TABLE ai_settings (
    user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider     TEXT NOT NULL,
    model        TEXT NOT NULL,
    api_key_enc  TEXT,
    base_url     TEXT,
    temperature  REAL NOT NULL DEFAULT 0.4,
    updated_at   TEXT NOT NULL
  );

  CREATE TABLE ai_conversations (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE ai_messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content         TEXT NOT NULL,
    actions         TEXT,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX idx_ai_msg_conv ON ai_messages(conversation_id, created_at);
  `,
  /* 2 — códigos de recuperação do cofre (uso único) */ `
  CREATE TABLE vault_recovery_codes (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash  TEXT NOT NULL,
    used_at    TEXT
  );
  CREATE INDEX idx_vault_recovery_user ON vault_recovery_codes(user_id);
  `,
  /* 3 — layout da tela de Início (lib/home-layout.ts). NULL = layout padrão. Validado pelo Zod. */ `
  ALTER TABLE users ADD COLUMN home_layout TEXT;
  `,
];
