// @vitest-environment jsdom

import type { EquipCategory } from '@open-northland/data';
import { identityOffers } from '@open-northland/editor/objects';
import type { ActionLine } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEOPLE, PEOPLE_TABLE } from '../../../../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import type { ContentChoices } from '../../../../../src/editor/reading/choices.js';
import type { EquipmentContent } from '../../../../../src/editor/stages/objects/owned/equipment.js';
import type { NamedSlug } from '../../../../../src/editor/units/choices.js';
import { lineOptions, pickOption } from '../../../support/line-options.js';
import {
  buttonNamed,
  click,
  NO_CHOICES,
  openRulesStage,
  pickChoice,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const SOLDIER = { profession: 'soldier', weapon: 'sword_short' } as const;
const tribe = (slug: string, name: string) => ({ slug, name });
const CHOICES: ContentChoices = {
  ...NO_CHOICES,
  tribes: [tribe('viking', 'Wikingowie'), tribe('frank', 'Frankowie')],
  offersOf: (tribe) => identityOffers(PEOPLE_TABLE, PEOPLE, tribe, []),
  monsters: PEOPLE_TABLE.monsters,
  equipSlot: (good) => SLOTS[good],
};
const SLOTS: Readonly<Record<string, EquipCategory>> = { armor_chain: 'armor', mead: 'misc', amulet: 'misc' };
/** What a soldier may hold: mail, and mead or an amulet in a carried place. */
const SOLDIER_GOODS: Partial<Record<EquipCategory, readonly NamedSlug[]>> = {
  armor: [{ slug: 'armor_chain', name: 'kolczuga' }],
  misc: [
    { slug: 'mead', name: 'miód pitny' },
    { slug: 'amulet', name: 'amulet' },
  ],
};
const EQUIPMENT: EquipmentContent = {
  choices: {
    equipment: {
      held: (holder, slot) => (holder.startsWith('soldier') ? (SOLDIER_GOODS[slot] ?? []) : []),
      holds: (holder) => holder.startsWith('soldier'),
      wearer: (holder) => (holder.startsWith('soldier') ? 'fighter' : 'civilian'),
      classWeapon: () => undefined,
    },
    name: (_kind, slug) => slug,
  },
  goodIcons: () => {},
};

const spawn = (into: string, count = 1): ActionLine =>
  ({
    kind: 'spawnPeople',
    seat: 0,
    figure: SOLDIER,
    point: 'p1',
    into,
    behavior: [],
    count,
  }) as ActionLine;

/** The fixture with the first rule giving one soldier of no group, then ten soldiers of group `g1`,
 *  in which person u1 stands on the map, and mead for that group. */
function soldiers() {
  const script = rulesScript();
  const [start, end] = script.folders;
  const [r1, ...rest] = start?.rules ?? [];
  if (start === undefined || end === undefined || r1 === undefined) throw new Error('no rule');
  const actions: ActionLine[] = [
    ...r1.actions,
    spawn('none'),
    spawn('gp200', 10),
    { kind: 'equipPeople', people: 'gp200', good: 'mead' },
  ];
  return { ...script, folders: [{ ...start, rules: [{ ...r1, actions }, ...rest] }, end] };
}

const control = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-focus]')].find(
    (node) => node.dataset.focus === name,
  );
