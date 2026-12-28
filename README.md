# Kal

*Kal* is Hindi for both yesterday and tomorrow. This VS Code extension connects
the two: it opens your day where you left it, and passes notes to the next one.

![The morning page, with a note, yesterday's commits and unfinished work](docs/morning.jpg)

## What you get

The first time you start or return to VS Code each day, a page shows:

- **The note you left yourself** for today
- **Where your cursor was**, one click away
- **What you did** on your last working day, from the commits you made in all
  your repositories. On a Monday that means Friday.
- **What is left open**: changed files, commits not pushed, forgotten stashes

**Copy standup** turns it into text you can paste into a chat.

| Command | Does |
|---|---|
| Kal: Open the Morning Page | Shows the page at any time. The coffee cup in the status bar does the same. |
| Kal: Leave a Note for Tomorrow | Writes the note without opening the page |
| Kal: Copy Standup | Copies the standup text |

## Install

In VS Code, open the Extensions view, choose **Install from VSIX…** in its `…`
menu, and pick `kal-1.1.0.vsix`. Or run:

```
code --install-extension kal-1.1.0.vsix
```

Then add the folder where you keep your projects to the setting **Kal: Folders**.

| Setting | Default | |
|---|---|---|
| `kal.folders` | none | Repositories, or folders that hold several, such as `C:\\dev` |
| `kal.openEachMorning` | on | Open the page by itself once a day |
| `kal.dayStartsAt` | 4 | A commit at 1 am still counts for the day before |

## Privacy

Everything stays on your computer. Kal runs `git` to read your repositories,
never changes them, and makes no network requests. Notes are kept in VS Code's
own storage. It does not run in folders you have marked as untrusted.

## Limits

- It shows commits whose author is the `user.email` set for each repository.
- It looks back two weeks, at local branches only.
- When you give it a folder of projects, it looks one level down.

## Develop

Needs Node 22 or later and Git. The extension is plain JavaScript with no
runtime dependencies and no build step.

```
npm install
npm test
npm run package    # makes kal-1.1.0.vsix
```

Press F5 in VS Code to try a change in a second window.

## Licence

MIT
