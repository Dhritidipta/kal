const crypto = require('node:crypto');
const path = require('node:path');
const vscode = require('vscode');
const { buildBriefing, standupText } = require('./briefing');
const { followCursor, openAt } = require('./cursor');
const { isPastHour } = require('./days');
const { findRepositories, inspect, readHistory } = require('./git');
const { HISTORY_DAYS, buildDays, buildWeek, periodsOf, reportText, weekText } = require('./history');
const { Journal } = require('./journal');
const { renderPage } = require('./page');

const CLOCK_MS = 5 * 60 * 1000;

const settings = () => vscode.workspace.getConfiguration('kal');
const dayStartsAt = () => settings().get('dayStartsAt');

function foldersToSearch() {
  const open = (vscode.workspace.workspaceFolders ?? []).filter(({ uri }) => uri.scheme === 'file').map(({ uri }) => uri.fsPath);
  return [...open, ...settings().get('folders')];
}

/** Every repository Kal can find, apart from the names of those git refused to read. */
async function lookAtRepositories() {
  const folders = await findRepositories(foldersToSearch());
  const inspected = await Promise.all(folders.map(inspect));
  return {
    repositories: inspected.filter(({ isUnreadable }) => !isUnreadable),
    unreadable: inspected.filter(({ isUnreadable }) => isUnreadable).map(({ name }) => name),
  };
}

async function copyStandup(journal) {
  const now = new Date();
  const { repositories } = await lookAtRepositories();
  const { arrived, forTomorrow } = journal.notes(now, dayStartsAt());
  const briefing = buildBriefing(repositories, journal.read().done, now, dayStartsAt());
  // In the morning the notes that arrived are today's plan. When they are all done, what comes next is.
  const plan = arrived.length ? arrived.map(({ text }) => text) : forTomorrow;
  await vscode.env.clipboard.writeText(standupText(briefing, plan));
  vscode.window.showInformationMessage('Standup copied. Paste it anywhere.');
}

async function copyWeek(journal) {
  const { repositories } = await lookAtRepositories();
  const week = buildWeek(repositories, journal.read().done, new Date(), dayStartsAt());
  if (!week.length) {
    vscode.window.showInformationMessage('Kal found no work of yours in the last seven days.');
    return;
  }
  await vscode.env.clipboard.writeText(weekText(week));
  vscode.window.showInformationMessage('The last seven days are copied. Paste them anywhere.');
}

/** Lets you choose a day, or a longer stretch, and opens what you did then as a text of its own. */
async function lookBack(journal) {
  const choices = (async () => {
    const now = new Date();
    const folders = await findRepositories(foldersToSearch());
    const repositories = await Promise.all(folders.map((folder) => readHistory(folder, HISTORY_DAYS)));
    const days = buildDays(repositories, journal.read().done, now, dayStartsAt(), HISTORY_DAYS);
    return periodsOf(days, now, dayStartsAt()).map((period) => ({ label: period.title, description: period.detail, period }));
  })();
  const chosen = await vscode.window.showQuickPick(choices, {
    title: 'Look Back', placeHolder: 'Choose a day, or type a date, a project or a month', matchOnDescription: true,
  });
  if (!chosen) return;
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: reportText(chosen.period) });
  await vscode.window.showTextDocument(document);
}

async function askForNote(journal) {
  const note = await vscode.window.showInputBox({ title: 'For tomorrow', prompt: 'What should you pick up first?' });
  if (!note?.trim()) return;
  await journal.addForTomorrow(note, new Date(), dayStartsAt());
  vscode.window.showInformationMessage('Noted. You will see it tomorrow.');
}

/** The morning page. There is at most one, and it lives until it is closed. */
class MorningPage {
  constructor(context, journal) {
    this.context = context;
    this.journal = journal;
    this.panel = null;
  }

  async open() {
    if (this.panel) this.panel.reveal();
    else this.createPanel();
    await this.refresh();
  }

