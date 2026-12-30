const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MORNING_DAYS } = require('./days');
const { GIT_PATTERN, findPromises } = require('./promises');

const TIMEOUT_MS = 10_000;
const MAX_BRANCHES = 20;
const FIELD = '\x1f';
const COMMIT_FORMAT = `--format=%H${FIELD}%at${FIELD}%s`;

// A repository's own settings can name programs for git to start. These two would run while only looking.
const NO_PROGRAMS = ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false'];
// Only the changed lines, in a shape that the user's own settings cannot alter. Shows no diff through a program either.
const PLAIN_DIFF = [
  '--patch', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', `-G${GIT_PATTERN}`,
];

/** Runs git and returns its output, or null if it failed for any reason. */
function git(folder, ...args) {
  // optional locks would let a background look at a repository get in the way of a real git command.
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  // Windows looks for git.exe in the working directory first, so that must never be the repository.
  const options = { cwd: os.homedir(), timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env };
  return new Promise((resolve) => {
    execFile('git', ['-C', folder, ...NO_PROGRAMS, ...args], options, (error, output) => resolve(error ? null : output));
  });
}

async function exists(file) {
  return fs.access(file).then(() => true, () => false);
}

/** The repositories among some folders: each folder itself, or else its direct subfolders. */
async function findRepositories(folders) {
  const found = new Map();
  const add = (folder) => found.set(process.platform === 'win32' ? folder.toLowerCase() : folder, folder);
  await Promise.all(folders.map(async (given) => {
    const folder = path.resolve(given.replace(/^~(?=$|[\\/])/, os.homedir()));
    const root = await git(folder, 'rev-parse', '--show-toplevel');
    if (root) {
      add(path.resolve(root.trim()));
      return;
    }
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map(async ({ name }) => {
      const inner = path.join(folder, name);
      if (await exists(path.join(inner, '.git'))) add(inner);
    }));
  }));
  return [...found.values()].sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
}

function parseCommits(output) {
  return output.split('\n').filter(Boolean).map((line) => {
    const [hash, seconds, subject] = line.split(FIELD);
    return { hash, time: new Date(Number(seconds) * 1000), subject };
  });
}

/** Reads `git status --porcelain=v2 --branch`, which is made for programs. `newFiles` are those git does not follow yet. */
function parseStatus(output) {
  const status = { branch: '', ahead: 0, hasUpstream: false, files: [], newFiles: [] };
  for (const line of output.split('\n')) {
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14);
    else if (line.startsWith('# branch.ab ')) {
      status.hasUpstream = true;
      status.ahead = Number(/\+(\d+)/.exec(line)[1]);
    } else if (line.startsWith('? ')) {
      status.files.push(line.slice(2));
      status.newFiles.push(line.slice(2));
    } else if (line.startsWith('1 ')) status.files.push(line.split(' ').slice(8).join(' '));
    else if (line.startsWith('2 ')) status.files.push(line.split(' ').slice(9).join(' ').split('\t')[0]);
    else if (line.startsWith('u ')) status.files.push(line.split(' ').slice(10).join(' '));
  }
  return status;
}

/** How many commits of `reference` are on no remote branch. */
async function countNeverPushed(folder, reference) {
  return Number(await git(folder, 'rev-list', '--count', reference, '--not', '--remotes')) || 0;
}

/**
 * Your other branches with commits that exist only on this computer, as `{ name, ahead }`.
 * One whose remote branch is gone was most likely merged there, so it is not reported.
 */
async function findUnpushedBranches(folder, currentBranch) {
  const output = await git(
    folder, 'for-each-ref', 'refs/heads', '--sort=-committerdate', `--count=${MAX_BRANCHES}`,
    `--format=%(refname:lstrip=2)${FIELD}%(upstream:track)`,
  );
  const names = (output ?? '').split('\n').filter(Boolean)
    .map((line) => line.split(FIELD))
    .filter(([name, track]) => name !== currentBranch && track !== '[gone]')
    .map(([name]) => name);
  const branches = await Promise.all(names.map(async (name) => (
    { name, ahead: await countNeverPushed(folder, `refs/heads/${name}`) }
  )));
  return branches.filter(({ ahead }) => ahead);
}

/** What waits to be pushed. Without a remote there is nowhere to push to, so nothing waits. */
async function findUnpushed(folder, { branch, ahead, hasUpstream }) {
  if (!(await git(folder, 'remote'))?.trim()) return { ahead: 0, branches: [] };
  return {
    // A new branch follows nothing yet, so git status cannot count for it.
    ahead: hasUpstream ? ahead : await countNeverPushed(folder, 'HEAD'),
    branches: await findUnpushedBranches(folder, branch),
  };
}

/** What only you did in the last days, in every local branch. */
const yourLog = (author, days) => [
  'log', '--branches', 'HEAD', '--no-merges', '--fixed-strings', `--author=<${author}>`, `--since=${days} days ago`,
];

/** Only your commits, but from further back than a morning needs. */
async function readHistory(folder, days) {
  const email = await git(folder, 'config', 'user.email');
  const output = email?.trim() && await git(folder, ...yourLog(email.trim(), days), COMMIT_FORMAT);
  return { folder, name: path.basename(folder), commits: parseCommits(output || '') };
}

/** Your recent commits in one repository and whatever is unfinished in it. `isUnreadable` if git refuses. */
async function inspect(folder) {
  const [email, statusOutput, stashes] = await Promise.all([
    git(folder, 'config', 'user.email'),
    git(folder, '-c', 'core.quotepath=off', 'status', '--porcelain=v2', '--branch'),
    git(folder, 'stash', 'list', '--format=%gs'),
  ]);
  const name = path.basename(folder);
  if (statusOutput === null) return { folder, name, isUnreadable: true };
  const status = parseStatus(statusOutput);
  const log = email?.trim() ? yourLog(email.trim(), MORNING_DAYS) : null;
  const [commits, unpushed, ...diffs] = await Promise.all([
    log && git(folder, ...log, COMMIT_FORMAT),
    findUnpushed(folder, status),
    log && git(folder, '-c', 'core.quotepath=off', ...log, '--format=', ...PLAIN_DIFF),
    git(folder, '-c', 'core.quotepath=off', 'diff', 'HEAD', ...PLAIN_DIFF),
  ]);
  return {
    folder,
    name,
    branch: status.branch,
    files: status.files,
    commits: parseCommits(commits || ''),
    stashes: (stashes || '').split('\n').filter(Boolean).length,
    ...unpushed,
    promises: await findPromises(folder, diffs.map((diff) => diff || ''), status.newFiles),
  };
}

module.exports = { findRepositories, inspect, parseStatus, readHistory };
