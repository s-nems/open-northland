// @vitest-environment jsdom
import type { StageRefusals } from '@open-northland/data/map-format';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, MAP_ID, openedFixture } from '../../../../../editor/test/fixtures/map.js';
import { createGameRefusals, refusalsOn } from '../../../../src/entries/editor/check/game-refusals.js';
import { createPlay, playStep } from '../../../../src/entries/editor/play/flow.js';
import type { SaveFailure } from '../../../../src/entries/editor/save/protocol.js';
import { editorMessages } from '../../../../src/i18n/editor/pol/index.js';
import { setActiveLocale } from '../../../../src/i18n/index.js';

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

/** „Zagraj” over `model`, with what it hands on recorded. */
function mounted(model: MapModel, saved: { stored: boolean; failure: SaveFailure | null }) {
  const refusals = createGameRefusals(model, CONTENT_NAMES);
  const played: unknown[] = [];
  const ways = {
    openUnfilled: vi.fn(),
    openRoster: vi.fn(),
    openSeat: vi.fn(),
    openPlan: vi.fn(),
    openCheck: vi.fn(),
  };
  const saveToPlay = vi.fn((play: (mapId: string) => void) => play(MAP_ID));
  const hold = { held: false };
  const play = createPlay({
    words: editorMessages,
    model,
    saved: () => saved,
    save: { saveToPlay },
    refusals: () => refusals.current(),
    ways,
    stage: () => 'rules',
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
  return { play, played, ways, saveToPlay, press, dialogText, hold };
}

/** The fixture with every unit of its person's seat taken away: the game refuses it. */
function draft(): MapModel {
  const { map } = openedFixture();
  const script = { ...map.main.script, units: map.main.script.units.filter((unit) => unit.seat !== 0) };
  return openMapModel({ ...map, main: { ...map.main, script } });
}

describe('playStep', () => {
  const blocking: StageRefusals = {
    stage: 'playable',
    refusals: [
      {
        reason: 'playable.personSeatWithoutUnit',
        params: { seat: 0 },
        document: 'script',
        subMap: null,
        path: ['seats', 0],
      },
    ],
    omitted: 0,
  };

  it('refuses exactly when the game refuses the map, whatever the save', () => {
    expect(playStep([blocking], null)).toBe('refuse');
    expect(playStep([blocking], FULL)).toBe('refuse');
    expect(playStep([], FULL)).toBe('unsaved');
    expect(playStep([], null)).toBe('start');
  });
});

describe('„Zagraj”', () => {
  it('lists why the game refuses a draft, each with its fix, and starts nothing', () => {
    const { play, played, ways, saveToPlay, press, dialogText } = mounted(draft(), {
      stored: true,
      failure: null,
    });
    play.start();
    expect(dialogText()).toContain('Na tej mapie nie da się jeszcze zagrać');
    expect(dialogText()).toContain('Gra nie wczyta tej mapy: 1 problem.');
    expect(dialogText()).toContain('nie ma żadnej jednostki');
    press('Pokaż gracza');
    expect([ways.openSeat.mock.calls, document.querySelector('dialog')]).toEqual([[[0]], null]);
    play.start();
    press('Otwórz Sprawdzenie');
    expect(ways.openCheck).toHaveBeenCalledOnce();
    expect([saveToPlay.mock.calls.length, played]).toEqual([0, []]);
  });

  it('leads a new map without players, unsaved, from its reason to the roster and starts nothing', () => {
    const { map } = openedFixture();
    const empty = openMapModel({
      ...map,
      main: { ...map.main, script: { ...map.main.script, seats: [], units: [] } },
    });
    const { play, played, ways, saveToPlay, press, dialogText } = mounted(empty, {
      stored: false,
      failure: null,
    });
    play.start();
    expect(dialogText()).toContain('Na mapie nie ma gracza, którym może grać człowiek.');
    press('Dodaj graczy');
    expect([ways.openRoster.mock.calls.length, document.querySelector('dialog')]).toEqual([1, null]);
    expect([saveToPlay.mock.calls.length, played]).toEqual([0, []]);
  });

  it('explains the match start and the way back, then saves and plays from the stage open now', () => {
    const { play, played, saveToPlay, press, dialogText } = mounted(openMapModel(openedFixture().map), {
      stored: true,
      failure: null,
    });
    play.start();
    expect(dialogText()).toContain('Zagraj na tej mapie');
    expect(dialogText()).toContain('wybierz „Wróć do edytora” w menu gry');
    expect(dialogText()).toContain('W scenariuszu zagrasz jako „niebieski” (gracz 0, w poczekalni Gracz 1).');
    expect(dialogText()).not.toContain('Ta kopia');
    // A second press while it asks opens nothing more.
    play.start();
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    press('Zapisz i zagraj');
    expect(saveToPlay).toHaveBeenCalledOnce();
    expect(played).toEqual([{ mapId: MAP_ID, stage: 'rules' }]);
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

  it('leaves a refused write to the save, which asks before anything starts', () => {
    const { play, saveToPlay, dialogText } = mounted(openMapModel(openedFixture().map), {
      stored: true,
      failure: FULL,
    });
    saveToPlay.mockImplementation(() => undefined);
    play.start();
    expect([saveToPlay.mock.calls.length, dialogText()]).toEqual([1, '']);
  });
});

describe('„Zagraj” on the way into the match', () => {
  it('asks nothing while the editor is held, and the editor going closes the question it has open', () => {
    const { play, hold, dialogText } = mounted(openMapModel(openedFixture().map), {
      stored: true,
      failure: null,
    });
    hold.held = true;
    play.start();
    expect(document.querySelector('dialog')).toBeNull();
    hold.held = false;
    play.start();
    expect(dialogText()).toContain('Zagraj na tej mapie');
    play.dispose();
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('the count of a refusal', () => {
  it('lists each reason as a row of its own and counts them as the stage tabs do', () => {
    const { map } = openedFixture();
    const seats = map.main.script.seats.map((seat) => ({ ...seat, type: 'human' as const }));
    const model = openMapModel({
      ...map,
      main: { ...map.main, script: { ...map.main.script, seats, units: [] } },
    });
    const { play, dialogText } = mounted(model, { stored: true, failure: null });
    play.start();
    const refusals = createGameRefusals(model, CONTENT_NAMES).current();
    expect(refusalsOn(refusals, 'players')).toBe(2);
    expect(dialogText()).toContain('Gra nie wczyta tej mapy: 2 problemy.');
    expect(document.querySelectorAll('dialog .editor-refusals__row')).toHaveLength(2);
    expect(document.querySelectorAll('dialog .editor-refusals__way')).toHaveLength(2);
  });
});
