const { dayKey, describeDay, startOfDay } = require('./days');

const DAYS_IN_WEEK = 7;

/** Two folders can share one history, as Git worktrees do. Each commit then counts for the first. */
function withoutRepeats(repositories) {
  const seen = new Set();
  return repositories.map((repository) => ({
    ...repository,
    commits: repository.commits.filter(({ hash }) => !seen.has(hash) && seen.add(hash)),
  }));
}

/** The commits and finished notes that pass `test`, oldest first. Repositories without any are left out. */
function workWhere(test, repositories, done) {
  const pick = (items) => items.filter(({ time }) => test(time)).sort((a, b) => a.time - b.time);
  return {
    repositories: repositories
      .map(({ name, folder, commits }) => ({ name, folder, commits: pick(commits) }))
      .filter(({ commits }) => commits.length),
    done: pick(done),
  };
}

const isEmpty = ({ repositories, done }) => !repositories.length && !done.length;

/** Every moment something was committed or ticked off. */
const momentsOf = (repositories, done) => [...repositories.flatMap(({ commits }) => commits), ...done].map(({ time }) => time);

/**
 * Sorts what git and the journal know into the shape of a morning: the last day
 * you worked, today so far, and what is still open.
 */
function buildBriefing(allRepositories, done, now, dayStartsAt) {
  const repositories = withoutRepeats(allRepositories);
  const today = startOfDay(now, dayStartsAt);
  const lastTime = momentsOf(repositories, done)
    .filter((time) => time < today)
    .reduce((latest, time) => (latest && latest > time ? latest : time), null);
  const lastDay = lastTime && dayKey(new Date(lastTime), dayStartsAt);

  return {
    last: lastTime && {
      when: describeDay(new Date(lastTime), now, dayStartsAt),
      ...workWhere((time) => time < today && dayKey(new Date(time), dayStartsAt) === lastDay, repositories, done),
    },
    today: workWhere((time) => time >= today, repositories, done),
    open: repositories.filter(({ files, ahead, branches, stashes }) => files.length || ahead || branches.length || stashes),
    promises: repositories.flatMap(({ name, folder, promises }) => promises.map((promise) => ({ ...promise, name, folder }))),
  };
}

/** The last seven days with work in them, newest first. */
function buildWeek(allRepositories, done, now, dayStartsAt) {
  const repositories = withoutRepeats(allRepositories);
  const days = [];
  for (let back = 0; back < DAYS_IN_WEEK; back += 1) {
    const start = startOfDay(now, dayStartsAt);
    start.setDate(start.getDate() - back);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const work = workWhere((time) => time >= start && time < end, repositories, done);
    if (!isEmpty(work)) days.push({ start, ...work });
  }
  return days;
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "3 changed files, 1 commit to push" */
function describeOpen({ files, ahead, branches, stashes }) {
  return [
    files.length && plural(files.length, 'changed file'),
    ahead && `${plural(ahead, 'commit')} to push`,
    branches.length && `${plural(branches.length, 'other branch', 'other branches')} to push`,
    stashes && plural(stashes, 'stash', 'stashes'),
  ].filter(Boolean).join(', ');
}

const capitalise = (text) => text[0].toUpperCase() + text.slice(1);

/** One line for each commit and each finished note, to paste into a chat. */
function workLines({ repositories, done }) {
  return [
    ...repositories.flatMap(({ name, commits }) => commits.map(({ subject }) => `- ${name}: ${subject}`)),
    ...done.map(({ text }) => `- ${text}`),
  ];
}

/** What you did and what you will do. Without notes to go by, unfinished work stands in for the plan. */
function standupText(briefing, notes) {
  const { last, today, open } = briefing;
  const plan = [...workLines(today), ...notes.map((note) => `- ${note}`)];
  if (!plan.length) plan.push(...open.map((repository) => `- ${repository.name}: finish ${describeOpen(repository)}`));
  if (!plan.length) plan.push('- ');
  const done = last ? [capitalise(last.when.replace(/^on /, '')), ...workLines(last), ''] : [];
  return [...done, 'Today', ...plan].join('\n');
}

/** The week from its first day to its last, the way a weekly report is read. */
function weekText(week) {
  const heading = ({ start }) => start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return week.toReversed().map((day) => [heading(day), ...workLines(day)].join('\n')).join('\n\n');
}

module.exports = { buildBriefing, buildWeek, describeOpen, isEmpty, plural, standupText, weekText };
