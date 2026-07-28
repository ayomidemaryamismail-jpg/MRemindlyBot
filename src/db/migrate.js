require('dotenv').config();
const pool = require('./pool');

const SQL = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  telegram_id   BIGINT UNIQUE NOT NULL,
  chat_id       BIGINT NOT NULL,
  timezone      TEXT NOT NULL DEFAULT 'UTC',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reminders (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id       BIGINT NOT NULL,
  message       TEXT NOT NULL,
  remind_at     TIMESTAMPTZ,        -- NULL for plain notes
  recurrence    TEXT,               -- cron expression, NULL if one-off
  is_note       BOOLEAN NOT NULL DEFAULT FALSE,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reminders_due
  ON reminders (remind_at)
  WHERE is_active = TRUE AND is_note = FALSE;

CREATE INDEX IF NOT EXISTS idx_reminders_user
  ON reminders (user_id);
`;

async function migrate() {
  console.log('Running migrations...');
  await pool.query(SQL);
  console.log('Migrations complete.');
  await pool.end();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
