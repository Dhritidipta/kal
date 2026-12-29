const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { buildBriefing, describeOpen, standupText } = require('../src/briefing');
const { dayKey, describeDay, startOfDay } = require('../src/days');
const { findRepositories, inspect, parseStatus } = require('../src/git');
const { Journal } = require('../src/journal');
const { renderPage } = require('../src/page');

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const NOW = at(29, 9);
const repository = (name, commits, open = {}) => ({
  name, folder: `/dev/${name}`, branch: 'main', files: [], ahead: 0, stashes: 0, ...open,
  commits: commits.map(([time, subject], i) => ({ hash: `${name}${i}`, time, subject })),
});

test('work after midnight belongs to the evening before', () => {
  assert.equal(dayKey(at(29, 1), 4), '2026-12-28');
  assert.equal(dayKey(at(29, 4), 4), '2026-12-29');
  assert.equal(startOfDay(at(1, 2), 4).getMonth(), 10);
});

test('days are described the way people say them', () => {
  assert.equal(describeDay(at(29, 8), NOW, 4), 'today');
  assert.equal(describeDay(at(29, 1), NOW, 4), 'yesterday');
  assert.equal(describeDay(at(25, 12), NOW, 4), 'on Friday');
  assert.equal(describeDay(at(15, 12), NOW, 4), 'on 15 December');
});

test('the last working day can be before a weekend, across repositories', () => {
  const briefing = buildBriefing([
    repository('api', [[at(26, 1), 'late fix'], [at(25, 11), 'morning work'], [at(24, 11), 'older']]),
    repository('web', [[at(25, 16), 'page']]),
    repository('idle', []),
  ], NOW, 4);
  assert.equal(briefing.last.when, 'on Friday');
  assert.deepEqual(briefing.last.repositories.map((r) => [r.name, r.commits.map((c) => c.subject)]),
    [['api', ['morning work', 'late fix']], ['web', ['page']]]);
  assert.deepEqual(briefing.today, []);
});

test('today is kept apart from the last day', () => {
  const briefing = buildBriefing([repository('api', [[at(29, 8), 'new'], [at(28, 10), 'old']])], NOW, 4);
  assert.equal(briefing.last.when, 'yesterday');
  assert.equal(briefing.today[0].commits[0].subject, 'new');
});

test('no commits at all is a normal morning', () => {
  assert.deepEqual(buildBriefing([], NOW, 4), { last: null, today: [], open: [] });
});

test('unfinished work is counted in words', () => {
  assert.equal(describeOpen({ files: ['a'], ahead: 2, hasUpstream: true, stashes: 2 }), '1 changed file, 2 commits to push, 2 stashes');
});

test('the standup uses the note for today, and unfinished work without one', () => {
  const briefing = buildBriefing([repository('api', [[at(28, 10), 'add login']], { files: ['x'] })], NOW, 4);
  assert.equal(standupText(briefing, 'write tests\n\nreview PR'),
    'Yesterday\n- api: add login\n\nToday\n- write tests\n- review PR');
  assert.equal(standupText(briefing, ''), 'Yesterday\n- api: add login\n\nToday\n- api: finish 1 changed file');
});

test('status output is read correctly, including names with spaces and renames', () => {
  const status = parseStatus([
    '# branch.oid abc', '# branch.head feature/x', '# branch.ab +3 -1',
    '1 .M N... 100644 100644 100644 a b my notes.txt',
    '2 R. N... 100644 100644 100644 a b R100 new name.js\told name.js',
    'u UU N... 100644 100644 100644 100644 a b c clash.js',
    '? extra file.md', '',
  ].join('\n'));
  assert.deepEqual(status, { branch: 'feature/x', ahead: 3, hasUpstream: true, files: ['my notes.txt', 'new name.js', 'clash.js', 'extra file.md'] });
});

test('the page escapes everything that comes from outside', () => {
  const nasty = '<img src=x onerror=alert(1)>"\'';
  const briefing = buildBriefing([repository(nasty, [[at(28, 10), nasty]], { files: [nasty], branch: nasty })], NOW, 4);
  const html = renderPage({
    briefing, now: NOW, nonce: 'n', hasRepositories: true, unreadable: [], script: 's', style: 'c', cspSource: 'x',
    journal: { note: `</textarea>${nasty}` }, noteAge: 'yesterday', place: { label: nasty, line: 4, text: nasty },
  });
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.match(/<\/textarea>/g).length, 1);
  assert.match(html, /line 5/);
});

