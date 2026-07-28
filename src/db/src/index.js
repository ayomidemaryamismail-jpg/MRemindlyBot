require('dotenv').config();
const { createBot } = require('./bot');
const { startScheduler } = require('./scheduler');

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error('BOT_TOKEN is not set. Get one from @BotFather and add it to your environment variables.');
  process.exit(1);
}

const bot = createBot(token);

startScheduler(bot);

bot.launch().then(() => {
  console.log('MRemindlyBot is up and running (long polling).');
});

// Graceful shutdown for Railway restarts/deploys
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
