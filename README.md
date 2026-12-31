# Kal

*Kal* is Hindi for both yesterday and tomorrow. This VS Code extension connects
the two: it opens your day where you left it, and passes notes to the next one.

![The morning page, with a note, yesterday's commits and unfinished work](docs/morning.jpg)

## What it is for

The first ten minutes of a working day go on remembering the last one. Kal collects
that for you from Git, and gives you something to say in the standup.

## What you get

The first time you start or return to VS Code each day, a page shows:

- **The notes you left yourself** for today. Each line is a note of its own that you
  tick off, and stays until you do.
- **Where your cursor was**, one click away
- **What you did** on your last working day, from the commits you made in all
  your repositories and the notes you finished. On a Monday that means Friday.
- **What is left open**: changed files, commits not pushed, forgotten branches and stashes
- **What you promised in your code**: every `TODO` and `FIXME` you added in the last two
  weeks that is still there

**Copy standup** turns it into text you can paste into a chat. **Copy the last seven
days** does the same for a weekly report.

**Look back at an earlier day** is for timesheets, and for "when did we change that?".
Choose any day of the last three months, the last seven days, or a whole month. Type to
search by date or project. What you did opens as Markdown, with the time of the first and
last thing you finished each day.

| Command | Does |
|---|---|
| Kal: Open the Morning Page | Shows the page at any time. The coffee cup in the status bar does the same. |
| Kal: Leave a Note for Tomorrow | Adds a note without opening the page |
| Kal: Copy Standup | Copies the standup text |
| Kal: Copy the Last Seven Days | Copies what you did, day by day |
| Kal: Look Back at an Earlier Day | Opens what you did on a day, in a week or in a month |

## Install

Download `kal.vsix` from the [latest release](https://github.com/Dhritidipta/kal/releases/latest). In VS Code,
open the Extensions view, choose **Install from VSIX…** in its `…` menu, and pick the
file. Or run:

```
code --install-extension kal.vsix
```

Then add the folder where you keep your projects to the setting **Kal: Folders**.

| Setting | Default | |
|---|---|---|
| `kal.folders` | none | Repositories, or folders that hold several, such as `C:\\dev` |
| `kal.openEachMorning` | on | Open the page by itself once a day |
| `kal.dayStartsAt` | 4 | A commit at 1 am still counts for the day before |
| `kal.remindAt` | never | The hour after which Kal asks once for a note for tomorrow, such as 18 |

## Privacy

Everything stays on your computer. Kal runs `git` to read your repositories,
never changes them, and makes no network requests. Notes are kept in VS Code's
own storage. It does not run in folders you have marked as untrusted.

## How it works

| Part | Does |
|---|---|
| `src/git.js` | Finds repositories and asks `git` about each: your commits, changed files, branches, stashes |
| `src/promises.js` | Finds the `TODO`s you added lately, and where they are now |
| `src/work.js` | What counts as work, and how a list of it is written |
| `src/briefing.js` | Sorts it into the last working day, today, and what is open, and writes the standup |
| `src/history.js` | Sorts it into earlier days, weeks and months, and writes the reports |
| `src/days.js` | Decides which day a moment belongs to |
| `src/journal.js` | Remembers your notes, the cursor and the last morning it opened |
| `src/page.js`, `media/` | The morning page. Text from repositories is escaped, and only Kal's own script may run |
| `src/cursor.js` | Follows your cursor, and takes you back to a line |
| `src/extension.js` | Connects all of this to VS Code |

## Limits

- It shows commits whose author is the `user.email` set for each repository.
- The morning page looks back two weeks, at local branches only.
- A branch counts as forgotten when it has commits that are on no remote branch. If its
  own remote branch was deleted, Kal takes it as merged.
- When you give it a folder of projects, it looks one level down.

## Develop

Needs Node 22 or later and Git. The extension is plain JavaScript with no
runtime dependencies and no build step.

```
npm test
npm run package    # makes kal-<version>.vsix
```

Press F5 in VS Code to try a change in a second window.

## Releases

Every push to `main` runs the tests. To release, raise the version in
`package.json` in your change. When that reaches `main`, GitHub makes the release with
its notes and download. A version that is already out is never replaced.

## Licence

MIT
