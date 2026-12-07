// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import type { ErasedObjects } from '@open-northland/editor/objects';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../editor/test/fixtures/map.js';
import { askAboutGroups } from '../../../../src/editor/stages/objects/group-question.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  document.body.replaceChildren();
});

/** The fixture with a deer of group `g1` and a deer of no group; with `ruled`, a rule waits for the
 *  group's animals to die. */
function scopeWithHerd(ruled = false, label = 'Stado króla') {
  const model = openMapModel(openedFixture().map);
  const { script } = model.main;
  const deer = (id: `u${number}`, group?: `ga${number}`) =>
    ({
      id,
      kind: 'animal',
      hx: 4,
      hy: 1,
      seat: 'wild',
      species: 'deer',
      ...(group ? { group } : {}),
    }) as const;
  model.setDocument(
    null,
    'script',
    {
      ...script,
      groups: [{ id: 'ga7', kind: 'animals', label }],
      units: [...script.units, deer('u3', 'ga7'), deer('u4')],
      folders: ruled
        ? [
            {
              id: 'f1',
              rules: [
                {
                  id: 'r1',
                  active: true,
                  require: 'all',
                  conditions: [{ kind: 'groupGone', group: 'ga7' }],
                  actions: [],
                },
              ],
            },
          ]
        : script.folders,
    },
    ['units'],
  );
  return model.main;
}

/** The fixture's headquarters: house `hq` at any level. */
const HEADQUARTERS_HOUSE = 'hq';
const isHeadquarters = ({ houseType }: { readonly houseType: string }) => houseType === HEADQUARTERS_HOUSE;

const erased: ErasedObjects = { nodes: new Set([2]), shoals: new Set(), units: new Set(['u3', 'u4']) };