const menu = () => document.querySelector<HTMLElement>('.editor-slot-menu:not([hidden])');

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the people a rule gives', () => {
  it("lists who a line gives by people, the seat's own first, then the monsters, and finds them all", async () => {
    await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    click(ruleRow(1));
    click(control('actions:3:slot:figure') as HTMLButtonElement);
    const headings = () =>
      [...(menu()?.querySelectorAll('.editor-choices__section') ?? [])].map((h) => h.textContent);
    expect(headings()).toEqual(['Lud gracza (viking)', 'Frankowie', 'Potwory']);
    const search = menu()?.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null || search === undefined) throw new Error('no search');
    search.value = 'bow_long';
    search.dispatchEvent(new Event('input'));
    expect(headings()).toEqual(['Lud gracza (viking)', 'Frankowie']);
  });

  it("writes who a line gives whole: another people named, the seat's own left out, as one step each", async () => {
    const { model, history } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    click(ruleRow(1));
    const figure = () => rulesOf(model)[0]?.actions[3];
    const pick = (section: string, label: string) => {
      click(control('actions:3:slot:figure') as HTMLButtonElement);
      const items = [...(menu()?.querySelectorAll('li') ?? [])];
      const from = items.findIndex((item) => item.textContent === section);
      const entry = items.slice(from).find((item) => item.textContent === label);
      if (entry === undefined) throw new Error(`no ${label} under ${section}`);
      click(entry.querySelector('button') as HTMLButtonElement);
    };
    pick('Frankowie', 'soldier_bow_long');
    expect(figure()).toMatchObject({ figure: { tribe: 'frank', profession: 'soldier', weapon: 'bow_long' } });
    expect(control('actions:3:slot:figure')?.textContent).toBe('soldier_bow_long (frank)');
    pick('Lud gracza (viking)', 'soldier_bow_long');
    expect(figure()).toMatchObject({ figure: { profession: 'soldier', weapon: 'bow_long' } });
    expect(figure()).not.toHaveProperty('figure.tribe');
    pick('Potwory', 'weresnake');
    expect(figure()).toMatchObject({ figure: { species: 'weresnake' } });
    history.undo();
    expect(figure()).toMatchObject({ figure: { profession: 'soldier', weapon: 'bow_long' } });
    // The list marks what the line holds, a figure of the same parts.
    click(control('actions:3:slot:figure') as HTMLButtonElement);
    expect(menu()?.querySelector('[aria-pressed="true"]')?.textContent).toBe('soldier_bow_long');
  });

  it('equips the people from the line, one step a pick, giving a line of no group a group of its own', async () => {
    const { model, history } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    const before = model.main.script;
    click(ruleRow(1));
    // A child holds nothing, so only the soldiers' lines offer the part.
    pickOption('actions:3', 'wyposażenie');
    expect(menu()?.textContent).toContain('do nowej grupy „Posiłki 1”');
    pickChoice('unit.equipment.armor', 'kolczuga', menu() ?? document);
    // The popover stays with the author, on the line as drawn now.
    pickChoice('unit.equipment.0', 'miód pitny', menu() ?? document);
    const [, , , given, ...rest] = rulesOf(model)[0]?.actions ?? [];
    const group = model.main.script.groups.find((each) => each.label === 'Posiłki 1')?.id;
    expect([given, ...rest.slice(0, 2)]).toEqual([
      spawn(group ?? ''),
      { kind: 'equipPeople', people: group, good: 'armor_chain' },
      { kind: 'equipPeople', people: group, good: 'mead' },
    ]);
    expect(control('actions:3:slot:equipment')?.textContent).toBe('armor_chain, mead');
    expect(history.nextUndo?.name.key).toBe('rules.steps.equipment');
    history.undo();
    history.undo();
    expect(model.main.script).toBe(before);
  });

  it("keeps a shared group's equip lines apart and offers the line a group of its own instead", async () => {
    const { model } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    click(ruleRow(1));
    // Person u1 stands in gp200, so its mead is a line of its own and the part offers no goods.
    expect(control('actions:4:slot:equipment')).toBeUndefined();
    expect(control('actions:5:remove')).toBeDefined();
    pickOption('actions:4', 'wyposażenie');
    expect(menu()?.textContent).toContain('Do grupy „Bjarni” trafiają też inni ludzie');
    expect(menu()?.querySelector('[data-key="unit.equipment.armor"]')).toBeNull();
    click(buttonNamed('Osobna grupa'));
    const group = model.main.script.groups.at(-1);
    expect(group?.label).toBe('Posiłki 1');
    expect(rulesOf(model)[0]?.actions.slice(4)).toEqual([
      spawn(group?.id ?? '', 10),
      { kind: 'equipPeople', people: 'gp200', good: 'mead' },
    ]);
  });

  it('shows no equipment on a map that says it is a converted original, and says why', async () => {
    const { model } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    model.setMeta({ ...model.meta, origin: { kind: 'original' } }, ['rules']);
    click(ruleRow(1));
    expect(control('actions:3:options') === undefined ? [] : lineOptions('actions:3')).not.toContainEqual(
      expect.stringMatching(/^wyposażenie:/),
    );
    const marks = [...document.querySelectorAll('.editor-rule__mark[role="note"]')];
    expect(marks.map((mark) => [mark.textContent, mark.getAttribute('aria-label')])).toContainEqual([
      'bez wyposażenia',
      'Bez wyposażenia: to przekonwertowana oryginalna mapa, a gra odrzuca na niej nasze wiersze, takie jak „wyposaż grupę”.',
    ]);
  });
});
