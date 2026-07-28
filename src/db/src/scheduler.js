const cronParser = require('cron-parser');
const db = require('./db/reminders');

function buildSnoozeKeyboard(reminderId) {
  return {
    inline_keyboard: [
      [
        { text: '⏰ 10 min', callback_data: `snooze:${reminderId}:10m` },
        { text: '⏰ 1 hour', callback_data: `snooze:${reminderId}:1h` },
        { text: '⏰ Tomorrow', callback_data: `snooze:${reminderId}:1d` },
      ],
      [{ text: '✅ Done', callback_data: `done:${reminderId}` }],
    ],
  };
}

async function fireReminder(bot, reminder) {
  try {
    await bot.telegram.sendMessage(
      reminder.chat_id,
      `🔔 Reminder: ${reminder.message}`,
      { reply_markup: buildSnoozeKeyboard(reminder.id) }
    );
  } catch (err) {
    console.error(`Failed to send reminder ${reminder.id}:`, err.message);
  }

  if (reminder.recurrence) {
    try {
      const interval = cronParser.parseExpression(reminder.recurrence);
      const next = interval.next().toDate();
      await db.rescheduleReminder(reminder.id, next);
    } catch (err) {
      console.error(`Failed to compute next occurrence for reminder ${reminder.id}:`, err.message);
      await db.deactivateReminder(reminder.id);
    }
  } else {
    await db.deactivateReminder(reminder.id);
  }
}

function startScheduler(bot) {
  const intervalMs = parseInt(process.env.POLL_INTERVAL_MS || '30000', 10);

  const tick = async () => {
    try {
      const due = await db.getDueReminders();
      for (const reminder of due) {
        await fireReminder(bot, reminder);
      }
    } catch (err) {
      console.error('Scheduler tick failed:', err.message);
    }
  };

  tick();
  setInterval(tick, intervalMs);
  console.log(`Scheduler started, polling every ${intervalMs}ms`);
}

module.exports = { startScheduler, buildSnoozeKeyboard };
