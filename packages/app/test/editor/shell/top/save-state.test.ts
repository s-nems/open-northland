// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTOSAVE_QUIET_MS, type AutosaveClock } from '../../../../src/editor/save/autosave.js';
import type { SaveFailure } from '../../../../src/editor/save/protocol.js';
import type { MapSaver, SaveOutcome } from '../../../../src/editor/save/saver.js';
import { createSaveState } from '../../../../src/editor/shell/top/save-state.js';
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

type SaverState = Pick<
  MapSaver,
  'status' | 'stored' | 'unsaved' | 'typing' | 'failure' | 'savedAt' | 'unsavedSteps'
>;

/** A saver in a state the test sets, whose saves answer as the test says. */
function saverIn(state: Partial<SaverState>) {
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

/** A clock the test moves by hand. */
function handClock() {
  let now = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  const clock: AutosaveClock = {
    now: () => now,
    after(ms, run) {
      const timer = { at: now + ms, run };
      timers.add(timer);
      return () => timers.delete(timer);
    },
  };
  return {
    clock,
    advance(ms: number) {
      now += ms;
      for (const timer of [...timers].filter((waiting) => waiting.at <= now)) {
        timers.delete(timer);
        timer.run();
      }
    },
  };
}

function mounted(saver: MapSaver, autosaveOn = true) {
  const frame = document.body.appendChild(document.createElement('div'));
  const control = frame.appendChild(document.createElement('button'));
  const toasts: string[] = [];
  const opened: string[] = [];
  const holds: boolean[] = [];
  const library = { opened: 0, exported: 0 };
  const kept: boolean[] = [];
  const time = handClock();
  let change: () => void = () => undefined;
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
    openLibrary: () => {
      library.opened++;
    },
    exportFile: () => {
      library.exported++;
    },
    changes: (listener) => {
      change = listener;
      return () => undefined;
    },
    busy: () => false,
    versions: { label: 'Versions…', tip: '', open: () => undefined },
    clock: time.clock,
    autosaveOn,
    keepAutosave: (on) => kept.push(on),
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
  /** The map changes, and the editor rests until an autosave is due. */
  const editAndRest = (): void => {
    change();
    time.advance(AUTOSAVE_QUIET_MS);
  };
  return { state, control, toasts, opened, holds, press, dialogText, editAndRest, library, kept };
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

  it("saves at once with the key, a copy's first save included, whose toast names it and says it saves itself", async () => {
    const stored = saverIn({ status: 'unsaved', unsaved: true });
    const plain = mounted(stored.saver);
    plain.state.shortcut();
    await settled();
    expect([stored.calls.saves, plain.toasts]).toEqual([1, ['Mapa zapisana.']]);

    const copy = saverIn({ stored: false, savedAt: null });
    const first = mounted(copy.saver);
    first.state.shortcut();
    await settled();
    expect([copy.calls.saves, first.state.popover.open]).toEqual([1, false]);
    expect(first.toasts).toEqual([
      'Mapa zapisana w „Moich mapach” jako „Dolina (kopia)”. Od teraz zapisuje się sama.',
    ]);
  });

  it('offers a map moved into the bin „Przywróć i zapisz”, there and on the way out', async () => {
    const left: string[] = [];
    const { saver, calls, turn } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'binned' } });
    const { state, press, dialogText, toasts } = mounted(saver);
    state.popover.toggle();
    press('Przywróć i zapisz');
    await settled();
    expect([calls.restores, calls.saves, toasts]).toEqual([1, 0, ['Mapa zapisana.']]);

    calls.next = { saved: false, failure: { kind: 'binned' } };
    turn({ status: 'failed', failure: { kind: 'binned' }, unsaved: true });
    state.leaveAfterAsking(() => left.push('left'));
    await settled();
    expect(dialogText()).toContain('przeniesiono w międzyczasie do kosza');
    calls.next = { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' } };
    press('Przywróć i zapisz', 'dialog');
    await settled();
    expect([left, calls.restores]).toEqual([['left'], 2]);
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
    const { state, toasts, control, press, library } = mounted(saver);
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
    // „Otwórz Moje mapy”, where the author can make room, and the map as it is open in a file.
    press('Otwórz Moje mapy');
    press('Zapisz do pliku');
    expect([library.opened, library.exported]).toEqual([1, 1]);
  });

  it('keeps the technical text of a failure behind „Szczegóły”', () => {
    const { saver } = saverIn({ status: 'failed', failure: { kind: 'failed', message: 'Disk I/O failed' } });
    const { state } = mounted(saver);
    const [lead, details] = state.popover.body.querySelector('.editor-savestate__state')?.children ?? [];
    expect(lead?.textContent).toBe('Nie udało się zapisać mapy.');
    expect(details?.tagName).toBe('DETAILS');
    expect(details?.querySelector('summary')?.textContent).toBe('Szczegóły');
    expect(details?.textContent).toContain('Disk I/O failed');
    expect(details?.hasAttribute('open')).toBe(false);
  });

  it('leaves at once when nothing is unsaved, and asks first for a copy no save stored', async () => {
    const left: string[] = [];
    const clean = mounted(saverIn({}).saver);
    clean.state.leaveAfterAsking(() => left.push('clean'));
    expect([left, document.querySelector('dialog')]).toEqual([['clean'], null]);

    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true, stored: false, savedAt: null });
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

  it('saves a stored map on the way out without asking, and asks with the cause when that save is refused', async () => {
    const left: string[] = [];
    const { saver, calls, turn } = saverIn({ status: 'unsaved', unsaved: true, unsavedSteps: 3 });
    const { state, toasts, dialogText, press, library } = mounted(saver);
    state.leaveAfterAsking(() => left.push('saved'));
    await settled();
    expect([left, calls.saves, document.querySelector('dialog'), toasts]).toEqual([['saved'], 1, null, []]);

    const failure: SaveFailure = { kind: 'full', where: 'browser', needs: 26 * 1024 * 1024 };
    calls.next = { saved: false, failure };
    turn({ unsaved: true });
    state.leaveAfterAsking(() => left.push('refused'));
    await settled();
    turn({ status: 'failed', failure });
    expect([left, calls.saves]).toEqual([['saved'], 2]);
    expect(dialogText()).toContain('Za mało miejsca w przeglądarce na tę mapę (26 MiB).');
    expect(dialogText()).toContain('Ostatni zapis: ');
    expect(dialogText()).toContain('Niezapisane: 3 zmiany.');
    expect(toasts).toEqual(['Nie udało się zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.']);
    calls.next = { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' } };
    press('Spróbuj ponownie', 'dialog');
    await settled();
    expect([left, calls.saves]).toEqual([['saved', 'refused'], 3]);
    // The question also offers the map as it is open in a file, and stays in the editor after it.
    calls.next = { saved: false, failure };
    turn({ unsaved: true });
    state.leaveAfterAsking(() => left.push('filed'));
    await settled();
    turn({ status: 'failed', failure });
    press('Zapisz do pliku', 'dialog');
    expect([left.length, library.exported]).toEqual([2, 1]);
  });

  it('asks at once before leaving a stored map whose field holds typing no save can hold', () => {
    const left: string[] = [];
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true, typing: true });
    const { state, dialogText } = mounted(saver);
    state.leaveAfterAsking(() => left.push('left'));
    expect([left, calls.saves]).toEqual([[], 0]);
    expect(dialogText()).toContain('Mapa nie jest zapisana');
  });

  it('asks again when the save before leaving left changes unsaved', async () => {
    const left: string[] = [];
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true });
    calls.unsavedAfter = true;
    const { state, press, dialogText } = mounted(saver);
    state.leaveAfterAsking(() => left.push('left'));
    await settled();
    expect([left, calls.saves]).toEqual([[], 1]);
    expect(dialogText()).toContain('Mapa nie jest zapisana');

    calls.unsavedAfter = false;
    press('Zapisz i wyjdź');
    await settled();
    expect([left, calls.saves]).toEqual([['left'], 2]);
  });

  it('plays the stored map at once, and saves first what no save stored, a copy included', async () => {
    const played: string[] = [];
    const clean = saverIn({});
    mounted(clean.saver).state.saveToPlay((mapId) => played.push(mapId));
    expect([played, clean.calls.saves]).toEqual([[MAP_ID], 0]);
    for (const state of [
      { status: 'unsaved', unsaved: true },
      { stored: false, savedAt: null },
    ] as const) {
      const { saver, calls } = saverIn(state);
      mounted(saver).state.saveToPlay((mapId) => played.push(mapId));
      await settled();
      expect(calls.saves).toBe(1);
    }
    expect([played, document.querySelector('dialog')]).toEqual([[MAP_ID, MAP_ID, MAP_ID], null]);
  });

  it('starts nothing while the write is refused: it asks, offers no way on without a save, and plays once a save goes through', async () => {
    const played: string[] = [];
    const failure: SaveFailure = { kind: 'full', where: 'browser', needs: 26 * 1024 * 1024 };
    const { saver, calls } = saverIn({ status: 'failed', unsaved: true, failure });
    const { state, press, dialogText, library } = mounted(saver);
    state.saveToPlay((mapId) => played.push(mapId));
    expect([played, calls.saves]).toEqual([[], 0]);
    expect(dialogText()).toContain('Mapa nie jest zapisana');
    expect(dialogText()).toContain('„Zagraj” gra na zapisanej mapie, więc najpierw mapa musi się zapisać.');
    expect(dialogText()).not.toContain('Wyjdź bez zapisu');
    // A file always takes the map, whatever the store refuses.
    press('Zapisz do pliku', 'dialog');
    expect(library.exported).toBe(1);
    state.saveToPlay((mapId) => played.push(mapId));
    calls.next = { saved: false, failure };
    press('Spróbuj ponownie', 'dialog');
    await settled();
    expect([played, calls.saves, document.querySelector('dialog')]).toEqual([[], 1, null]);
    // Once there is room, the next „Zagraj” asks again and its retry plays.
    calls.next = { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' } };
    state.saveToPlay((mapId) => played.push(mapId));
    press('Spróbuj ponownie', 'dialog');
    await settled();
    expect([played, calls.saves]).toEqual([[MAP_ID], 2]);
  });

  it('asks before playing when the save „Zagraj” starts is refused', async () => {
    const played: string[] = [];
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true });
    calls.next = { saved: false, failure: { kind: 'failed', message: 'x' } };
    const { state, dialogText } = mounted(saver);
    state.saveToPlay((mapId) => played.push(mapId));
    await settled();
    expect([played, calls.saves]).toEqual([[], 1]);
    expect(dialogText()).toContain('„Zagraj” gra na zapisanej mapie');
  });

  it('plays a map stored as another or gone only as a new map, the new one', async () => {
    const played: string[] = [];
    const { saver, calls } = saverIn({ status: 'failed', unsaved: true, failure: { kind: 'removed' } });
    calls.next = { saved: true, mapId: COPY.id, title: { pol: 'Dolina (kopia)' } };
    const { state, press } = mounted(saver);
    state.saveToPlay((mapId) => played.push(mapId));
    press('Zapisz jako nową mapę i zagraj');
    await settled();
    expect([played, calls.copies]).toEqual([[COPY.id], 1]);
  });

  it('holds the editor from the save on the way out to the handover, and lets go when it must ask', async () => {
    const left: string[] = [];
    const clean = mounted(saverIn({}).saver);
    clean.state.leaveAfterAsking(() => left.push('clean'));
    expect([left, clean.holds]).toEqual([['clean'], [true]]);

    const { saver, calls, turn } = saverIn({ status: 'unsaved', unsaved: true });
    const { state, holds } = mounted(saver);
    state.saveToPlay((mapId) => left.push(mapId));
    expect(holds).toEqual([true]);
    await settled();
    expect([left, holds]).toEqual([['clean', MAP_ID], [true]]);

    calls.next = { saved: false, failure: { kind: 'failed', message: 'x' } };
    turn({ unsaved: true });
    state.leaveAfterAsking(() => left.push('refused'));
    await settled();
    expect([left.length, holds]).toEqual([2, [true, true, false]]);
    expect(document.querySelector('dialog')?.textContent).toContain('Mapa nie jest zapisana');
  });

  it('closes the questions it has open as the editor goes', () => {
    const { state } = mounted(saverIn({ status: 'unsaved', unsaved: true, stored: false }).saver);
    state.leaveAfterAsking(() => undefined);
    expect(document.querySelector('dialog')).not.toBeNull();
    state.dispose();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('with „Autozapis” off saves only when asked, and asks before leaving a stored map with changes', async () => {
    const { saver, calls, turn } = saverIn({ status: 'unsaved', unsaved: true });
    const { state, control, editAndRest, dialogText, press, kept } = mounted(saver, false);
    const box = document.querySelector<HTMLInputElement>('.editor-savestate__auto input') as HTMLInputElement;
    expect(box.checked).toBe(false);
    editAndRest();
    editAndRest();
    await settled();
    expect([calls.saves, control.textContent]).toEqual([0, 'Niezapisane zmiany']);

    const left: string[] = [];
    state.leaveAfterAsking(() => left.push('left'));
    expect([left, calls.saves]).toEqual([[], 0]);
    expect(dialogText()).toContain('Mapa nie jest zapisana');
    press('Zostań w edytorze');

    state.shortcut();
    await settled();
    expect(calls.saves).toBe(1);

    // Turned on, the switch is kept for the next map and saves what waits after a quiet spell.
    box.click();
    expect(kept).toEqual([true]);
    turn({ status: 'unsaved', unsaved: true });
    editAndRest();
    await settled();
    expect(calls.saves).toBe(2);
  });

  it('tells a refused autosave once, retries it after the next change, and says when it saved again', async () => {
    const { saver, calls, turn } = saverIn({ status: 'unsaved', unsaved: true });
    const { toasts, editAndRest, control } = mounted(saver);
    const failure: SaveFailure = { kind: 'failed', message: 'x' };
    calls.next = { saved: false, failure };
    editAndRest();
    await settled();
    turn({ status: 'failed', failure, unsaved: true });
    editAndRest();
    await settled();
    expect(calls.saves).toBe(2);
    expect(toasts).toEqual(['Nie udało się zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.']);
    expect(control.dataset.state).toBe('failed');

    calls.next = { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' } };
    editAndRest();
    await settled();
    expect(toasts.at(-1)).toBe('Mapa zapisana.');
    expect(toasts).toHaveLength(2);
    // A plain autosave says nothing.
    turn({ unsaved: true });
    editAndRest();
    await settled();
    expect([calls.saves, toasts.length]).toEqual([4, 2]);
  });

  it('tells an autosave that could not keep the session version first', async () => {
    const { saver, calls } = saverIn({ status: 'unsaved', unsaved: true });
    const { toasts, editAndRest } = mounted(saver);
    calls.next = { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' }, sessionVersionLost: true };
    editAndRest();
    await settled();
    expect(toasts).toEqual(['Mapa zapisana, ale nie udało się zachować jej wersji sprzed tej sesji edycji.']);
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
