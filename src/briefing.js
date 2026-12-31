const { MORNING_DAYS, dayKey, describeDay, startOfDay } = require('./days');
const { plural, withoutRepeats, workLines, workWhere } = require('./work');

/** Every moment something was committed or ticked off. */
const momentsOf = (repositories, done) => [...repositories.flatMap(({ commits }) => commits), ...done].map(({ time }) => time);

/**
 * Sorts what git and the journal know into the shape of a morning: the last day
 * you worked, today so far, and what is still open.
 */
function buildBriefing(allRepositories, allDone, now, dayStartsAt) {
  const repositories = withoutRepeats(allRepositories);
  const today = startOfDay(now, dayStartsAt);
  const earliest = new Date(today);
  earliest.setDate(earliest.getDate() - MORNING_DAYS);
  // Finished notes are kept for longer than commits are read, and must not make an old day look like the last one.
  const done = allDone.filter(({ time }) => time >= earliest);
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

/** What you did and what you will do. Without notes to go by, unfinished work stands in for the plan. */
function standupText(briefing, notes) {
  const { last, today, open } = briefing;
  const plan = [...workLines(today), ...notes.map((note) => `- ${note}`)];
  if (!plan.length) plan.push(...open.map((repository) => `- ${repository.name}: finish ${describeOpen(repository)}`));
  if (!plan.length) plan.push('- ');
  const done = last ? [capitalise(last.when.replace(/^on /, '')), ...workLines(last), ''] : [];
  return [...done, 'Today', ...plan].join('\n');
}

module.exports = { buildBriefing, describeOpen, standupText };
