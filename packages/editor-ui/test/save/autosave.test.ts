import { MapStorageFullError } from '@open-northland/content/map-source/installed';
import { createHistory } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_LONGEST_MS,
  AUTOSAVE_QUIET_MS,
  type AutosaveClock,
  createAutosave,
  saveUnshown,
} from '../../src/save/autosave.js';
import type { MapSaver, SaveOutcome } from '../../src/save/saver.js';
import { copiedModel, directLink, saverOf, watchedStorage } from './support.js';

const STEP = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;

/** A clock the test moves by hand, running each timer whose time has come. */
function manualClock() {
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
  const advance = async (ms: number): Promise<void> => {
    const until = now + ms;
    for (;;) {
      const next = [...timers].filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      timers.delete(next);
      now = next.at;
      next.run();
      // A save answers through microtasks.
      await vi.waitFor(() => undefined);
    }
    now = until;
  };
  return { clock, advance };
}

/** Raises one cell as one step of `history`, as a brush stroke ends. */
function edit(model: MapModel, history: ReturnType<typeof createHistory>, height: number): void {
  const change = model.editTerrain(null);
  change.set('elevation', 4, height);
  const step = change.finish(STEP);
  if (step !== null) history.record(step);
}

type AutosavedSaver = Pick<MapSaver, 'stored' | 'unsaved' | 'status' | 'failure' | 'save'>;

/** A saver whose state the test sets and whose saves it counts and answers. */
function countedSaver(stored = true) {
  const saves: ((outcome: SaveOutcome) => void)[] = [];
  const saver: { -readonly [Key in keyof AutosavedSaver]: AutosavedSaver[Key] } = {
    stored,
    unsaved: false,
    status: 'saved',
    failure: null,
    save: () =>
      new Promise<SaveOutcome>((resolve) => {
        saves.push(resolve);
      }),
  };
  return { saver, saves };
}

function autosaveOver(
  saver: AutosavedSaver,
  clock: AutosaveClock,
  busy: () => boolean = () => false,
  on = true,
) {
  let changed: () => void = () => undefined;
  const ended: SaveOutcome[] = [];
  const autosave = createAutosave({
    saver,
    changes: (listener) => {
      changed = listener;
      return () => {
        changed = () => undefined;
      };
    },
    busy,
    clock,
    on,
    ended: (outcome) => ended.push(outcome),
  });
  return { autosave, ended, change: () => changed() };
}

