const { dayKey, describeDay, startOfDay } = require('./days');

/**
 * Sorts what git knows into the shape of a morning: the last day you worked,
 * today so far, and what is still open. Repositories with nothing to say are
 * left out of each part.
 */
function buildBriefing(repositories, now, dayStartsAt) {
  const today = startOfDay(now, dayStartsAt);
  const before = repositories.flatMap((repository) => repository.commits).filter((commit) => commit.time < today);
  const lastCommit = before.reduce((latest, { time }) => (latest && latest > time ? latest : time), null);
  const lastDay = lastCommit && dayKey(lastCommit, dayStartsAt);

  const commitsWhere = (test) => repositories
    .map(({ name, folder, commits }) => ({
      name, folder, commits: commits.filter(test).sort((a, b) => a.time - b.time),
    }))
    .filter(({ commits }) => commits.length);

  return {
    last: lastCommit && {
      when: describeDay(lastCommit, now, dayStartsAt),
      repositories: commitsWhere(({ time }) => time < today && dayKey(time, dayStartsAt) === lastDay),
    },
    today: commitsWhere(({ time }) => time >= today),
    open: repositories.filter(({ files, ahead, stashes }) => files.length || ahead || stashes),
  };
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "3 changed files, 1 commit to push" */
function describeOpen({ files, ahead, stashes }) {
  return [
    files.length && plural(files.length, 'changed file'),
    ahead && `${plural(ahead, 'commit')} to push`,
    stashes && plural(stashes, 'stash').replace('stashs', 'stashes'),
  ].filter(Boolean).join(', ');
}

const capitalise = (text) => text[0].toUpperCase() + text.slice(1);

/** Plain text to paste into a chat. */
function standupText(briefing, note) {
  const list = (repositories) => repositories
    .flatMap(({ name, commits }) => commits.map(({ subject }) => `- ${name}: ${subject}`));
  const parts = [];
  if (briefing.last) parts.push(`${capitalise(briefing.last.when.replace(/^on /, ''))}`, ...list(briefing.last.repositories), '');
  parts.push('Today');
  parts.push(...list(briefing.today));
  if (note) parts.push(...note.split('\n').filter((line) => line.trim()).map((line) => `- ${line.trim()}`));
  if (!note && !briefing.today.length) {
    parts.push(...briefing.open.map((repository) => `- ${repository.name}: finish ${describeOpen(repository)}`));
  }
  if (parts.at(-1) === 'Today') parts.push('- ');
  return parts.join('\n');
}

module.exports = { buildBriefing, describeOpen, standupText };
