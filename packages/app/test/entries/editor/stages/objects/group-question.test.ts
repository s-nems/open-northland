// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import type { ErasedObjects } from '@open-northland/editor/objects';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { askAboutGroups } from '../../../../../src/entries/editor/stages/objects/group-question.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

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
function scopeWithHerd(ruled = false) {
  const model = openMapModel(openedFixture().map);
  const { script } = model.main;
  const deer = (id: `u${number}`, group?: `g${number}`) =>
    ({
      id,
      kind: 'animal',
      hx: 4,
      hy: 1,
      seat: 'wild',
      species: 'deers',
      ...(group ? { group } : {}),
    }) as const;
  model.setDocument(
    null,
    'script',
    {
      ...script,
      groups: [{ id: 'g1', kind: 'animals', number: 7, label: 'Stado króla' }],
      units: [...script.units, deer('u3', 'g1'), deer('u4')],
      folders: ruled
        ? [
            {
              id: 'f1',
              rules: [
                {
                  id: 'r1',
                  active: true,
                  visible: false,
                  require: 'all',
                  conditions: [{ op: 'AnimalsDied', animals: 'g1' }],
                  actions: [],
                  unparsed: [],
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

const erased: ErasedObjects = { nodes: new Set([2]), shoals: new Set(), units: new Set(['u3', 'u4']) };

describe('the question before erasing animals of a group', () => {
  it('names each group with how many marked it holds, and erases only those outside groups when asked', async () => {
    const words = await loadEditorMessages('pol');
    const calls: { animals: string[]; count: number }[] = [];
    let closed = 0;
    askAboutGroups({
      words,
      scope: scopeWithHerd(),
      objects: erased,
      action: 'remove',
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

  it('says when the stroke leaves a group a rule names without members', async () => {
    const words = await loadEditorMessages('pol');
    askAboutGroups({
      words,
      scope: scopeWithHerd(true),
      objects: erased,
      action: 'remove',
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
      objects: { ...erased, units: new Set() },
      action: 'remove',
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
    const offer = { give: 'wood', giveAmount: 1, take: 'iron', takeAmount: 1 };
    model.setDocument(
      null,
      'script',
      {
        ...script,
        groups: [{ id: 'g2', kind: 'buildings', number: 3, trades: [offer, offer] }],
        units: [
          ...script.units.map((unit) =>
            unit.kind === 'person' ? { ...unit, attachedTo: ['u9' as const] } : unit,
          ),
          { id: 'u9', kind: 'building', hx: 6, hy: 6, seat: 0, house: 'home', level: 0, group: 'g2' },
        ],
      },
      ['units'],
    );
    const calls: string[][] = [];
    askAboutGroups({
      words,
      scope: model.main,
      objects: { nodes: new Set(), shoals: new Set(), units: new Set(['u9']) },
      action: 'remove',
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
      objects: erased,
      count: 3,
      action: 'move',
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
