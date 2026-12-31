const { startOfDay } = require('./days');
const { isEmpty, plural, withoutRepeats, workLines, workWhere } = require('./work');

const DAYS_IN_WEEK = 7;
/** As far as Kal looks back: enough for this month and the whole of the last two. */
const HISTORY_DAYS = 92;

/** The last `count` days, today included, that have work in them. Newest first. */
function buildDays(allRepositories, done, now, dayStartsAt, count) {
  const repositories = withoutRepeats(allRepositories);
  const days = [];
  for (let back = 0; back < count; back += 1) {
    const start = startOfDay(now, dayStartsAt);
    start.setDate(start.getDate() - back);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const work = workWhere((time) => time >= start && time < end, repositories, done);
    if (!isEmpty(work)) days.push({ start, ...work });
  }
  return days;
}

const buildWeek = (repositories, done, now, dayStartsAt) => buildDays(repositories, done, now, dayStartsAt, DAYS_IN_WEEK);

const longDate = (date) => date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const monthName = (date) => date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const clock = (time) => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const oldestFirst = (days) => days.toReversed();

/** The week from its first day to its last, the way a weekly report is read. */
function weekText(week) {
  return oldestFirst(week).map((day) => [longDate(day.start), ...workLines(day)].join('\n')).join('\n\n');
}

/** "10:12 to 18:40", from the first thing you finished to the last. What came before the first is unknown. */
function hoursOf({ repositories, done }) {
  const times = [...repositories.flatMap(({ commits }) => commits), ...done].map(({ time }) => Number(time)).sort((a, b) => a - b);
  const [first, last] = [clock(times[0]), clock(times.at(-1))];
  return first === last ? `at ${first}` : `${first} to ${last}`;
}

/** "6 commits in api and web, 1 note, 10:12 to 18:40" */
function describeDayOfWork(day) {
  const { repositories, done } = day;
  const commits = repositories.reduce((sum, repository) => sum + repository.commits.length, 0);
  const names = new Intl.ListFormat('en-GB').format(repositories.map(({ name }) => name));
  return [
    commits && `${plural(commits, 'commit')} in ${names}`,
    done.length && plural(done.length, 'note'),
    hoursOf(day),
  ].filter(Boolean).join(', ');
}

/**
 * What can be looked back at: stretches of time first, then each day with work in it, newest first.
 * Every choice is `{ title, detail, days }`.
 */
function periodsOf(days, now, dayStartsAt) {
  const thisMonth = startOfDay(now, dayStartsAt);
  const lastMonth = new Date(thisMonth.getFullYear(), thisMonth.getMonth() - 1, 1);
  const weekStart = startOfDay(now, dayStartsAt);
  weekStart.setDate(weekStart.getDate() - (DAYS_IN_WEEK - 1));

  const stretches = [
    { title: 'The last seven days', days: days.filter(({ start }) => start >= weekStart) },
    ...[thisMonth, lastMonth].map((month) => (
      { title: monthName(month), days: days.filter(({ start }) => monthName(start) === monthName(month)) }
    )),
  ].filter((stretch) => stretch.days.length);
  return [
    ...stretches.map((stretch) => ({ ...stretch, detail: plural(stretch.days.length, 'day') + ' with work' })),
    ...days.map((day) => ({ title: longDate(day.start), detail: describeDayOfWork(day), days: [day] })),
  ];
}

/** Some days as Markdown, to read, change and paste into a timesheet or a report. */
function reportText({ title, days }) {
  const sections = oldestFirst(days).map((day) => {
    const { repositories, done } = day;
    const items = [
      ...repositories.flatMap(({ name, commits }) => [`**${name}**`, '', ...commits.map(({ time, subject }) => `- ${clock(time)} ${subject}`), '']),
      ...(done.length ? ['**From your notes**', '', ...done.map(({ time, text }) => `- ${clock(time)} ${text}`), ''] : []),
    ];
    const date = longDate(day.start);
    const heading = date === title ? [] : [`## ${date}`, ''];
    return [...heading, describeDayOfWork(day), '', ...items].join('\n');
  });
  return [`# ${title}`, '', ...sections].join('\n').trimEnd() + '\n';
}

module.exports = { HISTORY_DAYS, buildDays, buildWeek, periodsOf, reportText, weekText };
