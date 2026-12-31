const { describeDay } = require('./days');
const { describeOpen } = require('./briefing');
const { isEmpty, plural } = require('./work');

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text) => String(text).replace(/[&<>"']/g, (character) => ESCAPES[character]);

const MAX_FILES = 6;
const MAX_PROMISES = 8;

const button = (action, value, label) => (
  `<button class="link" data-action="${action}" data-value="${escape(JSON.stringify(value))}">${escape(label)}</button>`
);
const repositoryLink = ({ name, folder }) => button('open', folder, name);

/** List items, with the ones past `max` only counted. */
function shortList(items, max, render) {
  const hidden = items.length - max;
  return `${items.slice(0, max).map((item) => `<li>${render(item)}</li>`).join('')}${hidden > 0 ? `<li>and ${hidden} more</li>` : ''}`;
}

function workList({ repositories, done }) {
  const timed = (time, text) => (
    `<li><time>${new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time> ${escape(text)}</li>`
  );
  const commits = repositories.map((repository) => `
    <h3>${repositoryLink(repository)}</h3>
    <ul>${repository.commits.map(({ time, subject }) => timed(time, subject)).join('')}</ul>`).join('');
  return `${commits}${done.length ? `
    <h3>From your notes</h3>
    <ul>${done.map(({ time, text }) => timed(time, text)).join('')}</ul>` : ''}`;
}

function openList(repositories) {
  return repositories.map((repository) => {
    const { branch, files, branches } = repository;
    return `
    <h3>${repositoryLink(repository)} <span class="branch">${escape(branch)}</span></h3>
    <p>${describeOpen(repository)}</p>
    ${files.length ? `<ul class="files">${shortList(files, MAX_FILES, escape)}</ul>` : ''}
    ${branches.length ? `<ul class="files">${shortList(branches, MAX_FILES, ({ name, ahead }) => (
    `${escape(name)}: ${plural(ahead, 'commit')}`))}</ul>` : ''}`;
  }).join('');
}

function promiseList(promises) {
  return `<ul class="promises">${shortList(promises, MAX_PROMISES, ({ name, folder, file, line, text }) => (
    `${button('promise', { folder, file, line }, text)}<br><span class="branch">${escape(name)}/${escape(file)}, line ${line + 1}</span>`
  ))}</ul>`;
}

/** The notes that have arrived, one block for each day they were written on. */
function noteBlocks(notes, now, dayStartsAt) {
  const days = [...new Set(notes.map(({ day }) => day))].sort();
  return days.map((day) => {
    const [year, month, date] = day.split('-').map(Number);
    const written = describeDay(new Date(year, month - 1, date, 12), now, dayStartsAt);
    const ofDay = notes.filter((note) => note.day === day);
    return `<section class="note"><h2>You left yourself ${ofDay.length === 1 ? 'a note' : `${ofDay.length} notes`} ${escape(written)}</h2>
    ${ofDay.map((note) => `<p>${escape(note.text)}</p>${button('done', note, 'Done with it')}`).join('')}</section>`;
  }).join('');
}

function greeting(hour) {
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The morning page. `nonce` lets only our own script and style run, and every
 * word that comes from a repository or a note is escaped.
 */
function renderPage({ briefing, notes, place, now, dayStartsAt, nonce, hasRepositories, unreadable, script, style, cspSource }) {
  const { last, today, open, promises } = briefing;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${style}">
<title>Kal</title>
</head>
<body>
<header>
  <h1>${greeting(now.getHours())}</h1>
  <p>${escape(now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
  <button data-action="copy">Copy standup</button>
</header>
${noteBlocks(notes.arrived, now, dayStartsAt)}
${place ? `<section><h2>Your cursor was last here</h2><p>${button('place', null, `${place.label}, line ${place.line + 1}`)}</p>${place.text ? `<pre>${escape(place.text)}</pre>` : ''}</section>` : ''}
<div class="columns">
  <section>
    <h2>${last ? `What you did ${escape(last.when)}` : 'What you did'}</h2>
    ${last ? workList(last) : `<p>${hasRepositories
    ? 'No commits of yours in the last two weeks.'
    : 'No repositories yet. Open one, or tell Kal where you keep them.'}</p>`}
    ${isEmpty(today) ? '' : `<h2>Today so far</h2>${workList(today)}`}
  </section>
  <section>
    <h2>Left open</h2>
    ${open.length ? openList(open) : '<p>Nothing. No changes, stashes or commits are waiting.</p>'}
    ${unreadable.length ? `<p>Git could not read ${escape(unreadable.join(', '))}. Run "git status" there to see why.</p>` : ''}
    ${promises.length ? `<h2>Promised in your code</h2>${promiseList(promises)}` : ''}
  </section>
</div>
<section>
  <h2><label for="note">For tomorrow</label></h2>
  <textarea id="note" rows="3" placeholder="What should you pick up first? One thing per line.">${escape(notes.forTomorrow.join('\n'))}</textarea>
  <p class="saved" id="saved" role="status"></p>
</section>
<footer>${button('lookBack', null, 'Look back at an earlier day')} ${button('week', null, 'Copy the last seven days')} ${button('folders', null, 'Choose which folders Kal looks in')}</footer>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

module.exports = { renderPage };