describe('the question before erasing animals of a group', () => {
  it('names each group with how many marked it holds, and erases only those outside groups when asked', async () => {
    const words = await loadEditorMessages('pol');
    const calls: { animals: string[]; count: number }[] = [];
    let closed = 0;
    askAboutGroups({
      words,
      scope: scopeWithHerd(),
      language: 'pol',
      objects: erased,
      action: 'remove',
      isHeadquarters,
      count: 3,
      scale: 1,
      confirmed: (what, count) => calls.push({ animals: [...what.units], count }),
      closed: () => {
        closed++;
      },
    });
    const dialog = document.querySelector('dialog');
    expect(dialog?.querySelector('li')?.textContent).toBe(
      'Grupa „Stado króla”: 1 z 1, żadna reguła jej nie używa',
    );
    // No rule names the group, so nothing says one does.
    expect(dialog?.textContent).not.toContain('Reguły wskazują te grupy.');
    const outside = [...(dialog?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Tylko te spoza grup',
    );
    outside?.click();
    expect([calls, closed]).toEqual([[{ animals: ['u4'], count: 2 }], 1]);
  });

  it('shows a group label that hides a character with a visible mark', async () => {
    const words = await loadEditorMessages('pol');
    askAboutGroups({
      words,
      scope: scopeWithHerd(false, '\u202eStado'),
      language: 'pol',
      objects: erased,
      action: 'remove',
      isHeadquarters,
      count: 3,
      scale: 1,
      confirmed: () => {},
      closed: () => {},
    });
    expect(document.querySelector('dialog li')?.textContent).toBe(
      'Grupa „\ufffdStado”: 1 z 1, żadna reguła jej nie używa',
    );
  });

  it('says when the stroke leaves a group a rule names without members', async () => {
    const words = await loadEditorMessages('pol');
    askAboutGroups({
      words,
      scope: scopeWithHerd(true),
      language: 'pol',
      objects: erased,
      action: 'remove',
      isHeadquarters,
      count: 3,
      scale: 1,
      confirmed: () => {},
      closed: () => {},
    });
    const dialog = document.querySelector('dialog');
    expect(dialog?.querySelector('li')?.textContent).toBe(
      'Grupa „Stado króla”: 1 z 1, używa jej 1 reguła; grupa zostanie pusta, choć reguły ją wskazują',
    );
    expect(dialog?.textContent).toContain('Reguły wskazują te grupy.');
  });

  it('erases at once what holds no animal of a group', async () => {
    const words = await loadEditorMessages('pol');
    const calls: number[] = [];
    askAboutGroups({
      words,
      scope: openMapModel(openedFixture().map).main,
      language: 'pol',
      objects: { ...erased, units: new Set() },
      action: 'remove',
      isHeadquarters,
      count: 1,
      scale: 1,
      confirmed: (_what, count) => calls.push(count),
      closed: () => {},
    });
    expect([calls, document.querySelector('dialog')]).toEqual([[1], null]);
  });

  it("asks before taking a building others live in and its group's offers, naming the losses with counts", async () => {
    const words = await loadEditorMessages('pol');
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const offer = { give: { good: 'wood', amount: 1 }, take: { good: 'iron', amount: 1 } };
    model.setDocument(
      null,
      'script',
      {
        ...script,
        groups: [{ id: 'gb3', kind: 'buildings', trades: [offer, offer] }],
        units: [
          ...script.units.map((unit) => (unit.kind === 'person' ? { ...unit, home: 'u9' as const } : unit)),
          {
            id: 'u9',
            kind: 'building',
            hx: 6,
            hy: 6,
            seat: 0,
            houseType: 'home',
            set: 'viking',
            group: 'gb3',
          },
        ],
      },
      ['units'],
    );
    const calls: string[][] = [];
    askAboutGroups({
      words,
      scope: model.main,
      language: 'pol',
      objects: { nodes: new Set(), shoals: new Set(), units: new Set(['u9']) },
      action: 'remove',
      isHeadquarters,
      count: 1,
      scale: 1,
      confirmed: (what) => calls.push([...what.units]),
      closed: () => {},
    });
    const dialog = document.querySelector('dialog');
    expect([...(dialog?.querySelectorAll('li') ?? [])].map((line) => line.textContent)).toEqual([
      'Grupa 3: 1 z 1, żadna reguła jej nie używa',
      'znikają 2 powiązania innych jednostek z nimi: dom, praca, rodzina albo załoga',
      'znikają 2 oferty handlowe grup, które zostają bez budynku',
    ]);
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Usuń wszystkie')
      ?.click();
    expect(calls).toEqual([['u9']]);
  });

  it('asks before moving animals of a group, which keep their group entry, with the move’s own words', async () => {
    const words = await loadEditorMessages('pol');
    const calls: string[][] = [];
    askAboutGroups({
      words,
      scope: scopeWithHerd(true),
      language: 'pol',
      objects: erased,
      count: 3,
      action: 'move',
      isHeadquarters,
      scale: 1,
      confirmed: (what) => calls.push([...what.units]),
      closed: () => {},
    });
    const dialog = document.querySelector('dialog');
    expect(
      dialog?.querySelector('h2, h3, .editor-dialog__title')?.textContent ?? dialog?.textContent,
    ).toContain('Przenieść obiekty z grup?');
    // A moved member stays in its group, which is not left empty.
    expect(dialog?.querySelector('li')?.textContent).toBe('Grupa „Stado króla”: 1 z 1, używa jej 1 reguła');
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Przenieś wszystkie')
      ?.click();
    expect(calls).toEqual([[...erased.units]]);
  });
});

describe('the question before removing a headquarters', () => {
  /** The fixture with a headquarters of player 0 holding 8 goods, and a home of player 0. */
  function scopeWithStart() {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const building = (id: `u${number}`, house: string) =>
      ({ id, kind: 'building', hx: 6, hy: 6, seat: 0, houseType: house, set: 'viking' }) as const;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units,
          {
            ...building('u8', HEADQUARTERS_HOUSE),
            stock: [
              { good: 'wood', amount: 5 },
              { good: 'stone', amount: 3 },
            ],
          },
          building('u9', 'home'),
        ],
      },
      ['units'],
    );
    return model.main;
  }
  const removing = (units: readonly `u${number}`[]) => ({
    nodes: new Set<number>(),
    shoals: new Set<number>(),
    units: new Set(units),
  });

  it('names the player left without a start and its goods, and cancel removes nothing', async () => {
    const words = await loadEditorMessages('pol');
    const calls: string[][] = [];
    let closed = 0;
    askAboutGroups({
      words,
      scope: scopeWithStart(),
      language: 'pol',
      objects: removing(['u8', 'u9']),
      action: 'remove',
      isHeadquarters,
      count: 2,
      scale: 1,
      confirmed: (what) => calls.push([...what.units]),
      closed: () => {
        closed++;
      },
    });
    const dialog = document.querySelector('dialog');
    expect(dialog?.textContent).toContain('Usunąć kwaterę główną?');
    expect([...(dialog?.querySelectorAll('li') ?? [])].map((line) => line.textContent)).toEqual([
      'gracz 0 (niebieski) zostaje bez kwatery głównej, więc bez startu: w potyczce zaczyna bez żadnego budynku; znika z nią 8 towarów z magazynu',
    ]);
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Anuluj')
      ?.click();
    expect([calls, closed]).toEqual([[], 1]);
  });

  it('says no start is lost where a placement replaces the headquarters with its seat’s own, only its store', async () => {
    const words = await loadEditorMessages('pol');
    const calls: string[][] = [];
    askAboutGroups({
      words,
      scope: scopeWithStart(),
      language: 'pol',
      objects: removing(['u8']),
      action: 'remove',
      whole: true,
      keeps: new Set([0]),
      isHeadquarters,
      count: 1,
      scale: 1,
      confirmed: (what) => calls.push([...what.units]),
      closed: () => {},
    });
    const dialog = document.querySelector('dialog');
    expect(dialog?.textContent).toContain('Zastąpić kwaterę główną razem z magazynem?');
    expect([...(dialog?.querySelectorAll('li') ?? [])].map((line) => line.textContent)).toEqual([
      'gracz 0 (niebieski): z magazynu kwatery głównej, którą zastępujesz, znika 8 towarów',
    ]);
    [...(dialog?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === 'Usuń wszystkie')
      ?.click();
    expect(calls).toEqual([['u8']]);
  });

  it('removes another building at once, and never asks about a moved headquarters', async () => {
    const words = await loadEditorMessages('pol');
    const calls: string[][] = [];
    for (const [units, action] of [
      [['u9'], 'remove'],
      [['u8'], 'move'],
    ] as const) {
      askAboutGroups({
        words,
        scope: scopeWithStart(),
        language: 'pol',
        objects: removing(units),
        action,
        isHeadquarters,
        count: 1,
        scale: 1,
        confirmed: (what) => calls.push([...what.units]),
        closed: () => {},
      });
    }
    expect([calls, document.querySelector('dialog')]).toEqual([[['u9'], ['u8']], null]);
  });
});
