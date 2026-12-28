const { dayKey } = require('./days');

const KEY = 'kal.journal';

/**
 * What Kal remembers between days, in VS Code's own storage:
 * the note you left, where your cursor was, and the last morning it opened.
 */
class Journal {
  constructor(storage) {
    this.storage = storage;
  }

  read() {
    return { note: '', noteDay: '', place: null, openedOn: '', ...this.storage.get(KEY) };
  }

  update(changes) {
    return this.storage.update(KEY, { ...this.read(), ...changes });
  }

  writeNote(note, now, dayStartsAt) {
    return this.update({ note, noteDay: note ? dayKey(now, dayStartsAt) : '' });
  }

  /** True once per day, for the first window that asks. */
  async isFirstOpening(now, dayStartsAt) {
    const today = dayKey(now, dayStartsAt);
    if (this.read().openedOn === today) return false;
    await this.update({ openedOn: today });
    return true;
  }
}

module.exports = { Journal };
