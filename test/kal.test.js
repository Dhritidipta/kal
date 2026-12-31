const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { buildBriefing, describeOpen, standupText } = require('../src/briefing');
const { dayKey, describeDay, isPastHour, startOfDay } = require('../src/days');
const { findRepositories, inspect, parseStatus, readHistory } = require('../src/git');
const { buildDays, buildWeek, periodsOf, reportText, weekText } = require('../src/history');
const { Journal } = require('../src/journal');
const { renderPage } = require('../src/page');
const { promiseIn, promisesInDiff } = require('../src/promises');

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const NOW = at(29, 9);
const brief = (repositories, done = []) => buildBriefing(repositories, done, NOW, 4);
const page = (changes) => renderPage({
  briefing: brief([]), notes: { arrived: [], forTomorrow: [] }, place: null, now: NOW, dayStartsAt: 4, nonce: 'n',
  hasRepositories: true, unreadable: [], script: 's', style: 'c', cspSource: 'x', ...changes,
});
const repository = (name, commits, open = {}) => ({
  name, folder: `/dev/${name}`, branch: 'main', files: [], ahead: 0, branches: [], stashes: 0, promises: [], ...open,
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
  const briefing = brief([
    repository('api', [[at(26, 1), 'late fix'], [at(25, 11), 'morning work'], [at(24, 11), 'older']]),
    repository('web', [[at(25, 16), 'page']]),
    repository('idle', []),
  ]);
  assert.equal(briefing.last.when, 'on Friday');
  assert.deepEqual(briefing.last.repositories.map((r) => [r.name, r.commits.map((c) => c.subject)]),
    [['api', ['morning work', 'late fix']], ['web', ['page']]]);
  assert.deepEqual(briefing.today, { repositories: [], done: [] });
});

test('today is kept apart from the last day', () => {
  const briefing = brief([repository('api', [[at(29, 8), 'new'], [at(28, 10), 'old']])]);
  assert.equal(briefing.last.when, 'yesterday');
  assert.equal(briefing.today.repositories[0].commits[0].subject, 'new');
});

test('no commits at all is a normal morning', () => {
  assert.deepEqual(brief([]), { last: null, today: { repositories: [], done: [] }, open: [], promises: [] });
});

test('unfinished work is counted in words', () => {
  assert.equal(describeOpen({ files: ['a'], ahead: 2, branches: [{}, {}], stashes: 2 }),
    '1 changed file, 2 commits to push, 2 other branches to push, 2 stashes');
});

test('the standup uses the note for today, and unfinished work without one', () => {
  const briefing = brief([repository('api', [[at(28, 10), 'add login']], { files: ['x'] })]);
  assert.equal(standupText(briefing, ['write tests', 'review PR']),
    'Yesterday\n- api: add login\n\nToday\n- write tests\n- review PR');
  assert.equal(standupText(briefing, []), 'Yesterday\n- api: add login\n\nToday\n- api: finish 1 changed file');
});

test('status output is read correctly, including names with spaces and renames', () => {
  const status = parseStatus([
    '# branch.oid abc', '# branch.head feature/x', '# branch.ab +3 -1',
    '1 .M N... 100644 100644 100644 a b my notes.txt',
    '2 R. N... 100644 100644 100644 a b R100 new name.js\told name.js',
    'u UU N... 100644 100644 100644 100644 a b c clash.js',
    '? extra file.md', '',
  ].join('\n'));
  assert.deepEqual(status, { branch: 'feature/x', ahead: 3, hasUpstream: true, files: ['my notes.txt', 'new name.js', 'clash.js', 'extra file.md'], newFiles: ['extra file.md'] });
});

test('one history in two folders is counted once', () => {
  const twice = brief([repository('api', [[at(28, 10), 'login']]), { ...repository('api', [[at(28, 10), 'login']]), name: 'api-worktree' }]);
  assert.deepEqual(twice.last.repositories.map(({ name }) => name), ['api']);
});

test('finished notes count as work, also on a day without commits', () => {
  const briefing = brief([repository('api', [[at(24, 10), 'old']])], [
    { time: at(28, 11).getTime(), text: 'review the design' }, { time: at(29, 8).getTime(), text: 'call Bo' },
  ]);
  assert.equal(briefing.last.when, 'yesterday');
  assert.equal(standupText(briefing, []), 'Yesterday\n- review the design\n\nToday\n- call Bo');
  assert.match(page({ briefing }), /From your notes[\s\S]*review the design/);
});

test('a note finished long ago does not pass for the last working day', () => {
  assert.equal(brief([], [{ time: at(1, 12).getTime(), text: 'old' }]).last, null);
});

test('the week goes from its first day to its last, without empty days', () => {
  const week = buildWeek([repository('api', [[at(29, 8), 'new'], [at(26, 1), 'late'], [at(22, 12), 'too old']])],
    [{ time: at(25, 12).getTime(), text: 'demo' }], NOW, 4);
  assert.equal(weekText(week), 'Friday 25 December\n- api: late\n- demo\n\nTuesday 29 December\n- api: new');
});

