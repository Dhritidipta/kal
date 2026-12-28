/* global acquireVsCodeApi, document */
// Runs inside the morning page. It only passes clicks and typing to the extension.
const vscode = acquireVsCodeApi();
const send = (type, value) => vscode.postMessage({ type, value });
const on = (id, event, handler) => document.getElementById(id)?.addEventListener(event, handler);

let saving;
let lastSent = document.getElementById('note').value;

function saveNote(value) {
  clearTimeout(saving);
  // An untouched box must not wipe a note that is shown further up.
  if (value === lastSent) return;
  lastSent = value;
  send('note', value);
}

on('note', 'input', (event) => {
  clearTimeout(saving);
  const { value } = event.target;
  document.getElementById('saved').textContent = '';
  saving = setTimeout(() => saveNote(value), 400);
});
// Closing the page must not lose the last words.
on('note', 'blur', (event) => saveNote(event.target.value));
on('done', 'click', () => send('done'));
on('place', 'click', () => send('place'));
on('copy', 'click', () => send('copy'));
on('folders', 'click', () => send('folders'));
for (const button of document.querySelectorAll('[data-open]')) {
  button.addEventListener('click', () => send('open', button.dataset.open));
}

window.addEventListener('message', ({ data }) => {
  if (data.type === 'saved') document.getElementById('saved').textContent = data.text;
});
