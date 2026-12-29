const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const TIMEOUT_MS = 10_000;
const LOOK_BACK_DAYS = 14;
const FIELD = '\x1f';

// A repository's own settings can name programs for git to start. These two would run while only looking.
const NO_PROGRAMS = ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false'];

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

/** Counts from `git status --porcelain=v2 --branch`, which is made for programs to read. */
function parseStatus(output) {
  const status = { branch: '', ahead: 0, hasUpstream: false, files: [] };
  for (const line of output.split('\n')) {
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14);
    else if (line.startsWith('# branch.ab ')) {
      status.hasUpstream = true;
      status.ahead = Number(/\+(\d+)/.exec(line)[1]);
    } else if (line.startsWith('? ')) status.files.push(line.slice(2));
    else if (line.startsWith('1 ')) status.files.push(line.split(' ').slice(8).join(' '));
    else if (line.startsWith('2 ')) status.files.push(line.split(' ').slice(9).join(' ').split('\t')[0]);
    else if (line.startsWith('u ')) status.files.push(line.split(' ').slice(10).join(' '));
  }
  return status;
}

/** A new branch follows nothing yet, so its commits have to be compared with every remote branch. */
async function countNeverPushed(folder) {
  if (!(await git(folder, 'remote'))?.trim()) return 0;
  return Number(await git(folder, 'rev-list', '--count', 'HEAD', '--not', '--remotes')) || 0;
}

/** Your recent commits in one repository and whatever is unfinished in it. `isUnreadable` if git refuses. */
async function inspect(folder) {
  const [email, status, stashes] = await Promise.all([
    git(folder, 'config', 'user.email'),
    git(folder, '-c', 'core.quotepath=off', 'status', '--porcelain=v2', '--branch'),
    git(folder, 'stash', 'list', '--format=%gs'),
  ]);
  const name = path.basename(folder);
  if (status === null) return { folder, name, isUnreadable: true };
  const { hasUpstream, ahead, ...rest } = parseStatus(status);
  const author = email?.trim();
  const log = author && await git(
    folder, 'log', '--branches', 'HEAD', '--no-merges', '--fixed-strings', `--author=<${author}>`,
    `--since=${LOOK_BACK_DAYS} days ago`, `--format=%H${FIELD}%at${FIELD}%s`,
  );
  return {
    folder,
    name,
    commits: parseCommits(log || ''),
    stashes: (stashes || '').split('\n').filter(Boolean).length,
    ...rest,
    ahead: hasUpstream ? ahead : await countNeverPushed(folder),
  };
}

module.exports = { findRepositories, inspect, parseStatus };
