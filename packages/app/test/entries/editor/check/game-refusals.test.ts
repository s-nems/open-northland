// @vitest-environment jsdom
import { commitDocumentEdit, createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, openedFixture } from '../../../../../editor/test/fixtures/map.js';
import {
  createGameRefusals,
  refusalStageOf,
  refusalsOn,
} from '../../../../src/entries/editor/check/game-refusals.js';
import { createRefusalNotice, refusalWay } from '../../../../src/entries/editor/check/refusal-notice.js';
import { editorMessages } from '../../../../src/i18n/editor/pol/index.js';
import { setActiveLocale } from '../../../../src/i18n/index.js';

/** Replaces the main script with `edit` of it, as one step of the history. */
function editScript(
  model: MapModel,
  edit: (script: MapModel['main']['script']) => MapModel['main']['script'],
) {
  commitDocumentEdit(model, createHistory(), {
    stage: 'players',
    subMap: null,
    step: { key: 'players.steps.deleteUnits', params: {} },
    swaps: [
      {
        document: 'script',
        subMap: null,
        base: model.main.script,
        next: edit(model.main.script),
        parts: ['units'],
      },
    ],
  });
}

beforeEach(() => setActiveLocale('pol'));

describe("the game's refusals of the open map", () => {
  it('finds none in a map the game plays and follows an edit that takes the units away', () => {
    const model = openMapModel(openedFixture().map);
    const refusals = createGameRefusals(model, CONTENT_NAMES);
    model.listen((change) => refusals.changed(change.parts));
    expect(refusals.current()).toEqual([]);
    editScript(model, (script) => ({ ...script, units: [] }));
    const [playable] = refusals.current();
    expect(playable?.stage).toBe('playable');
    expect(playable?.refusals.map(refusalStageOf)).toEqual(['players']);
    expect([refusalsOn(refusals.current(), 'players'), refusalsOn(refusals.current(), 'rules')]).toEqual([
      1, 0,
    ]);
    expect(refusalsOn(refusals.current(), 'check')).toBe(1);
  });

  it('places a reason on the stage that edits what it names', () => {
    const at = (document: 'terrain' | 'script' | 'strings' | null, path: (string | number)[]) =>
      refusalStageOf({ reason: 'references.emptyField', params: {}, document, subMap: null, path });
    expect(at('terrain', ['objects', 'types', 0])).toBe('objects');
    expect(at('script', ['seats', 2, 'tribe'])).toBe('players');
    expect(at('script', ['folders', 0, 'rules', 1])).toBe('rules');
    expect(at('strings', ['texts', 't1'])).toBe('texts');
    expect(at(null, [])).toBe('check');
  });

  it("says each reason as the game's list does, with the way to the player it names", () => {
    const model = openMapModel(openedFixture().map);
    editScript(model, (script) => ({ ...script, units: [] }));
    const openSeat = vi.fn();
    const notice = createRefusalNotice(editorMessages, model, {
      openUnfilled: vi.fn(),
      openRoster: vi.fn(),
      openSeat,
      openPlan: vi.fn(),
    });
    notice.show(createGameRefusals(model, CONTENT_NAMES).current());
    expect(notice.element.hidden).toBe(false);
    expect(notice.element.textContent).toBe(
      'Gra nie wczyta tej mapy:Gracz 0 (niebieski) nie ma żadnej jednostki.Pokaż gracza',
    );
    notice.element.querySelector('button')?.click();
    expect(openSeat).toHaveBeenCalledExactlyOnceWith(0);
    notice.show([]);
    expect(notice.element.hidden).toBe(true);
  });

  it('takes the way of the first reason a draft opens at, and none for a reason without one', () => {
    const model = openMapModel(openedFixture().map);
    editScript(model, (script) => ({ ...script, units: [] }));
    const ways = { openUnfilled: vi.fn(), openRoster: vi.fn(), openSeat: vi.fn(), openPlan: vi.fn() };
    const [first] = createGameRefusals(model, CONTENT_NAMES).current();
    if (first === undefined) throw new Error('the map without units plays');
    refusalWay(first, model, ways)?.run();
    expect(ways.openSeat).toHaveBeenCalledExactlyOnceWith(0);
    const tribe = {
      stage: 'contentNames' as const,
      refusals: [
        {
          reason: 'contentNames.missing' as const,
          params: { kind: 'tribe' as const, name: 'troll' },
          document: 'script' as const,
          subMap: null,
          path: ['seats', 0, 'tribe'],
        },
      ],
      omitted: 0,
    };
    expect(refusalWay(tribe, model, ways)).toBeNull();
  });

  it('leads a map without a player a person may take to the roster, where players are added', () => {
    const model = openMapModel(openedFixture().map);
    editScript(model, (script) => ({ ...script, seats: [], units: [] }));
    const openRoster = vi.fn();
    const notice = createRefusalNotice(editorMessages, model, {
      openUnfilled: vi.fn(),
      openRoster,
      openSeat: vi.fn(),
      openPlan: vi.fn(),
    });
    notice.show(createGameRefusals(model, CONTENT_NAMES).current());
    expect(notice.element.textContent).toBe(
      'Gra nie wczyta tej mapy:Na mapie nie ma gracza, którym może grać człowiek.Dodaj graczy',
    );
    notice.element.querySelector('button')?.click();
    expect(openRoster).toHaveBeenCalledOnce();
  });

  it("leads a rule's empty field to the rules left to fill, and a computer plan's to its field", () => {
    const model = openMapModel(openedFixture().map);
    const plan = {
      seat: 3,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [],
    };
    editScript(model, (script) => ({ ...script, computer: [{ ...plan, tasks: [], unparsed: [] }] }));
    const openUnfilled = vi.fn();
    const openPlan = vi.fn();
    const notice = createRefusalNotice(editorMessages, model, {
      openUnfilled,
      openRoster: vi.fn(),
      openSeat: vi.fn(),
      openPlan,
    });
    const empty = (path: (string | number)[]) => [
      {
        stage: 'references' as const,
        refusals: [
          {
            reason: 'references.emptyField' as const,
            params: {},
            document: 'script' as const,
            subMap: null,
            path,
          },
        ],
        omitted: 0,
      },
    ];
    notice.show(empty(['computer', 0, 'tasks', 2, 'area']));
    // The reason names the plan and its seat, which the fixture's roster lacks.
    expect(notice.element.textContent).toBe(
      'Gra nie wczyta tej mapy:Plan komputera gracza 3 (nie ma na mapie) ma niewypełnione pole.Pokaż plan komputera',
    );
    notice.element.querySelector('button')?.click();
    expect(openPlan).toHaveBeenCalledExactlyOnceWith(3, ['tasks', 2, 'area']);
    notice.show(empty(['folders', 0, 'rules', 1, 'actions', 0]));
    notice.element.querySelector('button')?.click();
    expect(openUnfilled).toHaveBeenCalledOnce();
  });
});
