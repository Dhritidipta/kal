// A "day" here is a working day in the sense people mean it: it starts at a
// chosen hour, so a commit at 1 am still belongs to the evening before.

/** As far as the morning page looks back. Further away there is no "last working day" to speak of. */
const MORNING_DAYS = 14;

/** The moment the day containing `now` began. */
function startOfDay(now, dayStartsAt) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), dayStartsAt);
  if (start > now) start.setDate(start.getDate() - 1);
  return start;
}

/** A name for the day that sorts and compares, such as "2026-12-29". */
function dayKey(now, dayStartsAt) {
  const day = startOfDay(now, dayStartsAt);
  const pad = (number) => String(number).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** "yesterday", or the weekday or date when that was longer ago. */
function describeDay(then, now, dayStartsAt) {
  const from = startOfDay(then, dayStartsAt);
  const to = startOfDay(now, dayStartsAt);
  // Rounded, because a day is 23 or 25 hours long when the clocks change.
  const days = Math.round((to - from) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `on ${from.toLocaleDateString('en-GB', { weekday: 'long' })}`;
  return `on ${from.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
}

/** True from `hour` until the day ends, which can be after midnight. */
function isPastHour(hour, now, dayStartsAt) {
  const from = startOfDay(now, dayStartsAt);
  from.setHours(hour);
  return now >= from;
}

module.exports = { MORNING_DAYS, startOfDay, dayKey, describeDay, isPastHour };
