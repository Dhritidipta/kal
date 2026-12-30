// "Work" is what someone did in some stretch of time: commits, by repository, and notes they finished.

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

/** One line for each commit and each finished note, to paste into a chat. */
function workLines({ repositories, done }) {
  return [
    ...repositories.flatMap(({ name, commits }) => commits.map(({ subject }) => `- ${name}: ${subject}`)),
    ...done.map(({ text }) => `- ${text}`),
  ];
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

module.exports = { isEmpty, plural, withoutRepeats, workLines, workWhere };
