const { describeOpen } = require('./briefing');

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text) => String(text).replace(/[&<>"']/g, (character) => ESCAPES[character]);

const MAX_FILES = 6;

function commitList(repositories) {
  return repositories.map(({ name, folder, commits }) => `
    <h3><button class="link" data-open="${escape(folder)}">${escape(name)}</button></h3>
    <ul>${commits.map(({ time, subject }) => `<li><time>${time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time> ${escape(subject)}</li>`).join('')}</ul>`).join('');
}

function openList(repositories) {
  return repositories.map((repository) => {
    const { name, folder, branch, files } = repository;
    const hidden = files.length - MAX_FILES;
    return `
    <h3><button class="link" data-open="${escape(folder)}">${escape(name)}</button> <span class="branch">${escape(branch)}</span></h3>
    <p>${describeOpen(repository)}</p>
    ${files.length ? `<ul class="files">${files.slice(0, MAX_FILES).map((file) => `<li>${escape(file)}</li>`).join('')}${hidden > 0 ? `<li>and ${hidden} more</li>` : ''}</ul>` : ''}`;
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
function renderPage({ briefing, journal, noteAge, place, now, nonce, hasRepositories, unreadable, script, style, cspSource }) {
  const last = briefing.last;
  // A note from today is still being written. An older one has arrived.
  const hasArrived = journal.note && noteAge !== 'today';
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
  <button id="copy">Copy standup</button>
</header>
${hasArrived ? `<section class="note"><h2>You left yourself a note ${escape(noteAge)}</h2><p>${escape(journal.note)}</p><button class="link" id="done">Done with it</button></section>` : ''}
${place ? `<section><h2>Your cursor was last here</h2><p><button class="link" id="place">${escape(place.label)}, line ${place.line + 1}</button></p>${place.text ? `<pre>${escape(place.text)}</pre>` : ''}</section>` : ''}
<div class="columns">
  <section>
    <h2>${last ? `What you did ${escape(last.when)}` : 'What you did'}</h2>
    ${last ? commitList(last.repositories) : `<p>${hasRepositories
    ? 'No commits of yours in the last two weeks.'
    : 'No repositories yet. Open one, or tell Kal where you keep them.'}</p>`}
    ${briefing.today.length ? `<h2>Today so far</h2>${commitList(briefing.today)}` : ''}
  </section>
  <section>
    <h2>Left open</h2>
    ${briefing.open.length ? openList(briefing.open) : '<p>Nothing. No changes, stashes or commits are waiting.</p>'}
    ${unreadable.length ? `<p>Git could not read ${escape(unreadable.join(', '))}. Run "git status" there to see why.</p>` : ''}
  </section>
</div>
<section>
  <h2><label for="note">For tomorrow</label></h2>
  <textarea id="note" rows="3" placeholder="What should you pick up first?">${hasArrived ? '' : escape(journal.note)}</textarea>
  <p class="saved" id="saved" role="status"></p>
</section>
<footer><button class="link" id="folders">Choose which folders Kal looks in</button></footer>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

module.exports = { renderPage };
