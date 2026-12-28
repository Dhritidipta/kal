const crypto = require('node:crypto');
const vscode = require('vscode');
const { buildBriefing, standupText } = require('./briefing');
const { describeDay } = require('./days');
const { findRepositories, inspect } = require('./git');
const { Journal } = require('./journal');
const { renderPage } = require('./page');

const PLACE_DELAY_MS = 2000;

let panel = null;

const settings = () => vscode.workspace.getConfiguration('kal');
const dayStartsAt = () => settings().get('dayStartsAt');

function foldersToSearch() {
  const open = (vscode.workspace.workspaceFolders ?? []).filter(({ uri }) => uri.scheme === 'file').map(({ uri }) => uri.fsPath);
  return [...open, ...settings().get('folders')];
}

async function gather(now) {
  const folders = await findRepositories(foldersToSearch());
  const inspected = await Promise.all(folders.map(inspect));
  const repositories = inspected.filter(({ isUnreadable }) => !isUnreadable);
  const unreadable = inspected.filter(({ isUnreadable }) => isUnreadable).map(({ name }) => name);
  return { repositories, unreadable, briefing: buildBriefing(repositories, now, dayStartsAt()) };
}

/** Notes older than today are what you told yourself; one written today is still being written. */
function noteAge(journal, now) {
  const [year, month, day] = journal.noteDay.split('-').map(Number);
  return describeDay(new Date(year, month - 1, day, 12), now, dayStartsAt());
}

async function refresh(context, journal) {
  const now = new Date();
  const { repositories, unreadable, briefing } = await gather(now);
  if (!panel) return;
  const saved = journal.read();
  const asset = (name) => panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name));
  panel.webview.html = renderPage({
    briefing,
    journal: saved,
    noteAge: saved.note ? noteAge(saved, now) : '',
    place: saved.place,
    now,
    nonce: crypto.randomBytes(16).toString('hex'),
    hasRepositories: repositories.length > 0,
    unreadable,
    script: asset('page.js'),
    style: asset('page.css'),
    cspSource: panel.webview.cspSource,
  });
}

async function openPage(context, journal) {
  if (panel) {
    panel.reveal();
    await refresh(context, journal);
    return;
  }
  panel = vscode.window.createWebviewPanel('kal', 'Kal', vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
  });
  panel.onDidDispose(() => { panel = null; });
  panel.webview.onDidReceiveMessage((message) => receive(message, context, journal));
  await refresh(context, journal);
}

async function receive({ type, value }, context, journal) {
  if (type === 'note') {
    const note = String(value).trim();
    if (note === journal.read().note) return;
    await journal.writeNote(note, new Date(), dayStartsAt());
    panel?.webview.postMessage({ type: 'saved', text: note ? 'Saved. You will see it next time.' : '' });
  } else if (type === 'done') {
    // A new note may have just replaced the one that was shown, and that one must stay.
    const now = new Date();
    if (noteAge(journal.read(), now) !== 'today') await journal.writeNote('', now, dayStartsAt());
    await refresh(context, journal);
  } else if (type === 'place') {
    await returnToPlace(journal);
  } else if (type === 'copy') {
    await copyStandup(journal);
  } else if (type === 'folders') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'kal.folders');
  } else if (type === 'open') {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(value), { forceNewWindow: true });
  }
}

async function returnToPlace(journal) {
  const { place } = journal.read();
  if (!place) return;
  try {
    const position = new vscode.Position(place.line, 0);
    await vscode.window.showTextDocument(vscode.Uri.parse(place.uri), { selection: new vscode.Range(position, position) });
  } catch {
    vscode.window.showWarningMessage(`Kal could not open ${place.label}. It may have been moved or deleted.`);
  }
}

async function copyStandup(journal) {
  const { briefing } = await gather(new Date());
  await vscode.env.clipboard.writeText(standupText(briefing, journal.read().note));
  vscode.window.showInformationMessage('Standup copied. Paste it anywhere.');
}

async function askForNote(journal) {
  const note = await vscode.window.showInputBox({
    title: 'For tomorrow',
    prompt: 'What should you pick up first?',
    value: journal.read().note,
  });
  if (note === undefined) return;
  await journal.writeNote(note.trim(), new Date(), dayStartsAt());
  if (note.trim()) vscode.window.showInformationMessage('Noted. You will see it tomorrow.');
}

/** Remembers the last line you were on, once the cursor has rested there a moment. */
function followCursor(context, journal) {
  let timer;
  const remember = (editor) => {
    clearTimeout(timer);
    if (editor?.document.uri.scheme !== 'file') return;
    // Commit messages are written in files too, but nobody wants to go back to one.
    if (/[\\/]\.git[\\/]/.test(editor.document.uri.fsPath)) return;
    timer = setTimeout(() => {
      if (editor.document.isClosed) return;
      const { line } = editor.selection.active;
      journal.update({
        place: {
          uri: editor.document.uri.toString(),
          label: vscode.workspace.asRelativePath(editor.document.uri, true),
          line,
          text: line < editor.document.lineCount ? editor.document.lineAt(line).text.trim().slice(0, 200) : '',
        },
      });
    }, PLACE_DELAY_MS);
  };
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => remember(textEditor)),
    { dispose: () => clearTimeout(timer) },
  );
}

async function activate(context) {
  const journal = new Journal(context.globalState);
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100);
  button.text = '$(coffee) Kal';
  button.tooltip = 'Yesterday, and what is left open';
  button.command = 'kal.open';
  button.show();
  context.subscriptions.push(
    button,
    vscode.commands.registerCommand('kal.open', () => openPage(context, journal)),
    vscode.commands.registerCommand('kal.note', () => askForNote(journal)),
    vscode.commands.registerCommand('kal.standup', () => copyStandup(journal)),
  );
  followCursor(context, journal);
  const openIfMorning = async () => {
    if (settings().get('openEachMorning') && await journal.isFirstOpening(new Date(), dayStartsAt())) {
      await openPage(context, journal);
    }
  };
  // Many people never close VS Code, so a new day can also begin by coming back to it.
  context.subscriptions.push(vscode.window.onDidChangeWindowState(({ focused }) => { if (focused) openIfMorning(); }));
  await openIfMorning();
}

module.exports = { activate };
