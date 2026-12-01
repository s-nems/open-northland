// @vitest-environment jsdom
import type { ProblemRow } from '@open-northland/editor/check';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_ID, openedFixture } from '../../../../../editor/test/fixtures/map.js';
import { editorSeats, rowSentence } from '../../../../src/entries/editor/check/sentence.js';
import { createPlay, playStep } from '../../../../src/entries/editor/play/flow.js';
import type { SaveFailure } from '../../../../src/entries/editor/save/protocol.js';
import { editorMessages } from '../../../../src/i18n/editor/pol/index.js';
import { setActiveLocale } from '../../../../src/i18n/index.js';
import { fixtureProblems } from '../../../support/map-check.js';

const FULL: SaveFailure = { kind: 'full', where: 'browser', needs: 1 };

beforeEach(() => {
  setActiveLocale('pol');
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => document.body.replaceChildren());

/** „Zagraj” over `model` and its problems as the editor checks them, with what it hands on recorded. */
function mounted(model: MapModel, saved: { stored: boolean; failure: SaveFailure | null }) {
  const problems = fixtureProblems(model);
  const played: unknown[] = [];
  const ways = { open: vi.fn(), openCheck: vi.fn() };
  const seats = editorSeats(model);
  const saveToPlay = vi.fn((play: (mapId: string) => void) => play(MAP_ID));
  const hold = { held: false };
  const play = createPlay({
    words: editorMessages,
    model,
    saved: () => saved,
    save: { saveToPlay },
    blocking: () => problems.blocking(),
    sentence: (row) => rowSentence(editorMessages, row, seats),
    open: ways.open,
    openCheck: ways.openCheck,
    stage: () => 'rules',
    subMap: null,
    scale: () => 1,
    commitTyping: () => undefined,
    held: () => hold.held,
    copyName: async () => 'Dolina (kopia)',
    play: (back) => played.push(back),
  });
  const press = (label: string): void => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(
      (node) => node.textContent === label,
    );
    if (found === undefined) throw new Error(`no button „${label}”`);
    found.click();
  };
  const dialogText = (): string => document.querySelector('dialog[open]')?.textContent ?? '';
  /** „Zagraj” pressed, once the check it reads has answered and its dialog, if any, opened. */
  const start = async (): Promise<void> => {
    play.start();
    await problems.settled();
    await vi.waitFor(() =>
      expect(document.querySelector('dialog') !== null || saveToPlay.mock.calls.length > 0).toBe(true),
    );
  };
  return { play, start, played, ways, saveToPlay, press, dialogText, hold, problems };
}

/** The fixture with every unit of its person's seat taken away: the game refuses it. */
function draft(): MapModel {
  const { map } = openedFixture();
  const script = { ...map.main.script, units: map.main.script.units.filter((unit) => unit.seat !== 0) };
  return openMapModel({ ...map, main: { ...map.main, script } });
}

describe('playStep', () => {
  const blocking: ProblemRow = {
    section: 'blocks',
    check: 'playable.personSeatWithoutUnit',
    stage: 'players',
    message: { key: 'playable.personSeatWithoutUnit', params: { seat: 0 } },
    findings: [],
    blocksPlay: true,
  };

  it('refuses exactly when the game refuses the map, whatever the save', () => {
    expect(playStep([blocking], null)).toBe('refuse');
    expect(playStep([blocking], FULL)).toBe('refuse');
    expect(playStep([], FULL)).toBe('unsaved');
    expect(playStep([], null)).toBe('start');
  });
});

