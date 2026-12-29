/* global acquireVsCodeApi, document */
// Runs inside the morning page. It only passes clicks and typing to the extension.
const vscode = acquireVsCodeApi();
const send = (type, value) => vscode.postMessage({ type, value });

const box = document.getElementById('note');
const saved = document.getElementById('saved');
const SAVE_DELAY_MS = 400;

let saving;
let lastSent = box.value;

function saveNotes() {
  clearTimeout(saving);
  if (box.value === lastSent) return;
  lastSent = box.value;
  send('notes', box.value);
}

box.addEventListener('input', () => {
  clearTimeout(saving);
  saved.textContent = '';
  saving = setTimeout(saveNotes, SAVE_DELAY_MS);
});
// Closing the page must not lose the last words.
box.addEventListener('blur', saveNotes);

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => send(button.dataset.action, JSON.parse(button.dataset.value ?? 'null')));
}

window.addEventListener('message', ({ data }) => {
  if (data.type === 'saved') saved.textContent = data.text;
});
