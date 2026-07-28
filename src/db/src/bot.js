const { Telegraf } = require('telegraf');
const db = require('./db/reminders');
const { parseReminderInput } = require('./parser');

const HELP_TEXT = `
*MRemindlyBot* — your reminder assistant

Just talk to me naturally:
- "remind me to call John in 20 minutes"
- "check email tomorrow at 10am"
- "remind me every day at 8am to take vitamins"
- "every Sunday at 1pm water the plants"
- "pay rent every 1st of the month at 7pm"

If I can't find a time in your message, I'll save it as a note instead.

*Commands*
/add — start a guided reminder
/list — see your active reminders & notes
/formats — supported date/time formats
/settings — change your timezone
/cancel — cancel the current /add flow
/help — show this message
`.trim();

const FORMATS_TEXT = `
*Supported formats*

One-off:
- "in 20 minutes", "in 2 hours"
- "tomorrow at 10am", "next Monday at 10am"
- "at 8pm", "on July 30 at 3pm"

Recurring:
- "every day at 8am"
- "every weekday at 9:30am"
- "every sunday at 1pm"
- "every 1st of the month at 7pm"
- "every 15 minutes" / "every 2 hours"

No time found? It's saved as a note instead.
`.trim();

const pendingAdd = new Map(); // telegramId -> true while in /add flow

function createBot(token) {
  const bot = new Telegraf(token);

  bot.start(async (ctx) => {
    await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    await ctx.replyWithMarkdown(
      `Hey ${ctx.from.first_name || ''}! I'm *MRemindlyBot* 👋\n\n${HELP_TEXT}`
    );
  });

  bot.help((ctx) => ctx.replyWithMarkdown(HELP_TEXT));
  bot.command('formats', (ctx) => ctx.replyWithMarkdown(FORMATS_TEXT));

  bot.command('add', async (ctx) => {
    pendingAdd.set(ctx.from.id, true);
    await ctx.reply('What would you like me to remind you about, and when? (e.g. "call the dentist tomorrow at 10am")');
  });

  bot.command('cancel', async (ctx) => {
    if (pendingAdd.delete(ctx.from.id)) {
      await ctx.reply('Cancelled.');
    } else {
      await ctx.reply('Nothing to cancel.');
    }
  });

  bot.command('settings', async (ctx) => {
    const user = await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    await ctx.reply(
      `Your timezone is currently set to: ${user.timezone}\n\nTo change it, send:\n/settimezone Continent/City\n\ne.g. /settimezone America/New_York`
    );
  });

  bot.command('settimezone', async (ctx) => {
    const tz = ctx.message.text.replace('/settimezone', '').trim();
    if (!tz) {
      return ctx.reply('Usage: /settimezone Continent/City (e.g. /settimezone Europe/London)');
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz }); // throws if invalid
      await db.setUserTimezone(ctx.from.id, tz);
      await ctx.reply(`Timezone set to ${tz} ✅`);
    } catch {
      await ctx.reply(`"${tz}" doesn't look like a valid IANA timezone. Try something like "America/New_York".`);
    }
  });

  bot.command('list', async (ctx) => {
    const user = await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    const items = await db.listActiveReminders(user.id);

    if (items.length === 0) {
      return ctx.reply("You don't have any active reminders or notes. Try /add to create one!");
    }

    for (const item of items) {
      const label = item.is_note
        ? `📝 ${item.message}`
        : item.recurrence
        ? `🔁 ${item.message}\n   next: ${new Date(item.remind_at).toLocaleString('en-US', { timeZone: user.timezone })}`
        : `⏰ ${item.message}\n   ${new Date(item.remind_at).toLocaleString('en-US', { timeZone: user.timezone })}`;

      await ctx.reply(label, {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🗑 Delete', callback_data: `delete:${item.id}` },
              ...(item.is_note ? [] : [{ text: '⏸ Toggle', callback_data: `toggle:${item.id}` }]),
            ],
          ],
        },
      });
    }
  });

  // Inline button handlers
  bot.action(/^delete:(\d+)$/, async (ctx) => {
    const id = parseInt(ctx.match[1], 10);
    const user = await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    await db.deleteReminder(id, user.id);
    await ctx.answerCbQuery('Deleted');
    await ctx.editMessageText('🗑 Deleted.');
  });

  bot.action(/^toggle:(\d+)$/, async (ctx) => {
    const id = parseInt(ctx.match[1], 10);
    const user = await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    await db.toggleReminder(id, user.id);
    await ctx.answerCbQuery('Toggled');
    await ctx.editMessageText('⏸ Toggled active/inactive. Run /list to see current state.');
  });

  bot.action(/^done:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery('Nice work!');
    await ctx.editMessageText('✅ Marked done.');
  });

  bot.action(/^snooze:(\d+):(10m|1h|1d)$/, async (ctx) => {
    const id = parseInt(ctx.match[1], 10);
    const unit = ctx.match[2];
    const reminder = await db.getReminderById(id);
    if (!reminder) return ctx.answerCbQuery('Reminder not found.');

    const now = new Date();
    const next =
      unit === '10m' ? new Date(now.getTime() + 10 * 60 * 1000) :
      unit === '1h' ? new Date(now.getTime() + 60 * 60 * 1000) :
      new Date(now.getTime() + 24 * 60 * 60 * 1000);

    await db.rescheduleReminder(id, next);
    await ctx.answerCbQuery('Snoozed');
    await ctx.editMessageText(`⏰ Snoozed — I'll remind you again at ${next.toLocaleString()}.`);
  });

  // Free-text handling: NLP reminder creation and /add flow
  bot.on('text', async (ctx) => {
    if (ctx.message.text.startsWith('/')) return; // let command handlers deal with it

    const user = await db.getOrCreateUser(ctx.from.id, ctx.chat.id);
    const wasInAddFlow = pendingAdd.delete(ctx.from.id);
    const parsed = parseReminderInput(ctx.message.text, user.timezone);

    if (parsed.type === 'recurring') {
      const created = await db.createReminder({
        userId: user.id,
        chatId: ctx.chat.id,
        message: parsed.message,
        remindAt: computeFirstRun(parsed.cron),
        recurrence: parsed.cron,
        isNote: false,
      });
      return ctx.reply(`🔁 Got it — I'll remind you "${created.message}" ${parsed.humanized}.`);
    }

    if (parsed.type === 'one-off') {
      const created = await db.createReminder({
        userId: user.id,
        chatId: ctx.chat.id,
        message: parsed.message,
        remindAt: parsed.date,
        recurrence: null,
        isNote: false,
      });
      return ctx.reply(`⏰ Got it — I'll remind you "${created.message}" on ${parsed.date.toLocaleString('en-US', { timeZone: user.timezone })}.`);
    }

    // No time found -> save as note, but only if they explicitly asked via /add
    // or the message looks intentional (avoid turning every random message into a note)
    if (wasInAddFlow) {
      const created = await db.createReminder({
        userId: user.id,
        chatId: ctx.chat.id,
        message: parsed.message,
        isNote: true,
      });
      return ctx.reply(`📝 Saved as a note: "${created.message}" (no time was found).`);
    }

    return ctx.reply(
      "I couldn't find a time in that. Try something like \"remind me to call John in 20 minutes\", or use /add to save it as a note."
    );
  });

  return bot;
}

function computeFirstRun(cronExpr) {
  const cronParser = require('cron-parser');
  const interval = cronParser.parseExpression(cronExpr);
  return interval.next().toDate();
}

module.exports = { createBot };
