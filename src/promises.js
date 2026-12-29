// A promise is a TODO or FIXME you added lately and have not dealt with yet.
const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_FILE_BYTES = 1024 * 1024;
const MARKER = /\b(?:TODO|FIXME)\b(?:\([^)]*\))?:?\s+\S.*/;
/** What `git log -G` looks for, to skip the changes that cannot matter. */
const GIT_PATTERN = '(TODO|FIXME)';

/** The words of a promise, without the comment signs around them. Null if the line holds none. */
function promiseIn(line) {
  const words = MARKER.exec(line)?.[0];
  return words ? words.replace(/\s*(?:\*\/|-->|#}|\*})\s*$/, '').slice(0, 200) : null;
}

/** The promises in the lines a diff adds, as a map from file to a set of words. */
function promisesInDiff(diff) {
  const found = new Map();
  let file = null;
  let isHeader = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) isHeader = true;
    else if (line.startsWith('@@ ')) isHeader = false;
    else if (isHeader) {
      // A name with unusual characters comes in quotes, and a deleted file as /dev/null. Neither can be followed.
      if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6).replace(/\t$/, '') : null;
    } else if (file && line.startsWith('+')) {
      const words = promiseIn(line.slice(1));
      if (words) found.set(file, (found.get(file) ?? new Set()).add(words));
    }
  }
  return found;
}

async function readLines(file) {
  try {
    const information = await fs.lstat(file);
    if (!information.isFile() || information.size > MAX_FILE_BYTES) return [];
    return (await fs.readFile(file, 'utf8')).split(/\r?\n/);
  } catch {
    return [];
  }
}

/**
 * Finds where your promises stand now, so those already kept drop out.
 * `diffs` are your recent changes. In `newFiles`, which git does not follow yet, every line is yours.
 */
async function findPromises(folder, diffs, newFiles) {
  const yours = promisesInDiff(diffs.join('\n'));
  const files = [...new Set([...yours.keys(), ...newFiles])].sort();
  const perFile = await Promise.all(files.map(async (file) => {
    const lines = await readLines(path.join(folder, file));
    return lines.flatMap((line, index) => {
      const text = promiseIn(line);
      const isYours = text && (newFiles.includes(file) || yours.get(file).has(text));
      return isYours ? [{ file, line: index, text }] : [];
    });
  }));
  return perFile.flat();
}

module.exports = { GIT_PATTERN, findPromises, promiseIn, promisesInDiff };