describe('„Zagraj”', () => {
  it('lists the rows of Sprawdzenie that block play, each with its fix, and starts nothing', async () => {
    const { start, played, ways, saveToPlay, press, dialogText } = mounted(draft(), {
      stored: true,
      failure: null,
    });
    await start();
    expect(dialogText()).toContain('Na tej mapie nie da się jeszcze zagrać');
    expect(dialogText()).toContain('Gra nie wczyta tej mapy: 1 problem.');
    expect(dialogText()).toContain('nie ma żadnej jednostki');
    press('Pokaż gracza 0');
    const [opened] = ways.open.mock.calls;
    expect([(opened?.[0] as ProblemRow | undefined)?.check, document.querySelector('dialog')]).toEqual([
      'playable.personSeatWithoutUnit',
      null,
    ]);
    await start();
    press('Otwórz Sprawdzenie');
    expect(ways.openCheck).toHaveBeenCalledOnce();
    expect([saveToPlay.mock.calls.length, played]).toEqual([0, []]);
  });

  it('refuses a new map without players by its first steps, which stand in for the game refusal', async () => {
    const { map } = openedFixture();
    const empty = openMapModel({
      ...map,
      main: { ...map.main, script: { ...map.main.script, seats: [], units: [] } },
    });
    const { start, played, ways, saveToPlay, press, dialogText } = mounted(empty, {
      stored: false,
      failure: null,
    });
    await start();
    expect(dialogText()).toContain('Gra nie wczyta tej mapy: 2 problemy.');
    expect(dialogText()).toContain('Dodaj graczy: na mapie nie ma jeszcze nikogo');
    press('Otwórz graczy');
    expect([ways.open.mock.calls.length, document.querySelector('dialog')]).toEqual([1, null]);
    expect([saveToPlay.mock.calls.length, played]).toEqual([0, []]);
  });

  it('explains the match start and the way back, then saves and plays from the stage open now', async () => {
    const { play, start, played, saveToPlay, press, dialogText } = mounted(
      openMapModel(openedFixture().map),
      {
        stored: true,
        failure: null,
      },
    );
    await start();
    expect(dialogText()).toContain('Zagraj na tej mapie');
    expect(dialogText()).toContain('wybierz „Wróć do edytora” w menu gry');
    expect(dialogText()).toContain('W scenariuszu zagrasz jako „niebieski” (gracz 0, w poczekalni Gracz 1).');
    expect(dialogText()).not.toContain('Ta kopia');
    // A second press while it asks opens nothing more.
    play.start();
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    press('Zapisz i zagraj');
    expect(saveToPlay).toHaveBeenCalledOnce();
    expect(played).toEqual([{ mapId: MAP_ID, stage: 'rules', subMap: null }]);
  });

  it('names the copy its first save puts into the library, and asks once while it reads the name', async () => {
    const { play, dialogText } = mounted(openMapModel(openedFixture().map), { stored: false, failure: null });
    play.start();
    play.start();
    await vi.waitFor(() =>
      expect(dialogText()).toContain('Ta kopia trafi do „Moich map” jako „Dolina (kopia)”.'),
    );
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
  });

  it('leaves a refused write to the save, which asks before anything starts', async () => {
    const { start, saveToPlay, dialogText } = mounted(openMapModel(openedFixture().map), {
      stored: true,
      failure: FULL,
    });
    saveToPlay.mockImplementation(() => undefined);
    await start();
    expect([saveToPlay.mock.calls.length, dialogText()]).toEqual([1, '']);
  });
});

describe('„Zagraj” on the way into the match', () => {
  it('asks nothing while the editor is held, and the editor going closes the question it has open', async () => {
    const { play, start, hold, dialogText, problems } = mounted(openMapModel(openedFixture().map), {
      stored: true,
      failure: null,
    });
    hold.held = true;
    play.start();
    await problems.settled();
    expect(document.querySelector('dialog')).toBeNull();
    hold.held = false;
    await start();
    expect(dialogText()).toContain('Zagraj na tej mapie');
    play.dispose();
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('the count of a refusal', () => {
  it('lists each row that blocks play and counts them as the stage tabs do', async () => {
    const { map } = openedFixture();
    const seats = map.main.script.seats.map((seat) => ({ ...seat, control: 'human' as const }));
    const model = openMapModel({
      ...map,
      main: { ...map.main, script: { ...map.main.script, seats, units: [] } },
    });
    const { start, dialogText, problems } = mounted(model, { stored: true, failure: null });
    await start();
    expect(await problems.blocking()).toHaveLength(2);
    expect(dialogText()).toContain('Gra nie wczyta tej mapy: 2 problemy.');
    expect(document.querySelectorAll('dialog .editor-refusals__row')).toHaveLength(2);
    expect(document.querySelectorAll('dialog .editor-refusals__way')).toHaveLength(2);
  });
});
