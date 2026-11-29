// @vitest-environment jsdom

import {
  type Page,
  type ScriptDocument,
  ScriptDocument as ScriptSchema,
} from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import {
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

/** The fixture with a second people group „Fala” holding person `u3`, and an animal group sharing the
 *  buildings group's number. */
function grouped(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    groups: [
      ...base.groups,
      { id: 'g3', kind: 'people', number: 201, label: 'Fala' },
      { id: 'g4', kind: 'animals', number: 300 },
    ],
    units: base.units.map((unit) => (unit.id === 'u3' ? { ...unit, group: 'g3' } : unit)),
  });
}

function showTab(name: string): void {
  const tab = [...document.querySelectorAll('.on-tab')].find((each) => each.textContent?.startsWith(name));
  if (tab === undefined) throw new Error(`no tab ${name}`);
  click(tab);
}

async function openTab(script: ScriptDocument = grouped()) {
  const opened = await openRulesStage(script);
  showTab('Grupy');
  return opened;
}

const visibleRows = () => [...document.querySelectorAll('.editor-things:not([hidden]) .editor-things__row')];
const rows = () => visibleRows().map((row) => [...row.children].map((part) => part.textContent));
const row = (name: string) => {
  const found = visibleRows().find((each) => each.querySelector('b')?.textContent === name);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found as HTMLButtonElement;
};
const form = () => {
  const found = document.querySelector<HTMLElement>('.editor-thing-detail:not([hidden]) > .editor-group');
  if (found === null) throw new Error('no group form shown');
  return found;
};
const nameField = () => form().querySelector<HTMLInputElement>('.editor-thing__name') as HTMLInputElement;
const formButton = (name: string) => {
  const found = [...form().querySelectorAll('button')].find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
};
const dialogButton = (name: string) => {
  const found = [...document.querySelectorAll('dialog[open] button')].find(
    (node) => node.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no dialog button ${name}`);
  return found;
};
/** „Dodaj” of the `at`-th list of the tab. */
const addButton = (at: number) =>
  document.querySelectorAll('.editor-things:not([hidden]) .editor-things__tools .on-button')[at] as Element;
const groupOf = (script: ScriptDocument, unit: string) => {
  const found = script.units.find((each) => each.id === unit);
  return found !== undefined && 'group' in found ? found.group : undefined;
};

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Grupy tab', () => {
  it('lists the groups by kind with how many the map places in each and the rules that use them', async () => {
    const { map } = await openTab();
    expect(rows()).toEqual([
      ['Bjarni', 'na mapie: 1', '2 reguły'],
      ['Fala', 'na mapie: 1', 'bez reguł'],
      ['grupa nr 300', 'na mapie: 1', 'bez reguł'],
      // A group no rule names is only empty.
      ['grupa nr 300', 'pusta na starcie', 'bez reguł'],
    ]);
    expect(form().querySelector('.editor-group__members')?.textContent).toBe('Na mapie: 1 osoba.');
    expect(map.marks()?.members).toEqual([
      { hx: 2, hy: 2, round: true, colour: 0, label: 'Bjarni', lit: true },
    ]);
    expect(form().textContent).toContain('Używa jej też plan komputera: gracz 1 (czerwony).');
    click(visibleRows()[3] as Element);
    expect(form().querySelector('.editor-thing__warning')?.textContent).toBe(
      'Nr 300 nosi też grupa nr 300: gra ich nie rozróżni.',
    );
    expect(form().querySelector('.editor-group__advanced')?.textContent).toContain(
      'Gra zna tę grupę jako nr 300.',
    );
  });

  it('adds a group at once under a free name, its name selected, as one undo step', async () => {
    const { model, history, stage } = await openTab();
    click(addButton(2));
    expect(model.main.script.groups.at(-1)).toEqual({
      id: 'g5',
      kind: 'vehicles',
      number: 1,
      label: 'Grupa 1',
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newGroup');
    expect([document.activeElement, nameField().value]).toEqual([nameField(), 'Grupa 1']);
    history.undo();
    stage.travelled();
    expect(rows()).toHaveLength(4);
    history.redo();
    stage.travelled();
    expect([document.activeElement, nameField().value]).toEqual([nameField(), 'Grupa 1']);
  });

  it('renames a group, refusing a name another group of its kind has', async () => {
    const { model, history } = await openTab();
    click(row('Fala'));
    nameField().value = 'Bjarni';
    key(nameField(), { key: 'Enter' });
    expect([nameField().value, model.main.script.groups[2]?.label]).toEqual(['Fala', 'Fala']);
    nameField().value = 'Straż';
    key(nameField(), { key: 'Enter' });
    expect(model.main.script.groups[2]?.label).toBe('Straż');
    expect(history.nextUndo?.name.key).toBe('rules.steps.groupLabel');
  });

  it('picks members on the map until Esc, each click one step, saying which group a member left', async () => {
    const { model, history, map, toasts, stage } = await openTab();
    click(formButton('Wskaż na mapie, kto należy do grupy'));
    expect(map.armed()?.end).toBe('Zakończ');
    map.click(6, 6);
    expect(groupOf(model.main.script, 'u3')).toBe('g1');
    expect(toasts.at(-1)).toBe('Przeniesiono z grupy „Fala”.');
    expect(history.nextUndo?.name.key).toBe('rules.steps.joinGroup');
    expect(map.armed()).not.toBeNull();
    expect(map.marks()?.members.map((member) => [member.hx, member.hy, member.lit])).toEqual([
      [2, 2, true],
      [6, 6, true],
    ]);
    map.click(2, 2);
    expect(groupOf(model.main.script, 'u1')).toBeUndefined();
    expect(toasts.at(-1)).toBe('Usunięto z grupy „Bjarni”.');
    map.click(4, 4);
    expect(toasts.at(-1)).toBe('Tu nie stoi nic, co ta grupa może objąć.');
    map.cancel();
    expect(document.activeElement).toBe(formButton('Wskaż na mapie, kto należy do grupy'));
    // An undo of a member change opens the group on „Wskaż na mapie”.
    click(row('Fala'));
    history.undo();
    stage.travelled();
    expect([nameField().value, document.activeElement]).toEqual([
      'Bjarni',
      formButton('Wskaż na mapie, kto należy do grupy'),
    ]);
  });

  it('takes everyone out of a group in one step', async () => {
    const { model, history, toasts } = await openTab();
    click(formButton('Usuń wszystkich z grupy'));
    expect(groupOf(model.main.script, 'u1')).toBeUndefined();
    expect(history.nextUndo?.name.key).toBe('rules.steps.emptyGroup');
    expect(toasts.at(-1)).toBe('Grupa „Bjarni” nie ma już nikogo na mapie.');
    expect(form().querySelector('.editor-group__members')?.textContent).toBe(
      'Na mapie nikt nie należy do tej grupy. Zapełnią ją reguły.',
    );
  });

  it('asks before deleting a group rules, members and map views use, emptying their fields and taking the views in one step', async () => {
    const { model, history } = await openTab();
    const { briefing } = model.main;
    const page = {
      id: 'pg9',
      label: 'Widoki',
      layout: [{ kind: 'view', shows: { kind: 'human', group: 'g1' } }],
    } satisfies Page;
    model.setDocument(
      null,
      'briefing',
      { ...briefing, pages: [...briefing.pages, structuredClone(page)] },
      [],
    );
    const viewsOf = () => model.main.briefing.pages.find((each) => each.id === 'pg9');
    click(form().querySelector('.editor-thing__head .on-button') as Element);
    const dialog = document.querySelector('dialog[open]');
    expect(dialog?.querySelector('h2')?.textContent).toBe('Usunąć grupę „Bjarni”?');
    expect(dialog?.textContent).toContain('Na mapie 1 członek grupy zostanie bez grupy.');
    expect(dialog?.textContent).toContain('1 widok mapy w odprawach pokazuje tę grupę: zniknie razem z nią.');
    click(dialogButton('Usuń grupę'));
    expect(viewsOf()).toEqual({ ...page, layout: [] });
    expect(model.main.script.groups.map((group) => group.id)).toEqual(['g2', 'g3', 'g4']);
    expect(groupOf(model.main.script, 'u1')).toBeUndefined();
    expect(rulesOf(model).find((rule) => rule.id === 'r3')?.actions[0]).toEqual({
      op: 'SendHuman',
      people: null,
      point: 'p1',
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.deleteGroup');
    history.undo();
    expect(viewsOf()).toEqual(page);
  });

  it('draws a window of a long list, opens hostile groups and refuses a new one once the ids ran out', async () => {
    const base = grouped();
    const many = Array.from({ length: 30_000 }, (_, n) => ({
      id: `g${100 + n}` as const,
      kind: 'people' as const,
      number: 1000 + n,
      label: `Oddział ${n + 1}`,
    }));
    const members = Array.from({ length: 20_000 }, (_, n) => ({
      id: `u${100 + n}` as const,
      kind: 'person' as const,
      hx: n % 6,
      hy: n % 4,
      seat: 0,
      tribe: 'viking',
      job: 'carrier',
      group: 'g999999999' as const,
    }));
    const { toasts } = await openTab({
      ...base,
      groups: [
        { id: 'g999999999', kind: 'people', number: 2 ** 31 - 1, label: '__proto__' },
        ...base.groups,
        ...many,
      ],
      units: [...base.units, ...members],
    });
    expect(visibleRows().length).toBeLessThan(60);
    // The groups stand by number, the largest last; the search finds it at once.
    const search = document.querySelector<HTMLInputElement>(
      '.editor-things:not([hidden]) input[type="search"]',
    );
    if (search === null) throw new Error('no search');
    search.value = '__proto__';
    search.dispatchEvent(new Event('input'));
    click(visibleRows()[0] as Element);
    expect(form().querySelector('.editor-group__members')?.textContent).toBe('Na mapie: 20000 osób.');
    click(addButton(0));
    expect(toasts).toEqual([]);
    expect(
      document.querySelector('.editor-things:not([hidden]) .editor-fieldnote:not([hidden])')?.textContent,
    ).toBe('Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.');
  });

  it('opens a group from the opened rule: its „Używa:” link and its slot', async () => {
    await openRulesStage(grouped());
    click(ruleRow(3));
    const link = [...document.querySelectorAll('.editor-rule__links .editor-link')].find(
      (each) => each.textContent === 'grupa „Bjarni”',
    );
    click(link as Element);
    expect([nameField().value, document.activeElement]).toEqual(['Bjarni', nameField()]);
    showTab('Reguły');
    const slot = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
      (each) => each.dataset.focus === 'actions:0:slot:people',
    );
    click(slot as Element);
    const open = [...document.querySelectorAll('button')].find(
      (each) => each.textContent === 'Pokaż w zakładce Grupy',
    );
    click(open as Element);
    expect([nameField().value, document.activeElement]).toEqual(['Bjarni', nameField()]);
  });

  it('opens a group or an add-on another stage leads to', async () => {
    const { stage } = await openRulesStage(grouped());
    stage.openGroup('g3');
    expect([nameField().value, document.activeElement]).toEqual(['Fala', nameField()]);
    stage.openAddon('gearSchedule');
    const form = document.querySelector('.editor-addons__detail .editor-addon:not([hidden])');
    expect([form?.querySelector('.editor-addon__title')?.textContent, document.activeElement]).toEqual([
      'Dostawy uzbrojenia w czasie',
      form,
    ]);
  });

  it('goes on picking for the same group through undo and redo, and ends on an older step', async () => {
    const { model, history, map, toasts, stage } = await openTab();
    click(row('Fala'));
    nameField().value = 'Straż';
    key(nameField(), { key: 'Enter' });
    click(formButton('Wskaż na mapie, kto należy do grupy'));
    map.click(2, 2);
    expect(toasts.at(-1)).toBe('Przeniesiono z grupy „Bjarni”.');
    map.click(4, 4);
    map.click(2, 2);
    expect(groupOf(model.main.script, 'u1')).toBeUndefined();
    history.undo();
    stage.travelled();
    expect([map.armed() !== null, nameField().value, groupOf(model.main.script, 'u1')]).toEqual([
      true,
      'Straż',
      'g3',
    ]);
    history.undo();
    stage.travelled();
    expect([map.armed() !== null, nameField().value, groupOf(model.main.script, 'u1')]).toEqual([
      true,
      'Straż',
      'g1',
    ]);
    history.redo();
    stage.travelled();
    expect([map.armed() !== null, nameField().value]).toEqual([true, 'Straż']);
    history.undo();
    history.undo();
    stage.travelled();
    // The rename came before the pick: the pick ends, on the group it picked for.
    expect([map.armed(), nameField().value]).toEqual([null, 'Fala']);
  });

  it('adds a member with a toast, and leaves a member change made from a rule to the rule', async () => {
    const { history, map, toasts, stage } = await openRulesStage(grouped());
    showTab('Grupy');
    click(formButton('Wskaż na mapie, kto należy do grupy'));
    map.click(6, 6);
    map.click(6, 6);
    map.click(6, 6);
    expect(toasts.slice(-3)).toEqual([
      'Przeniesiono z grupy „Fala”.',
      'Usunięto z grupy „Bjarni”.',
      'Dodano do grupy „Bjarni”.',
    ]);
    map.cancel();
    showTab('Reguły');
    click(ruleRow(3));
    const slot = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
      (each) => each.dataset.focus === 'actions:0:slot:people',
    );
    click(slot as Element);
    click(
      [...document.querySelectorAll('button')].find(
        (each) => each.textContent === 'Wskaż na mapie, kto należy do grupy',
      ) as Element,
    );
    map.click(6, 6);
    map.cancel();
    history.undo();
    stage.travelled();
    // Made from the rule's slot: the undo stays on the rule.
    expect(document.querySelector('.editor-things:not([hidden])')).toBeNull();
    history.undo();
    stage.travelled();
    expect(nameField().value).toBe('Bjarni');
  });

  it('gives the keyboard to the row the author chose while a pick was armed', async () => {
    const { map } = await openTab();
    click(formButton('Wskaż na mapie, kto należy do grupy'));
    const other = row('Fala');
    other.focus();
    click(other);
    expect([map.armed(), (document.activeElement as HTMLElement).dataset.id]).toEqual([null, 'g3']);
  });

  it('keeps the name of a group on one member as members come and go', async () => {
    const { map } = await openTab();
    click(formButton('Wskaż na mapie, kto należy do grupy'));
    const labelled = () => map.marks()?.members.find((member) => member.label !== null);
    map.click(6, 6);
    expect([labelled()?.hx, labelled()?.hy]).toEqual([2, 2]);
    map.click(2, 2);
    map.click(2, 2);
    // u1 joined again before u3 in placement order, yet the name stays on u3.
    expect([labelled()?.hx, labelled()?.hy]).toEqual([6, 6]);
  });
});
