// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SaveFailure } from '../../../../src/entries/editor/save/protocol.js';
import type { MapSaver, SaveOutcome } from '../../../../src/entries/editor/save/saver.js';
import { createSaveState } from '../../../../src/entries/editor/shell/save-state.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const MAP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const COPY = {
  id: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
  made: { release: 'dev', at: '2026-11-25T16:00:00Z' },
  pack: 'ab'.repeat(32),
};

let words: EditorMessages['shell']['save'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).shell.save;
});
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => document.body.replaceChildren());

type SaverState = Pick<MapSaver, 'status' | 'stored' | 'unsaved' | 'failure' | 'savedAt'>;

/** A saver in a state the test sets, whose saves answer as the test says. */
function saverIn(state: Partial<SaverState>) {
  const listeners = new Set<() => void>();
  const shown: { -readonly [Key in keyof SaverState]: SaverState[Key] } = {
    status: 'saved',
    stored: true,
    unsaved: false,
    failure: null,
    savedAt: '2026-11-25T14:32:00Z',
    ...state,
  };
  const calls = {
    saves: 0,
    copies: 0,
    next: { saved: true, mapId: MAP_ID, title: { pol: 'Dolina (kopia)' } } as SaveOutcome,
    /** Whether changes are left unsaved after a save that stored the map. */
    unsavedAfter: false,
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
    async save() {
      calls.saves++;
      if (calls.next.saved) shown.unsaved = calls.unsavedAfter;
      return calls.next;
    },
    async saveCopy() {
      calls.copies++;
      return calls.next;
    },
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

function mounted(saver: MapSaver) {
  const frame = document.body.appendChild(document.createElement('div'));
  const control = frame.appendChild(document.createElement('button'));
  const toasts: string[] = [];
  const opened: string[] = [];
  const holds: boolean[] = [];
  const state = createSaveState({
    words,
    control,
    frame,
    saver,
    copyOf: 'map',
    toast: (text) => toasts.push(text),
    scale: () => 1,
    toggle: (popover) => popover.toggle(),
    copyStamp: () => COPY,
    onOpen: (mapId) => opened.push(mapId),
    hold: (held) => holds.push(held),
  });
  /** Presses the button named `label`, the one inside `within` where the page holds two. */
  const press = (label: string, within = 'body'): void => {
    const found = [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find(
      (node) => node.textContent === label,
    );
    if (found === undefined) throw new Error(`no button „${label}”`);
    found.click();
  };
  const dialogText = (): string => document.querySelector('dialog')?.textContent ?? '';
  return { state, control, toasts, opened, holds, press, dialogText };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the save state of the top bar', () => {
  it('shows the state and follows the saver', () => {
    const { saver, turn } = saverIn({ status: 'unsaved', unsaved: true });
    const { control } = mounted(saver);
    expect([control.dataset.state, control.textContent]).toEqual(['unsaved', 'Niezapisane zmiany']);
    turn({ status: 'saved', unsaved: false });
    expect([control.dataset.state, control.textContent]).toEqual(['saved', 'Zapisano']);
  });

  it('saves a stored map at once with the key, and shows a copy what its first save does before it saves', async () => {
    const stored = saverIn({ status: 'unsaved', unsaved: true });
    const plain = mounted(stored.saver);
    plain.state.shortcut();
    await settled();
    expect([stored.calls.saves, plain.toasts]).toEqual([1, ['Mapa zapisana.']]);

    const copy = saverIn({ stored: false, savedAt: null });
    const first = mounted(copy.saver);
    first.state.shortcut();
    expect([copy.calls.saves, first.state.popover.open]).toEqual([0, true]);
    expect(first.state.popover.body.textContent).toContain('To kopia mapy z gry.');
    first.state.shortcut();
    await settled();
    expect([copy.calls.saves, first.toasts]).toEqual([
      1,
      ['Mapa zapisana w „Moich mapach” jako „Dolina (kopia)”.'],
    ]);
  });

  it('saves with the key while a save runs, and toasts one outcome once', async () => {
    const { saver, calls } = saverIn({ status: 'saving', unsaved: true });
    const { state, toasts } = mounted(saver);
    state.shortcut();
    state.shortcut();
    await settled();
    expect([calls.saves, toasts]).toEqual([2, ['Mapa zapisana.']]);
  });

  it('says a save failed in a toast and keeps the cause under the state', async () => {
    const { saver, calls, turn } = saverIn({ status: 'unsaved', unsaved: true });
    const { state, toasts, control } = mounted(saver);
    const failure: SaveFailure = { kind: 'full', where: 'disk', needs: 26 * 1024 * 1024 };
    calls.next = { saved: false, failure };
    state.shortcut();
    await settled();
    turn({ status: 'failed', failure });
    expect(toasts).toEqual(['Nie udało się zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.']);
    expect(control.dataset.state).toBe('failed');
    expect(state.popover.body.textContent).toContain('Za mało miejsca na dysku na tę mapę (26 MiB).');
    expect(state.popover.body.textContent).toContain('Spróbuj ponownie');
    expect(state.popover.body.querySelector('details')).toBeNull();
  });

  it('keeps the technical text of a failure behind „Szczegóły”', () => {
    const { saver } = saverIn({ status: 'failed', failure: { kind: 'failed', message: 'Disk I/O failed' } });
    const { state } = mounted(saver);
    const [lead, details] = state.popover.body.children;
    expect(lead?.textContent).toBe('Nie udało się zapisać mapy.');
    expect(details?.tagName).toBe('DETAILS');
    expect(details?.querySelector('summary')?.textContent).toBe('Szczegóły');
    expect(details?.textContent).toContain('Disk I/O failed');
    expect(details?.hasAttribute('open')).toBe(false);
  });

  it('leaves at once when nothing is unsaved, and asks first otherwise', async () => {
    const left: string[] = [];
    const clean = mounted(saverIn({}).saver);
    clean.state.leaveAfterAsking(() => left.push('clean'));
    expect([left, document.querySelector('dialog')]).toEqual([['clean'], null]);

    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true });
    const dirty = mounted(saver);
    dirty.state.leaveAfterAsking(() => left.push('dirty'));
    expect(left).toEqual(['clean']);
    expect(dirty.dialogText()).toContain('Mapa nie jest zapisana');
    expect(dirty.dialogText()).toContain('Jeśli wyjdziesz bez zapisu, niezapisane zmiany przepadną.');
    dirty.press('Zostań w edytorze');
    expect([left, calls.saves, document.querySelector('dialog')]).toEqual([['clean'], 0, null]);

    dirty.state.leaveAfterAsking(() => left.push('discarded'));
    dirty.press('Wyjdź bez zapisu');
    expect([left.at(-1), calls.saves]).toEqual(['discarded', 0]);

    dirty.state.leaveAfterAsking(() => left.push('saved'));
    dirty.press('Zapisz i wyjdź');
    await settled();
    expect([left.at(-1), calls.saves]).toEqual(['saved', 1]);
  });

  it('asks again when the save before leaving left changes unsaved', async () => {
    const left: string[] = [];
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true });
    calls.unsavedAfter = true;
    const { state, press, dialogText } = mounted(saver);
    state.leaveAfterAsking(() => left.push('left'));
    press('Zapisz i wyjdź');
    await settled();
    expect([left, calls.saves]).toEqual([[], 1]);
    expect(dialogText()).toContain('Mapa nie jest zapisana');

    calls.unsavedAfter = false;
    press('Zapisz i wyjdź');
    await settled();
    expect([left, calls.saves]).toEqual([['left'], 2]);
  });

  it('leaves a removed map only by a save as a new map', async () => {
    const left: string[] = [];
    const { saver, calls } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'removed' } });
    calls.next = { saved: true, mapId: COPY.id, title: { pol: 'Dolina (kopia)' } };
    const { state, press, dialogText } = mounted(saver);
    state.leaveAfterAsking(() => left.push('left'));
    expect(dialogText()).toContain('Zapisaną mapę usunięto');
    expect(dialogText()).not.toContain('Zapisz i wyjdź');
    press('Zapisz jako nową mapę i wyjdź');
    await settled();
    expect([left, calls.copies, calls.saves]).toEqual([['left'], 1, 0]);
  });

  it('stays in the editor when the save before leaving is refused', async () => {
    const left: string[] = [];
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true, stored: false, savedAt: null });
    calls.next = { saved: false, failure: { kind: 'failed', message: 'x' } };
    const { state, press, toasts, dialogText } = mounted(saver);
    state.leaveAfterAsking(() => left.push('left'));
    expect(dialogText()).toContain('To kopia mapy z gry, której nie ma jeszcze w „Moich mapach”.');
    press('Zapisz i wyjdź');
    await settled();
    expect([left, toasts.length]).toEqual([[], 1]);
  });

  it("holds the editor from a copy's save until it opens the copy, and starts no second copy", async () => {
    const { saver, calls } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'changed' } });
    let store: (outcome: SaveOutcome) => void = () => undefined;
    saver.saveCopy = () => {
      calls.copies++;
      return new Promise((resolve) => {
        store = resolve;
      });
    };
    const { state, press, opened, holds, control } = mounted(saver);
    state.popover.toggle();
    press('Zapisz jako nową mapę');
    expect([holds, control.textContent]).toEqual([[true], 'Zapisuję kopię…']);
    press('Zapisz jako nową mapę');
    expect(calls.copies).toBe(1);
    await settled();
    expect(opened).toEqual([]);
    store({ saved: true, mapId: COPY.id, title: { pol: 'Dolina (kopia)' } });
    await settled();
    expect([opened, holds]).toEqual([[COPY.id], [true]]);
  });

  it('lets go of the editor when the copy is refused, and shows why', async () => {
    const failure = { kind: 'failed', message: 'x' } as const;
    const { saver, calls, turn } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'changed' } });
    calls.next = { saved: false, failure };
    const { state, press, opened, holds, control } = mounted(saver);
    state.leaveAfterAsking(() => opened.push('left'));
    press('Zapisz jako nową mapę i wyjdź');
    await settled();
    turn({ failure });
    expect([opened, holds, state.popover.open]).toEqual([[], [true, false], true]);
    expect(control.textContent).toBe('Nie zapisano');
  });

  it('opens the new map after a map saved elsewhere was saved as one, and the stored one only after asking', async () => {
    const { saver, calls } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'changed' } });
    calls.next = { saved: true, mapId: COPY.id, title: { pol: 'Dolina (kopia)' } };
    const { state, press, opened, dialogText } = mounted(saver);
    state.popover.toggle();
    press('Wczytaj zapisaną wersję');
    expect(opened).toEqual([]);
    expect(dialogText()).toContain('Zmiany z tego okna przepadną.');
    press('Anuluj');
    expect(opened).toEqual([]);
    press('Wczytaj zapisaną wersję');
    press('Wczytaj zapisaną wersję', 'dialog');
    expect(opened).toEqual([MAP_ID]);

    press('Zapisz jako nową mapę');
    await settled();
    expect([calls.copies, calls.saves, opened.at(-1)]).toEqual([1, 0, COPY.id]);
  });
});
