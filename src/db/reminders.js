const pool = require('./pool');

async function getOrCreateUser(telegramId, chatId) {
  const existing = await pool.query('SELECT * FROM users WHERE telegram_id = $1', [telegramId]);
  if (existing.rows.length > 0) return existing.rows[0];

  const tz = process.env.DEFAULT_TIMEZONE || 'UTC';
  const inserted = await pool.query(
    'INSERT INTO users (telegram_id, chat_id, timezone) VALUES ($1, $2, $3) RETURNING *',
    [telegramId, chatId, tz]
  );
  return inserted.rows[0];
}

async function setUserTimezone(telegramId, timezone) {
  await pool.query('UPDATE users SET timezone = $1 WHERE telegram_id = $2', [timezone, telegramId]);
}

async function createReminder({ userId, chatId, message, remindAt, recurrence, isNote }) {
  const result = await pool.query(
    `INSERT INTO reminders (user_id, chat_id, message, remind_at, recurrence, is_note)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [userId, chatId, message, remindAt || null, recurrence || null, !!isNote]
  );
  return result.rows[0];
}

async function listActiveReminders(userId) {
  const result = await pool.query(
    `SELECT * FROM reminders WHERE user_id = $1 AND is_active = TRUE ORDER BY is_note ASC, remind_at ASC NULLS LAST`,
    [userId]
  );
  return result.rows;
}

async function getReminderById(id) {
  const result = await pool.query('SELECT * FROM reminders WHERE id = $1', [id]);
  return result.rows[0];
}

async function deleteReminder(id, userId) {
  await pool.query('DELETE FROM reminders WHERE id = $1 AND user_id = $2', [id, userId]);
}

async function toggleReminder(id, userId) {
  await pool.query(
    'UPDATE reminders SET is_active = NOT is_active WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
}

async function rescheduleReminder(id, newDate) {
  await pool.query('UPDATE reminders SET remind_at = $1, is_active = TRUE WHERE id = $2', [newDate, id]);
}

async function deactivateReminder(id) {
  await pool.query('UPDATE reminders SET is_active = FALSE WHERE id = $1', [id]);
}

async function getDueReminders() {
  const result = await pool.query(
    `SELECT * FROM reminders
     WHERE is_active = TRUE AND is_note = FALSE AND remind_at <= now()`
  );
  return result.rows;
}

module.exports = {
  getOrCreateUser,
  setUserTimezone,
  createReminder,
  listActiveReminders,
  getReminderById,
  deleteReminder,
  toggleReminder,
  rescheduleReminder,
  deactivateReminder,
  getDueReminders,
};
