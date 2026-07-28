const chrono = require('chrono-node');

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

/**
 * Try to detect a recurring pattern in the text and produce:
 *   - a cron expression
 *   - the remaining "message" text (with the recurrence phrase stripped)
 * Returns null if no recurrence pattern is found.
 *
 * Supported patterns (case-insensitive):
 *   every day at 8am
 *   every weekday at 9:30am
 *   every sunday at 1pm
 *   every 1st of the month at 7pm
 *   every 15th at 9am
 *   every N minutes / every N hours
 */
function extractRecurrence(text) {
  let m;

  // every <N> minutes/hours
  m = text.match(/every\s+(\d+)\s+(minute|hour)s?\b/i);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = m[2].toLowerCase();
    const cron = unit === 'minute' ? `*/${n} * * * *` : `0 */${n} * * *`;
    return { cron, cleaned: text.replace(m[0], '').trim(), humanized: `every ${n} ${unit}${n > 1 ? 's' : ''}` };
  }

  // every day / every weekday at HH:MM(am/pm)
  m = text.match(/every\s+(day|weekday)\s+at\s+([\d:apm\s]+)/i);
  if (m) {
    const { hour, minute } = parseClockTime(m[2]);
    if (hour !== null) {
      const dow = m[1].toLowerCase() === 'weekday' ? '1-5' : '*';
      const cron = `${minute} ${hour} * * ${dow}`;
      return { cron, cleaned: text.replace(m[0], '').trim(), humanized: `every ${m[1]} at ${formatClock(hour, minute)}` };
    }
  }

  // every <weekday> at HH:MM(am/pm)
  m = text.match(/every\s+(sun(day)?|mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(rs(day)?)?|fri(day)?|sat(urday)?)\s+at\s+([\d:apm\s]+)/i);
  if (m) {
    const dayKey = m[1].toLowerCase();
    const dow = WEEKDAYS[dayKey.slice(0, dayKey.length >= 3 ? 3 : dayKey.length)] ?? WEEKDAYS[dayKey];
    const { hour, minute } = parseClockTime(m[8]);
    if (hour !== null && dow !== undefined) {
      const cron = `${minute} ${hour} * * ${dow}`;
      return { cron, cleaned: text.replace(m[0], '').trim(), humanized: `every ${m[1]} at ${formatClock(hour, minute)}` };
    }
  }

  // every <Nth/N> (of the month) at HH:MM(am/pm)
  m = text.match(/every\s+(\d{1,2})(st|nd|rd|th)?(\s+of\s+the\s+month)?\s+at\s+([\d:apm\s]+)/i);
  if (m) {
    const dayOfMonth = parseInt(m[1], 10);
    const { hour, minute } = parseClockTime(m[4]);
    if (hour !== null && dayOfMonth >= 1 && dayOfMonth <= 31) {
      const cron = `${minute} ${hour} ${dayOfMonth} * *`;
      return { cron, cleaned: text.replace(m[0], '').trim(), humanized: `every month on the ${dayOfMonth} at ${formatClock(hour, minute)}` };
    }
  }

  return null;
}

function parseClockTime(fragment) {
  const t = fragment.trim().toLowerCase();
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return { hour: null, minute: null };
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const ampm = m[3];
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  return { hour, minute };
}

function formatClock(hour, minute) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? 'AM' : 'PM';
  return `${h}:${String(minute).padStart(2, '0')} ${ampm}`;
}

/**
 * Strip leading "remind me to" / "remind me" phrasing so the stored
 * message is clean, e.g. "remind me to call John" -> "call John".
 */
function stripReminderPrefix(text) {
  return text.replace(/^\s*remind\s+me\s+(to\s+)?/i, '').trim();
}

/**
 * Main entry point. Given raw user text and the user's IANA timezone,
 * figure out whether this is:
 *   - a recurring reminder (cron)
 *   - a one-off reminder (specific Date)
 *   - a plain note (no time found at all)
 */
function parseReminderInput(rawText, timezone) {
  const text = stripReminderPrefix(rawText);

  const recurrence = extractRecurrence(text);
  if (recurrence) {
    const message = stripReminderPrefix(recurrence.cleaned).replace(/^,\s*/, '').trim() || text;
    return {
      type: 'recurring',
      message,
      cron: recurrence.cron,
      humanized: recurrence.humanized,
    };
  }

  const results = chrono.parse(text, new Date(), { timezone });
  if (results.length > 0) {
    const result = results[0];
    const date = result.start.date();
    const message = (text.slice(0, result.index) + text.slice(result.index + result.text.length))
      .replace(/\s+/g, ' ')
      .replace(/^[,\s]+|[,\s]+$/g, '')
      .trim() || text;
    return {
      type: 'one-off',
      message,
      date,
    };
  }

  // No time info found at all -> treat as a plain note
  return {
    type: 'note',
    message: text,
  };
}

module.exports = { parseReminderInput, extractRecurrence, stripReminderPrefix };