  createPanel() {
    this.panel = vscode.window.createWebviewPanel('kal', 'Kal', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    });
    this.panel.onDidDispose(() => { this.panel = null; });
    this.panel.webview.onDidReceiveMessage((message) => this.receive(message));
  }

  async refresh() {
    const { repositories, unreadable } = await lookAtRepositories();
    if (!this.panel) return;
    const now = new Date();
    const { webview } = this.panel;
    const asset = (name) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', name));
    const { done, place } = this.journal.read();
    webview.html = renderPage({
      briefing: buildBriefing(repositories, done, now, dayStartsAt()),
      notes: this.journal.notes(now, dayStartsAt()),
      place,
      now,
      dayStartsAt: dayStartsAt(),
      nonce: crypto.randomBytes(16).toString('hex'),
      hasRepositories: repositories.length > 0,
      unreadable,
      script: asset('page.js'),
      style: asset('page.css'),
      cspSource: webview.cspSource,
    });
  }

  /** Answers a click or typing on the page. Each `type` is a `data-action` in page.js. */
  async receive({ type, value }) {
    const { journal } = this;
    if (type === 'notes') {
      await journal.writeForTomorrow(value, new Date(), dayStartsAt());
      this.panel?.webview.postMessage({ type: 'saved', text: value.trim() ? 'Saved. You will see it next time.' : '' });
    } else if (type === 'done') {
      await journal.finish(value, new Date());
      await this.refresh();
    } else if (type === 'place') {
      const { place } = journal.read();
      if (place) await openAt(vscode.Uri.parse(place.uri), place.line, place.label);
    } else if (type === 'promise') {
      await openAt(vscode.Uri.file(path.join(value.folder, value.file)), value.line, value.file);
    } else if (type === 'copy') {
      await copyStandup(journal);
    } else if (type === 'week') {
      await copyWeek(journal);
    } else if (type === 'lookBack') {
      await lookBack(journal);
    } else if (type === 'folders') {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'kal.folders');
    } else if (type === 'open') {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(value), { forceNewWindow: true });
    }
  }
}

/** In the evening, asks once for a note if there is none yet. Off until an hour is set. */
async function remindInEvening(journal) {
  const hour = settings().get('remindAt');
  const now = new Date();
  if (typeof hour !== 'number' || !isPastHour(hour, now, dayStartsAt())) return;
  if (journal.notes(now, dayStartsAt()).forTomorrow.length) return;
  if (!await journal.isFirstToday('remindedOn', now, dayStartsAt())) return;
  const answer = await vscode.window.showInformationMessage('Before you stop: what should you pick up first tomorrow?', 'Write a Note', 'Not Today');
  if (answer === 'Write a Note') await askForNote(journal);
}

function createButton() {
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100);
  button.text = '$(coffee) Kal';
  button.tooltip = 'Yesterday, and what is left open';
  button.command = 'kal.open';
  button.show();
  return button;
}

async function activate(context) {
  const journal = new Journal(context.globalState);
  const page = new MorningPage(context, journal);

  const openIfMorning = async () => {
    if (settings().get('openEachMorning') && await journal.isFirstToday('openedOn', new Date(), dayStartsAt())) await page.open();
  };
  const remindIfEvening = () => {
    if (vscode.window.state.focused) return remindInEvening(journal);
    return undefined;
  };
  // Many people never close VS Code, so a day can also begin by coming back to it.
  const greetOnReturn = async ({ focused }) => {
    if (!focused) return;
    await openIfMorning();
    await remindInEvening(journal);
  };
  // The page never opens by the clock, because that would interrupt whoever works past the end of a day.
  const clock = setInterval(remindIfEvening, CLOCK_MS);

  context.subscriptions.push(
    createButton(),
    vscode.commands.registerCommand('kal.open', () => page.open()),
    vscode.commands.registerCommand('kal.note', () => askForNote(journal)),
    vscode.commands.registerCommand('kal.standup', () => copyStandup(journal)),
    vscode.commands.registerCommand('kal.week', () => copyWeek(journal)),
    vscode.commands.registerCommand('kal.lookBack', () => lookBack(journal)),
    vscode.window.onDidChangeWindowState(greetOnReturn),
    followCursor(journal),
    { dispose: () => clearInterval(clock) },
  );
  await openIfMorning();
}

module.exports = { activate };
