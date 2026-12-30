const { dayKey } = require('./days');
const { HISTORY_DAYS } = require('./history');

const KEY = 'kal.journal';
const KEEP_DONE_MS = HISTORY_DAYS * 24 * 60 * 60 * 1000;
const EMPTY = { notes: [], done: [], place: null, openedOn: '', remindedOn: '' };

const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** Up to version 1.1 there was a single note with a day. Now every line is a note of its own. */
function upgrade({ note, noteDay, ...stored }) {
  return note ? { notes: linesOf(note).map((text) => ({ day: noteDay, text })), ...stored } : stored;
}

/**
 * What Kal remembers between days, in VS Code's own storage:
 * - `notes`: what you want to pick up, each `{ day, text }` with the day you wrote it
 * - `done`: the notes you ticked off lately, each `{ time, text }`
 * - `place`: where your cursor was
 * - `openedOn`, `remindedOn`: the last days the page opened, and the reminder came, by itself
 */
class Journal {
  constructor(storage) {
    this.storage = storage;
  }

  read() {
    return { ...EMPTY, ...upgrade(this.storage.get(KEY) ?? {}) };
  }

  update(changes) {
    return this.storage.update(KEY, { ...this.read(), ...changes });
  }

  /** Notes from earlier days have arrived. Notes from today are for tomorrow, and may still change. */
  notes(now, dayStartsAt) {
    const today = dayKey(now, dayStartsAt);
    const { notes } = this.read();
    return {
      arrived: notes.filter(({ day }) => day !== today),
      forTomorrow: notes.filter(({ day }) => day === today).map(({ text }) => text),
    };
  }

  /** Replaces the notes for tomorrow with the lines of `text`. Those that have arrived stay. */
  writeForTomorrow(text, now, dayStartsAt) {
    const { arrived } = this.notes(now, dayStartsAt);
    const day = dayKey(now, dayStartsAt);
    return this.update({ notes: [...arrived, ...linesOf(text).map((line) => ({ day, text: line }))] });
  }

  addForTomorrow(text, now, dayStartsAt) {
    const { forTomorrow } = this.notes(now, dayStartsAt);
    return this.writeForTomorrow([...forTomorrow, text].join('\n'), now, dayStartsAt);
  }

  /** Ticks off one note, and keeps it for the standup. */
  finish({ day, text }, now) {
    const { notes, done } = this.read();
    const index = notes.findIndex((note) => note.day === day && note.text === text);
    if (index === -1) return undefined;
    return this.update({
      notes: notes.toSpliced(index, 1),
      done: [...done.filter(({ time }) => now - time < KEEP_DONE_MS), { time: now.getTime(), text }],
    });
  }

  /** True once per day for each `what`, for the first window that asks. */
  async isFirstToday(what, now, dayStartsAt) {
    const today = dayKey(now, dayStartsAt);
    if (this.read()[what] === today) return false;
    await this.update({ [what]: today });
    return true;
  }
}

module.exports = { Journal };
