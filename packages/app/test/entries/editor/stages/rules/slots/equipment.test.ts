// @vitest-environment jsdom

import type { EquipCategory } from '@open-northland/data';
import type { ActionLine } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import type { EquipmentContent } from '../../../../../../src/entries/editor/stages/objects/owned/equipment.js';
import type { NamedSlug } from '../../../../../../src/entries/editor/stages/players/choices.js';
import type { ContentChoices } from '../../../../../../src/entries/editor/stages/rules/addons/choices.js';
import {
  buttonNamed,
  click,
  NO_CHOICES,
  openRulesStage,
  pickChoice,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

const SOLDIER = 'soldier_sword_short';
const job = (slug: string, name: string) => ({ slug, name });
const CHOICES: ContentChoices = {
  ...NO_CHOICES,
  peopleJobs: [
    {
      section: 'soldiers',
      jobs: [job(SOLDIER, 'Miecznik'), job('soldier_bow_short', 'Łucznik'), job('soldier_spear', 'Włócznik')],
    },
    { section: 'civilians', jobs: [job('farmer', 'Rolnik'), job('smith', 'Kowal'), job('woman', 'Kobieta')] },
    {
      section: 'others',
      jobs: [
        job('child_male', 'Chłopiec'),
        job('hero_sword_bjarni', 'Bjarni'),
        job('vehicle_handcart', 'Wóz'),
      ],
    },
  ],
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

const spawn = (people: string): ActionLine =>
  ({
    kind: 'spawnPerson',
    seat: 0,
    tribe: 'viking',
    job: SOLDIER,
    point: 'p1',
    people,
    behavior: [],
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
    { ...spawn('g1'), kind: 'spawnPeople', count: 10 } as ActionLine,
    { kind: 'equipPeople', people: 'g1', good: 'mead' },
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
  it("lists a line's jobs under the soldiers, the civilians and trades, then the rest, and finds them all", async () => {
    await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    click(ruleRow(1));
    click(control('actions:3:slot:job') as HTMLButtonElement);
    const headings = () =>
      [...(menu()?.querySelectorAll('.editor-choices__section') ?? [])].map((h) => h.textContent);
    expect(headings()).toEqual(['Żołnierze', 'Cywile i zawody', 'Pozostali']);
    const search = menu()?.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null || search === undefined) throw new Error('no search');
    search.value = 'nik';
    search.dispatchEvent(new Event('input'));
    expect(headings()).toEqual(['Żołnierze', 'Cywile i zawody']);
  });

  it('equips the people from the line, one step a pick, giving a line of no group a group of its own', async () => {
    const { model, history } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    const before = model.main.script;
    click(ruleRow(1));
    // A child holds nothing, so only the soldiers' lines offer the part.
    click(control('actions:3:chip:equipment') as HTMLButtonElement);
    expect(menu()?.textContent).toContain('do nowej grupy „Posiłki 1”');
    pickChoice('unit.equipment.armor', 'kolczuga', menu() ?? document);
    // The popover stays with the author, on the line as drawn now.
    pickChoice('unit.equipment.0', 'miód pitny', menu() ?? document);
    const [, , , given, ...rest] = rulesOf(model)[0]?.actions ?? [];
    const group = model.main.script.groups.find((each) => each.label === 'Posiłki 1')?.id;
    expect([given, ...rest.slice(0, 2)]).toEqual([
      { ...spawn(group ?? ''), people: group },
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
    // Person u1 stands in g1, so its mead is a line of its own and the part offers no goods.
    expect(control('actions:4:slot:equipment')).toBeUndefined();
    expect(control('actions:5:remove')).toBeDefined();
    click(control('actions:4:chip:equipment') as HTMLButtonElement);
    expect(menu()?.textContent).toContain('Do grupy „Bjarni” trafiają też inni ludzie');
    expect(menu()?.querySelector('[data-key="unit.equipment.armor"]')).toBeNull();
    click(buttonNamed('Osobna grupa'));
    const group = model.main.script.groups.at(-1);
    expect(group?.label).toBe('Posiłki 1');
    expect(rulesOf(model)[0]?.actions.slice(4)).toEqual([
      { ...spawn(group?.id ?? ''), kind: 'spawnPeople', count: 10 },
      { kind: 'equipPeople', people: 'g1', good: 'mead' },
    ]);
  });

  it('shows no equipment on a map that says it is a converted original, and says why', async () => {
    const { model } = await openRulesStage(soldiers(), CHOICES, null, EQUIPMENT);
    model.setMeta({ ...model.meta, origin: { kind: 'original' } }, ['rules']);
    click(ruleRow(1));
    expect(control('actions:3:chip:equipment')).toBeUndefined();
    const marks = [...document.querySelectorAll('.editor-rule__mark[role="note"]')];
    expect(marks.map((mark) => [mark.textContent, mark.getAttribute('aria-label')])).toContainEqual([
      'bez wyposażenia',
      'Bez wyposażenia: to przekonwertowana oryginalna mapa, a gra odrzuca na niej nasze wiersze, takie jak „wyposaż grupę”.',
    ]);
  });
});
