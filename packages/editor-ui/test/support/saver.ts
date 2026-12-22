import type { MapSaver, SaveOutcome } from '../../src/save/saver.js';

export const MAP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

type SaverState = Pick<
  MapSaver,
  'status' | 'stored' | 'unsaved' | 'typing' | 'failure' | 'savedAt' | 'unsavedSteps'
>;

/** A saver of map `MAP_ID` in a state the test sets, whose saves answer as the test says. */
export function saverIn(state: Partial<SaverState>) {
  const listeners = new Set<() => void>();
  const shown: { -readonly [Key in keyof SaverState]: SaverState[Key] } = {
    status: 'saved',
    stored: true,
    unsaved: false,
    failure: null,
    savedAt: '2026-11-25T14:32:00Z',
    unsavedSteps: null,
    typing: false,
    ...state,
  };
  const calls = {
    saves: 0,
    copies: 0,
    restores: 0,
    next: { saved: true, mapId: MAP_ID, title: { pol: 'Dolina (kopia)' } } as SaveOutcome,
    /** Whether changes are left unsaved after a save that stored the map. */
    unsavedAfter: false,
    /** What a wait for the writes asked for so far ends with. */
    settled: Promise.resolve(),
  };
  const saver: MapSaver = {
    mapId: MAP_ID,
    get status() {
      return shown.status;
    },
    get stored() {
      return shown.stored;
    },
    get unsaved() {
      return shown.unsaved;
    },
    get failure() {
      return shown.failure;
    },
    get savedAt() {
      return shown.savedAt;
    },
    get unsavedSteps() {
      return shown.unsavedSteps;
    },
    get typing() {
      return shown.typing;
    },
    exportZip: async () => ({ kind: 'failed' }),
    async save() {
      calls.saves++;
      // A save that goes through forgets the cause of the one before, as the saver does.
      if (calls.next.saved) Object.assign(shown, { unsaved: calls.unsavedAfter, failure: null });
      else Object.assign(shown, { status: 'failed', failure: calls.next.failure });
      return calls.next;
    },
    async saveCopy() {
      calls.copies++;
      return calls.next;
    },
    async restoreAndSave() {
      calls.restores++;
      if (calls.next.saved)
        Object.assign(shown, { unsaved: calls.unsavedAfter, status: 'saved', failure: null });
      return calls.next;
    },
    nameVersion: async () => calls.next,
    storePreview: async () => undefined,
    settled: () => calls.settled,
    storedIdentity: null,
    setTyping: () => undefined,
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: () => undefined,
  };
  return {
    saver,
    calls,
    /** Puts the saver in another state and tells its listeners. */
    turn(next: Partial<SaverState>) {
      Object.assign(shown, next);
      for (const listener of listeners) listener();
    },
  };
}