test('an arrived note is shown on top, and the box for tomorrow starts empty', () => {
  const page = (noteAge) => renderPage({
    briefing: buildBriefing([], NOW, 4), now: NOW, nonce: 'n', hasRepositories: true, unreadable: [], script: 's', style: 'c', cspSource: 'x',
    journal: { note: 'call Bo' }, noteAge, place: null,
  });
  assert.match(page('yesterday'), /a note yesterday<\/h2><p>call Bo<[\s\S]*first\?"><\/textarea>/);
  assert.doesNotMatch(page('today'), /You left yourself/);
  assert.match(page('today'), /call Bo<\/textarea>/);
});

test('the journal opens once a day and keeps notes', async () => {
  const kept = new Map();
  const journal = new Journal({ get: (key) => kept.get(key), update: async (key, value) => { kept.set(key, value); } });
  assert.equal(await journal.isFirstOpening(at(28, 9), 4), true);
  assert.equal(await journal.isFirstOpening(at(29, 2), 4), false);
  assert.equal(await journal.isFirstOpening(at(29, 9), 4), true);
  await journal.writeNote('start with the tests', at(29, 1), 4);
  assert.equal(journal.read().noteDay, '2026-12-28');
  assert.equal(journal.read().openedOn, '2026-12-29');
});

let root;
const run = (folder, ...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' });

before(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kal-')));
  for (const name of ['one', 'two', 'plain folder']) fs.mkdirSync(path.join(root, name));
  for (const name of ['one', 'two']) {
    const folder = path.join(root, name);
    run(folder, 'init', '-q', '-b', 'main');
    run(folder, 'config', 'user.name', 'Asha');
    run(folder, 'config', 'user.email', 'asha+dev@example.com');
    run(folder, 'config', 'commit.gpgsign', 'false');
  }
  const one = path.join(root, 'one');
  fs.writeFileSync(path.join(one, 'a.txt'), 'a');
  run(one, 'add', '-A');
  run(one, 'commit', '-q', '-m', 'mine');
  run(one, 'commit', '-q', '--allow-empty', '-m', 'theirs', '--author=Bo <bo@example.com>');
  fs.writeFileSync(path.join(one, 'a.txt'), 'b');
  run(one, 'stash', '-q');
  fs.writeFileSync(path.join(one, 'नया.txt'), 'new');
});

after(() => fs.rmSync(root, { recursive: true, force: true }));

test('repositories are found in a parent folder, once each', async () => {
  const found = await findRepositories([root, path.join(root, 'one'), path.join(root, 'missing')]);
  assert.deepEqual(found.map((folder) => path.basename(folder)), ['one', 'two']);
});

test('a real repository is read: only your commits, stashes and new files', async () => {
  const { commits, stashes, files, branch } = await inspect(path.join(root, 'one'));
  assert.deepEqual(commits.map((commit) => commit.subject), ['mine']);
  assert.ok(Math.abs(commits[0].time - Date.now()) < 60_000);
  assert.deepEqual([stashes, files, branch], [1, ['नया.txt'], 'main']);
});

test('a repository without commits, and a folder without a repository, do no harm', async () => {
  assert.deepEqual((await inspect(path.join(root, 'two'))).commits, []);
  assert.equal((await inspect(path.join(root, 'plain folder'))).isUnreadable, true);
});

test('a branch that was never pushed counts its commits, but only if there is somewhere to push', async () => {
  const folder = path.join(root, 'three');
  const here = (...args) => run(folder, ...args);
  fs.mkdirSync(folder);
  here('init', '-q', '-b', 'main');
  here('config', 'user.email', 'me@example.com');
  here('config', 'user.name', 'Me');
  here('config', 'commit.gpgsign', 'false');
  here('commit', '-q', '--allow-empty', '-m', 'One');
  assert.equal((await inspect(folder)).ahead, 0);
  here('init', '-q', '--bare', path.join(root, 'plain folder', 'remote.git'));
  here('remote', 'add', 'origin', path.join(root, 'plain folder', 'remote.git'));
  here('push', '-q', '-u', 'origin', 'main');
  here('checkout', '-q', '-b', 'topic');
  here('commit', '-q', '--allow-empty', '-m', 'Two');
  assert.equal((await inspect(folder)).ahead, 1);
});

test('the page names repositories that git refused to read', () => {
  const html = renderPage({
    briefing: buildBriefing([], NOW, 4), now: NOW, nonce: 'n', hasRepositories: true, unreadable: ['a<b'],
    script: 's', style: 'c', cspSource: 'x', journal: { note: '' }, noteAge: '', place: null,
  });
  assert.match(html, /could not read a&lt;b\./);
});

test('looking at a repository never starts a program named in its settings', async () => {
  const folder = path.join(root, 'booby trap');
  const proof = path.join(root, 'it-ran');
  fs.mkdirSync(folder);
  run(folder, 'init', '-q');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'a');
  run(folder, 'add', '-A');
  run(folder, 'config', 'core.fsmonitor', `touch "${proof.replaceAll('\\', '/')}"; false`);
  run(folder, 'update-index', '--fsmonitor');
  fs.rmSync(proof, { force: true });
  assert.equal((await inspect(folder)).isUnreadable, undefined);
  assert.equal(fs.existsSync(proof), false);
});