describe('the autosave of an open map', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('writes nothing for a map left as it was opened, and saves an edit once the editing pauses', async () => {
    const { commits, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    await saver.save();
    const written = commits.length;
    const { clock, advance } = manualClock();
    const ended: SaveOutcome[] = [];
    const watching = createAutosave({
      saver,
      changes: (listener) => model.listen(listener),
      busy: () => false,
      clock,
      on: true,
      ended: (outcome) => ended.push(outcome),
    });
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(await watching.now()).toBeNull();
    expect(commits).toHaveLength(written);

    edit(model, history, 77);
    edit(model, history, 78);
    await advance(AUTOSAVE_QUIET_MS - 1);
    expect(commits).toHaveLength(written);
    await advance(1);
    await vi.waitFor(() => expect(commits).toHaveLength(written + 1));
    expect(ended).toEqual([expect.objectContaining({ saved: true })]);
    expect(saver.unsaved).toBe(false);
    await advance(AUTOSAVE_LONGEST_MS);
    expect(commits).toHaveLength(written + 1);
    watching.dispose();
  });

  it('never saves a copy the library does not hold, so a map only looked at stays out of it', async () => {
    const { commits, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    const { clock, advance } = manualClock();
    const autosave = createAutosave({
      saver,
      changes: (listener) => model.listen(listener),
      busy: () => false,
      clock,
      on: true,
      ended: () => undefined,
    });
    edit(model, history, 77);
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(await autosave.now()).toBeNull();
    expect([commits.length, saver.stored, saver.unsaved]).toEqual([0, false, true]);
    autosave.dispose();
  });

  it('saves under continuous work at the latest the longest wait after the first change', async () => {
    const { saver, saves } = countedSaver();
    saver.unsaved = true;
    const { clock, advance } = manualClock();
    const { change } = autosaveOver(saver, clock);
    for (let elapsed = 0; elapsed < AUTOSAVE_LONGEST_MS; elapsed += AUTOSAVE_QUIET_MS / 2) {
      change();
      expect(saves).toHaveLength(0);
      await advance(AUTOSAVE_QUIET_MS / 2);
    }
    expect(saves).toHaveLength(1);
  });

  it('never starts during an edit or beside a running save, and saves once the edit is over', async () => {
    const { saver, saves } = countedSaver();
    saver.unsaved = true;
    let busy = true;
    const { clock, advance } = manualClock();
    const { change } = autosaveOver(saver, clock, () => busy);
    change();
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(saves).toHaveLength(0);
    busy = false;
    saver.status = 'saving';
    await advance(AUTOSAVE_QUIET_MS);
    expect(saves).toHaveLength(0);
    saver.status = 'unsaved';
    await advance(AUTOSAVE_QUIET_MS);
    expect(saves).toHaveLength(1);
  });

  it('saves an edit made while the first save of a copy ran', async () => {
    const { saver, saves } = countedSaver(false);
    saver.status = 'saving';
    saver.unsaved = true;
    const { clock, advance } = manualClock();
    const { change } = autosaveOver(saver, clock);
    change();
    await advance(AUTOSAVE_QUIET_MS * 2);
    expect(saves).toHaveLength(0);
    saver.stored = true;
    saver.status = 'unsaved';
    await advance(AUTOSAVE_QUIET_MS);
    expect(saves).toHaveLength(1);
  });

  it('writes nothing while „Autozapis” is off, and saves what waits a quiet spell after it is turned on', async () => {
    const { saver, saves } = countedSaver();
    saver.unsaved = true;
    const { clock, advance } = manualClock();
    const { autosave, change } = autosaveOver(saver, clock, () => false, false);
    change();
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(await autosave.now()).toBeNull();
    expect(saves).toHaveLength(0);

    autosave.turn(true);
    await advance(AUTOSAVE_QUIET_MS - 1);
    expect(saves).toHaveLength(0);
    await advance(1);
    expect(saves).toHaveLength(1);

    // Turned off, a change waiting for its quiet spell is not saved.
    autosave.turn(false);
    change();
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(saves).toHaveLength(1);
  });

  it('tries a refused write again only after the next change, and never one stored as another map', async () => {
    const { saver, saves } = countedSaver();
    saver.unsaved = true;
    const { clock, advance } = manualClock();
    const { change, ended } = autosaveOver(saver, clock);
    change();
    await advance(AUTOSAVE_QUIET_MS);
    const refused: SaveOutcome = { saved: false, failure: { kind: 'full', where: 'browser', needs: 1 } };
    saver.failure = refused.failure;
    saves[0]?.(refused);
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect([saves.length, ended]).toEqual([1, [refused]]);

    change();
    await advance(AUTOSAVE_QUIET_MS);
    expect(saves).toHaveLength(2);

    saver.failure = { kind: 'removed' };
    change();
    await advance(AUTOSAVE_LONGEST_MS * 2);
    expect(saves).toHaveLength(2);
  });

  it('saves a stored map no view is left to ask about, and only while „Autozapis” is on', async () => {
    const { saver, saves } = countedSaver();
    saver.unsaved = true;
    await saveUnshown(saver, false);
    expect(saves).toHaveLength(0);
    const saved = saveUnshown(saver, true);
    expect(saves).toHaveLength(1);
    saves[0]?.({ saved: false, failure: { kind: 'removed' } });
    await saved;
    saver.failure = { kind: 'removed' };
    await saveUnshown(saver, true);
    saver.failure = null;
    saver.stored = false;
    await saveUnshown(saver, true);
    expect(saves).toHaveLength(1);
  });

  it('shows a refused autosave as the saver tells it and saves again once the store takes it', async () => {
    const { commits, open, refuseOnce } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    await saver.save();
    const { clock, advance } = manualClock();
    const ended: SaveOutcome[] = [];
    const autosave = createAutosave({
      saver,
      changes: (listener) => model.listen(listener),
      busy: () => false,
      clock,
      on: true,
      ended: (outcome) => ended.push(outcome),
    });
    refuseOnce(new MapStorageFullError());
    edit(model, history, 77);
    await advance(AUTOSAVE_QUIET_MS);
    await vi.waitFor(() => expect(ended).toHaveLength(1));
    expect([saver.status, saver.failure?.kind, saver.unsavedSteps]).toEqual(['failed', 'full', 1]);
    edit(model, history, 78);
    await advance(AUTOSAVE_QUIET_MS);
    await vi.waitFor(() => expect(ended).toHaveLength(2));
    expect([saver.status, saver.unsavedSteps, commits.length]).toEqual(['saved', 0, 2]);
    autosave.dispose();
  });
});
