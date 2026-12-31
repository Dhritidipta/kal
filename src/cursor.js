const vscode = require('vscode');

const REST_MS = 2000;
const MAX_TEXT = 200;

/** Remembers the last line you were on, once the cursor has rested there a moment. */
function followCursor(journal) {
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
          text: line < editor.document.lineCount ? editor.document.lineAt(line).text.trim().slice(0, MAX_TEXT) : '',
        },
      });
    }, REST_MS);
  };
  return vscode.Disposable.from(
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => remember(textEditor)),
    { dispose: () => clearTimeout(timer) },
  );
}

/** Opens a file at a line, or says that it is gone. */
async function openAt(uri, line, label) {
  try {
    const position = new vscode.Position(line, 0);
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(position, position) });
  } catch {
    vscode.window.showWarningMessage(`Kal could not open ${label}. It may have been moved or deleted.`);
  }
}

module.exports = { followCursor, openAt };