test('looking back offers stretches of time, then each day with work', () => {
  const days = buildDays([
    repository('api', [[at(29, 8), 'new'], [at(3, 10, 5), 'fix'], [at(3, 18, 40), 'more'], [new Date(2026, 10, 30, 12), 'before']]),
    repository('web', [[at(3, 12), 'page']]),
  ], [{ time: at(3, 19).getTime(), text: 'demo' }], NOW, 4, 92);
  const periods = periodsOf(days, NOW, 4);
  assert.deepEqual(periods.map(({ title, detail }) => [title, detail]), [
    ['The last seven days', '1 day with work'],
    ['December 2026', '2 days with work'],
    ['November 2026', '1 day with work'],
    ['Tuesday 29 December', '1 commit in api, at 08:00'],
    ['Thursday 3 December', '3 commits in api and web, 1 note, 10:05 to 19:00'],
    ['Monday 30 November', '1 commit in api, at 12:00'],
  ]);
  assert.equal(reportText(periods[4]), `# Thursday 3 December

3 commits in api and web, 1 note, 10:05 to 19:00

**api**

- 10:05 fix
- 18:40 more

**web**

- 12:00 page

**From your notes**

- 19:00 demo
`);
  assert.match(reportText(periods[1]), /^# December 2026\n\n## Thursday 3 December\n[^]*\n## Tuesday 29 December\n/);
  assert.match(reportText(periods[2]), /^# November 2026\n\n## Monday 30 November\n/, 'a month with a single day still says which');
});

test('an evening lasts until the day ends, not until midnight', () => {
  assert.equal(isPastHour(18, at(29, 17), 4), false);
  assert.equal(isPastHour(18, at(29, 18), 4), true);
  assert.equal(isPastHour(18, at(30, 1), 4), true);
  assert.equal(isPastHour(18, at(30, 9), 4), false);
});

test('the page escapes everything that comes from outside', () => {
  const nasty = '</textarea><img src=x onerror=alert(1)>"\'';
  const html = page({
    briefing: brief([repository(nasty, [[at(28, 10), nasty]], {
      files: [nasty], branch: nasty, branches: [{ name: nasty, ahead: 1 }], promises: [{ file: nasty, line: 1, text: nasty }],
    })], [{ time: at(28, 10).getTime(), text: nasty }]),
    notes: { arrived: [{ day: '2026-12-28', text: nasty }], forTomorrow: [nasty] },
    place: { label: nasty, line: 4, text: nasty },
    unreadable: [nasty],
  });
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.match(/<\/textarea>/g).length, 1);
  assert.match(html, /line 5/);
});

test('notes that arrived are shown on top, and the box holds only those for tomorrow', () => {
  const html = page({ notes: {
    arrived: [{ day: '2026-12-28', text: 'call Bo' }, { day: '2026-12-25', text: 'one' }, { day: '2026-12-25', text: 'two' }],
    forTomorrow: ['rest'],
  } });
  assert.match(html, /2 notes on Friday[\s\S]*a note yesterday<\/h2>\s*<p>call Bo</);
  assert.match(html, />rest<\/textarea>/);
});

const newJournal = (stored) => {
  const kept = new Map([['kal.journal', stored]]);
  return new Journal({ get: (key) => kept.get(key), update: async (key, value) => { kept.set(key, value); } });
};

test('the page opens by itself once a day', async () => {
  const journal = newJournal();
  assert.equal(await journal.isFirstToday('openedOn', at(28, 9), 4), true);
  assert.equal(await journal.isFirstToday('openedOn', at(29, 2), 4), false);
  assert.equal(await journal.isFirstToday('remindedOn', at(29, 2), 4), true);
  assert.equal(await journal.isFirstToday('openedOn', at(29, 9), 4), true);
});

test('writing for tomorrow keeps the notes that are not done yet', async () => {
  const journal = newJournal();
  await journal.writeForTomorrow('start with the tests\n\n reply to Asha ', at(29, 1), 4);
  await journal.writeForTomorrow('deploy', at(29, 9), 4);
  await journal.addForTomorrow('rest', at(29, 10), 4);
  assert.deepEqual(journal.notes(at(29, 11), 4), {
    arrived: [{ day: '2026-12-28', text: 'start with the tests' }, { day: '2026-12-28', text: 'reply to Asha' }],
    forTomorrow: ['deploy', 'rest'],
  });
});

test('a finished note moves to the work done, and is forgotten after three months', async () => {
  const journal = newJournal({ notes: [{ day: '2026-12-01', text: 'a' }, { day: '2026-12-01', text: 'b' }] });
  await journal.finish({ day: '2026-12-01', text: 'b' }, at(2, 9));
  assert.deepEqual(journal.read().done, [{ time: at(2, 9).getTime(), text: 'b' }]);
  await journal.finish({ day: '2026-12-01', text: 'never written' }, at(2, 9));
  await journal.finish({ day: '2026-12-01', text: 'a' }, new Date(2027, 2, 29, 9));
  assert.deepEqual([journal.read().notes, journal.read().done.map(({ text }) => text)], [[], ['a']]);
});

test('the note of an earlier version is kept', () => {
  const journal = newJournal({ note: 'one\n\ntwo', noteDay: '2026-12-28', openedOn: '2026-12-28' });
  assert.deepEqual(journal.notes(NOW, 4).arrived.map(({ text }) => text), ['one', 'two']);
  assert.equal(journal.read().openedOn, '2026-12-28');
  assert.equal('note' in journal.read(), false);
});

test('a promise is a marker with something to do after it', () => {
  assert.equal(promiseIn('  x(); // TODO: handle coupons'), 'TODO: handle coupons');
  assert.equal(promiseIn('<!-- FIXME(asha) wrong on phones -->'), 'FIXME(asha) wrong on phones');
  assert.equal(promiseIn('const words = ["TODO"]'), null);
  assert.equal(promiseIn('// TODOS are fine'), null);
});

test('only lines that a diff adds hold new promises', () => {
  const found = promisesInDiff([
    'diff --git a/my file.js b/my file.js', '--- a/my file.js', '+++ b/my file.js\t', '@@ -1 +1,2 @@',
    '-// TODO old one', '+// TODO new one', '+++ TODO counter',
    'diff --git a/gone.js b/gone.js', '--- a/gone.js', '+++ /dev/null', '@@ -1 +0,0 @@', '-// TODO gone',
  ].join('\n'));
  assert.deepEqual([...found].map(([file, words]) => [file, [...words]]), [['my file.js', ['TODO new one', 'TODO counter']]]);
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
  assert.deepEqual((await readHistory(path.join(root, 'one'), 92)).commits, commits);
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
  assert.match(page({ unreadable: ['a<b'] }), /could not read a&lt;b\./);
});

test('other branches that exist only here are found, unless their remote branch is gone', async () => {
  const folder = path.join(root, 'three');
  const here = (...args) => run(folder, ...args);
  here('checkout', '-q', '-b', 'merged', 'main');
  here('commit', '-q', '--allow-empty', '-m', 'Three');
  here('push', '-q', '-u', 'origin', 'merged');
  here('commit', '-q', '--allow-empty', '-m', 'Four');
  assert.deepEqual((await inspect(folder)).branches, [{ name: 'topic', ahead: 1 }]);
  here('checkout', '-q', 'main');
  assert.deepEqual((await inspect(folder)).branches, [{ name: 'merged', ahead: 1 }, { name: 'topic', ahead: 1 }]);
  here('push', '-q', 'origin', '--delete', 'merged');
  assert.deepEqual((await inspect(folder)).branches, [{ name: 'topic', ahead: 1 }]);
});

test('promises are found where they stand now, and only yours', async () => {
  const folder = path.join(root, 'two');
  const write = (name, ...lines) => fs.writeFileSync(path.join(folder, name), lines.join('\n'));
  const commit = (...args) => { run(folder, 'add', '-A'); run(folder, 'commit', '-q', '-m', 'work', ...args); };
  write('theirs.js', '// TODO: not mine');
  commit('--author=Bo <bo@example.com>');
  write('mine.js', '// TODO: kept already', '// TODO: still open');
  commit();
  run(folder, 'config', 'diff.noprefix', 'true');
  write('mine.js', 'a();', '', '  // TODO: still open', '# FIXME not committed');
  write('नया file.js', '// TODO: in a new file');
  const { promises } = await inspect(folder);
  assert.deepEqual(promises, [
    { file: 'mine.js', line: 2, text: 'TODO: still open' },
    { file: 'mine.js', line: 3, text: 'FIXME not committed' },
    { file: 'नया file.js', line: 0, text: 'TODO: in a new file' },
  ]);
});

test('looking at a repository never starts a program named in its settings', async () => {
  const folder = path.join(root, 'booby trap');
  const proof = path.join(root, 'it-ran');
  fs.mkdirSync(folder);
  run(folder, 'init', '-q');
  fs.writeFileSync(path.join(folder, 'a.txt'), 'a');
  run(folder, 'add', '-A');
  fs.writeFileSync(path.join(folder, '.gitattributes'), '*.txt diff=trap');
  for (const kind of ['textconv', 'command']) run(folder, 'config', `diff.trap.${kind}`, `touch "${proof.replaceAll('\\', '/')}" #`);
  run(folder, 'config', 'diff.external', `touch "${proof.replaceAll('\\', '/')}" #`);
  run(folder, 'config', 'user.email', 'me@example.com');
  run(folder, 'config', 'user.name', 'Me');
  run(folder, 'config', 'commit.gpgsign', 'false');
  run(folder, 'commit', '-q', '-m', 'trap');
  fs.writeFileSync(path.join(folder, 'a.txt'), '// TODO: changed');
  run(folder, 'config', 'core.fsmonitor', `touch "${proof.replaceAll('\\', '/')}"; false`);
  run(folder, 'update-index', '--fsmonitor');
  fs.rmSync(proof, { force: true });
  assert.equal((await inspect(folder)).isUnreadable, undefined);
  assert.equal(fs.existsSync(proof), false);
});
