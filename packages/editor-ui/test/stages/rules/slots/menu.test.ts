// @vitest-environment jsdom

import { NEUTRAL_TINT, UINT32_MAX } from '@open-northland/data';
import {
  CHEST_CONTENTS,
  maskNames,
  NEUTRAL_TINT_COLOUR,
  type Route,
  tintColour,
} from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { lineOptions, pickOption } from '../../../support/line-options.js';
import {
  buttonNamed,
  click,
  key,
  NO_CHOICES,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const control = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[data-focus]')].find(
    (node) => node.dataset.focus === name,
  );
  if (found === undefined) throw new Error(`no control ${name}`);
  return found;
};
const menu = () => document.querySelector<HTMLElement>('.editor-slot-menu:not([hidden])');
const entries = () =>
  [...(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry') ?? [])].map((entry) =>
    entry.textContent?.trim(),
  );
const entry = (label: string) => {
  const found = [...(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry') ?? [])].find(
    (each) => each.querySelector('span')?.textContent === label,
  );
  if (found === undefined) throw new Error(`no entry ${label}`);
  return found;
};
const typeInto = (input: HTMLInputElement | null | undefined, text: string) => {
  if (input === null || input === undefined) throw new Error('no field');
  input.value = text;
  input.dispatchEvent(new Event('input'));
  key(input, { key: 'Enter' });
};

/** The fixture's script with an action that spawns people, its tribe and group parts at rest. */
function spawning() {
  const script = rulesScript();
  const [start, end] = script.folders;
  if (start === undefined || end === undefined) throw new Error('no folders');
  const [r1, ...rest] = start.rules;
  if (r1 === undefined) throw new Error('no rule');
  const spawn = {
    kind: 'spawnPeople',
    seat: 0,
    figure: { profession: 'carrier' },
    point: 'p1',
    into: 'none',
    behavior: [] as never[],
    count: 4,
  } as const;
  const actions = [...r1.actions, spawn];
  return { ...script, folders: [{ ...start, rules: [{ ...r1, actions }, ...rest] }, end] };
}

/** The fixture's first rule with `actions` added to its own. */
function withActions(...added: readonly Record<string, unknown>[]) {
  const script = rulesScript();
  const [start, end] = script.folders;
  if (start === undefined || end === undefined) throw new Error('no folders');
  const [r1, ...rest] = start.rules;
  if (r1 === undefined) throw new Error('no rule');
  const actions = [...r1.actions, ...added] as typeof r1.actions;
  return { ...script, folders: [{ ...start, rules: [{ ...r1, actions }, ...rest] }, end] };
}

/** `script` with route `rt1` „Droga” beside its places. */
function withRoute(script = rulesScript()) {
  const route: Route = {
    id: 'rt1',
    kind: 'route',
    nodes: [
      { hx: 2, hy: 2 },
      { hx: 8, hy: 8 },
    ],
    label: 'Droga',
  };
  return { ...script, places: [...script.places, route] };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a slot of the opened rule', () => {
  it('lists the points by name, fills the empty one picked as one undo step and keeps the keyboard there', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(5));
    click(control('actions:2:slot:destination'));
    expect(entries()).toEqual(['Plaża10, 12']);
    click(entry('Plaża'));
    expect(menu()).toBeNull();
    expect(rulesOf(model)[4]?.actions[2]).toEqual({
      kind: 'sendGroup',
      group: 'untaggedPeople',
      destination: 'p1',
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.changeAction');
    expect(document.activeElement).toBe(control('actions:2:slot:destination'));
    // A filled slot is named by what it is, not only by what it holds.
    expect(control('actions:2:slot:destination').getAttribute('aria-label')).toBe('dokąd: „Plaża”');
  });

  it("offers a march's points and routes under their kinds, and draws a new route from the slot in one step", async () => {
    const { model, map, history } = await openRulesStage(withRoute());
    click(ruleRow(5));
    expect(control('actions:2:slot:destination').textContent).toBe('dokąd');
    click(control('actions:2:slot:destination'));
    expect(menu()?.querySelector('h3')?.textContent).toBe('Dokąd');
    expect(entries()).toEqual(['Plaża10, 12', 'Drogaod 2, 2 do 8, 8']);
    const headings = [...(menu()?.querySelectorAll('.editor-choices__section') ?? [])];
    expect(headings.map((heading) => heading.textContent)).toEqual(['Punkty', 'Trasy']);
    expect(buttonNamed('Wskaż na mapie nowy punkt')).toBeDefined();
    click(buttonNamed('Narysuj na mapie nową trasę'));
    expect(map.armed()?.purpose).toBe('Rysujesz trasę: klikaj kolejne punkty, dwuklik stawia ostatni');
    map.stroke({ col: 0, row: 0 });
    map.stroke({ col: 3, row: 0 });
    // Another rule opened while the route is drawn: the drawing is kept, in the slot it was drawn for.
    click(ruleRow(1));
    expect(map.armed()).toBeNull();
    expect(model.main.script.places.at(-1)).toMatchObject({ id: 'rt2', kind: 'route', label: 'Trasa 2' });
    expect(rulesOf(model)[4]?.actions[2]).toEqual({
      kind: 'sendGroup',
      group: 'untaggedPeople',
      destination: 'rt2',
    });
    history.undo();
    expect(model.main.script.places.map((place) => place.id)).not.toContain('rt2');
    expect(rulesOf(model)[4]?.actions[2]).toEqual({
      kind: 'sendGroup',
      group: 'untaggedPeople',
      destination: null,
    });
  });

  it('keeps a route drawn from a slot whose line moved meanwhile out of the line that came to its place', async () => {
    const empty = { kind: 'sendGroup', group: 'untaggedPeople', destination: null };
    const other = { kind: 'sendGroup', group: 'gp200', destination: 'p1' };
    const { model, map, toasts } = await openRulesStage(withActions(empty, other));
    click(ruleRow(1));
    click(control('actions:3:slot:destination'));
    click(buttonNamed('Narysuj na mapie nową trasę'));
    map.stroke({ col: 0, row: 0 });
    map.stroke({ col: 3, row: 0 });
    // The first line goes while the route is drawn: the drawn-for line now stands one higher.
    click(control('actions:0:remove'));
    expect(map.armed()).toBeNull();
    expect(model.main.script.places.at(-1)).toMatchObject({ kind: 'route', label: 'Trasa 1' });
    expect(rulesOf(model)[0]?.actions.slice(2)).toEqual([empty, other]);
    expect(toasts.at(-1)).toBe('Trasa „Trasa 1” została zapisana.');
  });

  it('offers a march peace wherever it goes, and what it does at the end and from which end only along a route', async () => {
    const { model, history, stage } = await openRulesStage(
      withRoute(withActions({ kind: 'sendGroup', group: 'gp200', destination: 'p1' })),
    );
    const march = () => rulesOf(model)[0]?.actions[3];
    const walk = { kind: 'sendGroup', group: 'gp200', destination: 'p1' };
    const peaceful = 'Zamień na: wyślij grupę „Bjarni” do punktu „Plaża” (nikt z niej nie atakuje po drodze)';
    click(ruleRow(1));
    expect(lineOptions('actions:3')).toEqual([peaceful]);
    stage.openPopover()?.close();
    // Each press is one step: the first writes the flag, the second leaves it out again.
    pickOption('actions:3', /^Zamień na: /);
    expect(march()).toEqual({ ...walk, peaceful: true });
    pickOption('actions:3', /^Zamień na: /);
    expect(march()).toEqual(walk);
    history.undo();
    expect(march()).toEqual({ ...walk, peaceful: true });
    history.undo();
    expect(march()).toEqual(walk);
    click(control('actions:3:slot:destination'));
    click(entry('Droga'));
    expect(march()).toEqual({ kind: 'sendGroup', group: 'gp200', destination: 'rt1' });
    expect(lineOptions('actions:3')).toEqual([
      'co robią na końcu: inne brzmienie tego zdania',
      expect.stringMatching(/^Zamień na: wyślij grupę „Bjarni” trasą „Droga” od końca; /),
      'Zamień na: wyślij grupę „Bjarni” trasą „Droga”; zostaje na końcu trasy (nikt z niej nie atakuje po drodze)',
    ]);
    stage.openPopover()?.close();
    pickOption('actions:3', 'co robią na końcu');
    const loop = [...(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry') ?? [])].find(
      (each) => each.textContent?.includes('w kółko'),
    );
    click(loop as HTMLButtonElement);
    pickOption('actions:3', /^Zamień na: .* od końca, /);
    expect(march()).toEqual({
      kind: 'sendGroup',
      group: 'gp200',
      destination: 'rt1',
      fromEnd: true,
      atEnd: 'loop',
    });
    // A point reads neither end of a march, so picking one drops both in the same step.
    click(control('actions:3:slot:destination'));
    click(entry('Plaża'));
    expect(march()).toEqual(walk);
    expect(lineOptions('actions:3')).toEqual([peaceful]);
    stage.openPopover()?.close();
    history.undo();
    expect(march()).toEqual({
      kind: 'sendGroup',
      group: 'gp200',
      destination: 'rt1',
      fromEnd: true,
      atEnd: 'loop',
    });
  });

  it('reads a number from the map in place of a typed one, then fills what it counts, and takes a named value', async () => {
    const counters = [{ id: 'ct1' as const, label: 'Łup', start: 0, values: [{ value: 2, label: 'miecz' }] }];
    const { model } = await openRulesStage({
      ...withActions({ kind: 'setCounter', counter: 'ct1', value: 5 }),
      counters,
    });
    const held = () => rulesOf(model)[0]?.actions[3];
    click(ruleRow(1));
    click(control('actions:3:slot:value'));
    click(entry('liczba żołnierzy gracza'));
    expect(held()).toMatchObject({ value: { kind: 'soldiers', seat: 0, area: 'wholeMap' } });
    click(control('actions:3:slot:value.area'));
    click(entry('Wioska'));
    expect(held()).toMatchObject({ value: { kind: 'soldiers', seat: 0, area: 'a1' } });
    click(control('actions:3:slot:value'));
    click(entry('miecz'));
    expect(held()).toMatchObject({ value: 2 });
    expect(control('actions:3:slot:value').textContent).toContain('„miecz”');
  });

  it('adds the first player from the seat of a map without players, filling the slot in one step', async () => {
    const blank = { kind: 'spawnPeople', seat: null, figure: null, point: null, into: 'none' };
    const { model, history } = await openRulesStage({
      ...withActions({ ...blank, behavior: [], count: 1 }),
      seats: [],
    });
    click(ruleRow(1));
    click(control('actions:3:slot:seat'));
    expect(menu()?.textContent).toContain('Mapa nie ma jeszcze graczy.');
    click(buttonNamed('Dodaj gracza'));
    expect(model.main.script.seats).toMatchObject([{ seat: 0, control: 'human', tribe: 'viking' }]);
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ seat: 0, figure: null });
    expect(history.nextUndo?.name.key).toBe('players.steps.addPlayer');
    history.undo();
    expect(model.main.script.seats).toEqual([]);
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ seat: null });
  });

  it('puts the keyboard on the entry a slot holds, not on the typed way beside its list', async () => {
    await openRulesStage(withActions({ kind: 'travelToMap', map: 's1' }));
    click(ruleRow(1));
    const slot = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find((node) =>
      node.dataset.focus?.endsWith(':slot:map'),
    );
    click(slot as Element);
    expect(menu()?.querySelector('input[type="text"]')).not.toBeNull();
    expect(document.activeElement).toBe(entry('Jaskinia'));
  });

  it('makes no undo step of a value the slot holds, typed or chosen again', async () => {
    const { history } = await openRulesStage(spawning());
    click(ruleRow(3));
    click(control('conditions:1:slot:seconds'));
    const time = menu()?.querySelector('input');
    typeInto(time, time?.value ?? '');
    click(ruleRow(5));
    click(control('actions:2:slot:destination'));
    click(entry('Plaża'));
    click(control('actions:2:slot:destination'));
    click(entry('Plaża'));
    // One step in all: the point chosen first.
    expect(history.undo()?.name.key).toBe('rules.steps.changeAction');
    expect(history.nextUndo).toBeNull();
  });

  it('makes a new group of a kind the slot takes, named in a dialog, and sets it in one undo step', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(3));
    click(control('actions:0:slot:group'));
    // A line that sends people or vehicles offers a new group of either: a short button each, named
    // in full for its tip and a screen reader.
    expect(buttonNamed('Nowa grupa wehikułów').textContent).toBe('Wehikuły');
    click(buttonNamed('Nowa grupa ludzi'));
    const field = document.querySelector<HTMLInputElement>('dialog input');
    // One people group stands already, under a name of its own.
    expect(field?.value).toBe('Grupa 2');
    typeInto(field, 'Zwiad');
    expect(model.main.script.groups.at(-1)).toEqual({ id: 'gp201', kind: 'people', label: 'Zwiad' });
    expect(rulesOf(model)[2]?.actions[0]).toEqual({ kind: 'sendGroup', group: 'gp201', destination: 'p1' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newGroup');
    history.undo();
    expect(model.main.script.groups.map((group) => group.id)).toEqual(['gp200', 'gb300']);
    expect(rulesOf(model)[2]?.actions[0]).toMatchObject({ group: 'gp200' });
  });

  it('makes a new button captioned in a dialog, writing its text, the button and the line in one undo step', async () => {
    const { model, history } = await openRulesStage(
      withActions({ kind: 'showButton', button: null, seat: 0 }),
    );
    click(ruleRow(1));
    const at = (rulesOf(model)[0]?.actions.length ?? 0) - 1;
    click(control(`actions:${at}:slot:button`));
    click(buttonNamed('Nowy przycisk'));
    const field = document.querySelector<HTMLInputElement>('dialog input');
    expect(field?.value).toBe('Przycisk 1');
    typeInto(field, 'Wezwij pomoc');
    expect(model.main.script.buttons).toEqual([{ id: 'bt1', text: 't2', icon: 'star' }]);
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Wezwij pomoc' });
    expect(rulesOf(model)[0]?.actions[at]).toEqual({ kind: 'showButton', button: 'bt1', seat: 0 });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newButton');
    click(control(`actions:${at}:slot:button`));
    expect(entries()).toEqual(['Wezwij pomocnr 1 · Gwiazda']);
    key(document.activeElement as Element, { key: 'Escape' });
    history.undo();
    expect([model.main.script.buttons, model.main.texts.texts.t2]).toEqual([undefined, undefined]);
    expect(rulesOf(model)[0]?.actions[at]).toEqual({ kind: 'showButton', button: null, seat: 0 });
  });

  it("offers the answers of the line's question by their words, once the line names the question", async () => {
    const script = rulesScript();
    const [start, end] = script.folders;
    const [r1, ...rest] = start?.rules ?? [];
    if (start === undefined || end === undefined || r1 === undefined) throw new Error('no rule');
    const picked = { kind: 'questionAnswered', question: null, answer: null, seat: 0 } as const;
    const { model } = await openRulesStage({
      ...script,
      questions: [
        { id: 'q1', label: 'Druid', title: 't1', answers: [{ text: 't1', icon: 'sword' }, { text: 't1' }] },
      ],
      folders: [{ ...start, rules: [{ ...r1, conditions: [...r1.conditions, picked] }, ...rest] }, end],
    });
    click(ruleRow(1));
    const at = (rulesOf(model)[0]?.conditions.length ?? 0) - 1;
    click(control(`conditions:${at}:slot:answer`));
    expect(entries()).toEqual([]);
    expect(menu()?.textContent).toContain('Najpierw wskaż wybór');
    key(document.activeElement as Element, { key: 'Escape' });
    click(control(`conditions:${at}:slot:question`));
    expect(entries()).toEqual(['Druidnr 1 · 2 opcje']);
    click(entry('Druid'));
    click(control(`conditions:${at}:slot:answer`));
    expect(entries()).toEqual(['Witaj1 · Miecz', 'Witaj2']);
    click(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry')[1] as HTMLButtonElement);
    expect(rulesOf(model)[0]?.conditions[at]).toEqual({ ...picked, question: 'q1', answer: 2 });
  });

  it('makes a new briefing page from a page slot, names it in the line in one step and opens it', async () => {
    const { model, history, opens } = await openRulesStage();
    const pages = model.main.briefing.pages.length;
    click(ruleRow(1));
    click(control('actions:0:slot:page'));
    click(buttonNamed('Nowa strona odprawy'));
    const made = model.main.briefing.pages.at(-1);
    expect(model.main.briefing.pages).toHaveLength(pages + 1);
    expect(made?.label).toBe(`Strona ${pages + 1}`);
    expect(rulesOf(model)[0]?.actions[0]).toMatchObject({ kind: 'showPage', page: made?.id });
    expect(opens).toEqual([`texts:${made?.id}`]);
    expect(history.nextUndo?.name.key).toBe('texts.steps.newPage');
    history.undo();
    expect(model.main.briefing.pages).toHaveLength(pages);
    expect(rulesOf(model)[0]?.actions[0]).toMatchObject({ page: 'pg1' });
  });

  it('opens a text slot in Teksty i pliki after writing what the author typed', async () => {
    const { model, opens, travels } = await openRulesStage();
    click(ruleRow(2));
    expect(document.querySelector('[data-focus="actions:0:lead:text"]')).toBeNull();
    click(control('actions:0:slot:text'));
    const field = menu()?.querySelector<HTMLInputElement>('input');
    if (field === null || field === undefined) throw new Error('no field');
    field.value = 'Zapłać za most';
    field.dispatchEvent(new Event('input'));
    const toTexts = [...(menu()?.querySelectorAll('button') ?? [])].at(-1);
    expect(toTexts?.textContent).toBe('Przetłumacz w Tekstach');
    click(toTexts as HTMLButtonElement);
    expect(model.main.texts.texts.t1).toEqual({ pol: 'Zapłać za most' });
    expect([menu(), opens, travels.map(({ trail }) => trail)]).toEqual([null, ['text:t1'], ['#2']]);
  });

  it('makes no page and writes no slot text once the map has no text id left, saying so', async () => {
    const { model, toasts, opens } = await openRulesStage(
      withActions({ kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: null }),
    );
    const strings = model.main.texts;
    model.setDocument(null, 'texts', { ...strings, texts: { ...strings.texts, t999999999: {} } }, ['texts']);
    const pages = model.main.briefing.pages.length;
    click(ruleRow(1));
    click(control('actions:0:slot:page'));
    click(buttonNamed('Nowa strona odprawy'));
    expect([model.main.briefing.pages.length, opens]).toEqual([pages, []]);
    expect(toasts.at(-1)).toBe('Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.');
    click(control('actions:3:slot:text'));
    const before = model.main.script;
    typeInto(menu()?.querySelector<HTMLInputElement>('input'), 'Nowy opis');
    expect([toasts.length, model.main.script]).toEqual([2, before]);
  });

  it('takes a time as minutes and seconds, and refuses a count past its bound saying why', async () => {
    const { model } = await openRulesStage(spawning());
    click(ruleRow(3));
    click(control('conditions:1:slot:seconds'));
    typeInto(menu()?.querySelector('input'), '1:30');
    expect(rulesOf(model)[2]?.conditions[1]).toEqual({ kind: 'timePassed', seconds: 90 });
    click(ruleRow(1));
    click(control('actions:3:slot:count'));
    const amount = menu()?.querySelector('input');
    // A line gives at most as many people as the game places from one line.
    expect(menu()?.querySelector('[role="status"]')?.textContent).toBe('Od 1 do 500.');
    typeInto(amount, '99999999999');
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ count: 4 });
    expect(menu()?.querySelector('[role="status"]')?.textContent).toBe('Najwięcej 500.');
    typeInto(amount, 'dużo');
    expect(menu()?.querySelector('[role="status"]')?.textContent).toBe('Wpisz liczbę całkowitą.');
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ count: 4 });
  });

  it('writes a text slot into the map texts in its language, in the same step as the line', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(2));
    click(control('actions:0:slot:text'));
    expect(menu()?.querySelector('.editor-slot-menu__tag')?.textContent).toBe('PL');
    const field = menu()?.querySelector<HTMLInputElement>('input');
    expect(field?.value).toBe('Witaj');
    typeInto(field, 'Zapłać za most');
    expect(model.main.texts.texts.t1).toEqual({ pol: 'Zapłać za most' });
    history.undo();
    expect(model.main.texts.texts.t1).toEqual({ pol: 'Witaj' });
  });

  it("keeps an emptied notice's second line as none, a line the game plays, and its title unfilled", async () => {
    const notice = { kind: 'showNotice', seat: 'every', title: 't1', description: 't1' };
    const { model } = await openRulesStage(withActions(notice));
    click(ruleRow(1));
    click(control('actions:3:slot:description'));
    typeInto(menu()?.querySelector<HTMLInputElement>('input'), '');
    expect(rulesOf(model)[0]?.actions[3]).toEqual({ ...notice, description: 'none' });
    click(control('actions:3:slot:title'));
    typeInto(menu()?.querySelector<HTMLInputElement>('input'), '');
    expect(rulesOf(model)[0]?.actions[3]).toEqual({ ...notice, title: null, description: 'none' });
  });

  it('draws among the rules ticked in the checklist, in run order, and empties the list with none ticked', async () => {
    const { model } = await openRulesStage(
      withActions({ kind: 'switchOnRandomRules', rules: ['r4'], count: 1 }),
    );
    click(ruleRow(1));
    click(control('actions:3:slot:rules'));
    const box = (at: number) =>
      menu()?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[at] as HTMLInputElement;
    expect([0, 1, 2, 3, 4].map((at) => box(at).checked)).toEqual([false, false, false, true, false]);
    click(box(4));
    click(box(1));
    click(buttonNamed('Gotowe'));
    expect(rulesOf(model)[0]?.actions[3]).toEqual({
      kind: 'switchOnRandomRules',
      rules: ['r2', 'r4', 'r5'],
      count: 1,
    });
    click(control('actions:3:slot:rules'));
    for (const at of [1, 3, 4]) click(box(at));
    click(buttonNamed('Gotowe'));
    expect(rulesOf(model)[0]?.actions[3]).toEqual({ kind: 'switchOnRandomRules', rules: null, count: 1 });
  });

  it('offers a slot whose text other places share a copy of its own, which the field then writes', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(2));
    click(control('actions:0:slot:text'));
    const line = () => menu()?.querySelector<HTMLElement>('.editor-shared');
    expect(line()?.hidden).toBe(false);
    const field = menu()?.querySelector<HTMLInputElement>('input');
    if (field === null || field === undefined) throw new Error('no field');
    field.value = 'Zapłać za most';
    click(line()?.querySelector('button') as HTMLButtonElement);
    expect([line()?.hidden, document.activeElement, field.value]).toEqual([true, field, 'Zapłać za most']);
    key(field, { key: 'Enter' });
    expect(rulesOf(model)[1]?.actions[0]).toMatchObject({ text: 't2' });
    expect([model.main.texts.texts.t1, model.main.texts.texts.t2]).toEqual([
      { pol: 'Witaj' },
      { pol: 'Zapłać za most' },
    ]);
  });

  it("fills an optional part from the line's menu and leaves it out again", async () => {
    const { model } = await openRulesStage(spawning());
    click(ruleRow(1));
    pickOption('actions:3', 'grupa');
    click(entry('Bjarni'));
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ into: 'gp200' });
    click(control('actions:3:slot:into'));
    click(buttonNamed('Usuń to pole ze zdania'));
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({ into: 'none' });
  });

  it('offers „Bez barwy” and the game colours on a tint slot, writing the one picked as #rrggbb', async () => {
    const DARK = 0x404040;
    const tint = { kind: 'tintArea', area: 'a1', tint: NEUTRAL_TINT_COLOUR, landOnly: false };
    const choices = { ...NO_CHOICES, tintPalette: [NEUTRAL_TINT, DARK, DARK] };
    const { model } = await openRulesStage(withActions(tint), choices);
    click(ruleRow(1));
    const last = (rulesOf(model)[0]?.actions.length ?? 0) - 1;
    click(control(`actions:${last}:slot:tint`));
    const labels = entries();
    // The neutral colour is „Bez barwy” alone, and a colour the table repeats is offered once.
    expect(labels).toHaveLength(2);
    expect(labels[0]).toBe('Bez barwy');
    const dark = [...(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry') ?? [])].at(1);
    if (dark === undefined) throw new Error('no colour');
    click(dark);
    expect(rulesOf(model)[0]?.actions.at(-1)).toMatchObject({ kind: 'tintArea', tint: tintColour(DARK) });
  });

  it('switches a line to another kind of its family from its menu, keeping what fits, in one step', async () => {
    const { model, history } = await openRulesStage(spawning());
    click(ruleRow(1));
    pickOption('actions:3', 'co się pojawia');
    const choices = [...(menu()?.querySelectorAll<HTMLButtonElement>('.editor-choices__entry') ?? [])];
    expect(choices.map((each) => each.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    const vehicle = choices[1];
    if (vehicle === undefined) throw new Error('no vehicle entry');
    click(vehicle);
    // A vehicle without a tribe is of the people of its seat.
    expect(rulesOf(model)[0]?.actions[3]).toEqual({
      kind: 'spawnVehicle',
      seat: 0,
      point: 'p1',
      vehicleType: null,
      into: 'none',
      withCaptain: null,
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.changeAction');
    expect(document.activeElement).toBe(control('actions:3:options'));
    history.undo();
    expect(rulesOf(model)[0]?.actions[3]).toMatchObject({
      kind: 'spawnPeople',
      figure: { profession: 'carrier' },
      count: 4,
    });
  });

  it('keeps the bits of a chest no kind names, every kind on included', async () => {
    const every = maskNames(CHEST_CONTENTS, UINT32_MAX);
    const { model } = await openRulesStage(
      withActions({ kind: 'dropChest', point: 'anywhere', chestContents: every }),
    );
    click(ruleRow(1));
    click(control('actions:3:slot:chestContents'));
    click(buttonNamed('Gotowe'));
    expect(rulesOf(model)[0]?.actions[3]).toEqual({
      kind: 'dropChest',
      point: 'anywhere',
      chestContents: every,
    });
    click(control('actions:3:slot:chestContents'));
    click(menu()?.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement);
    click(buttonNamed('Gotowe'));
    expect(rulesOf(model)[0]?.actions[3]).toEqual({
      kind: 'dropChest',
      point: 'anywhere',
      chestContents: every.slice(1),
    });
  });

  it('takes a value typed when the author leaves the popover, and stays open on one it refuses', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(3));
    click(control('conditions:1:slot:seconds'));
    const field = menu()?.querySelector<HTMLInputElement>('input');
    if (field === undefined || field === null) throw new Error('no field');
    field.value = 'później';
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(menu()).not.toBeNull();
    field.value = '2:00';
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(menu()).toBeNull();
    expect(rulesOf(model)[2]?.conditions[1]).toEqual({ kind: 'timePassed', seconds: 120 });
  });

  it('closes on a value it refused once the form is out of view, the keyboard left where the author took it', async () => {
    const { stage } = await openRulesStage();
    click(ruleRow(3));
    const flow = buttonNamed('Przebieg');
    const places = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) =>
      tab.textContent?.startsWith('Miejsca'),
    );
    if (places === undefined) throw new Error('no tab of places');
    /** The menu left open on a value it refused, the keyboard on `to`. */
    const refuse = (to: HTMLElement) => {
      click(control('conditions:1:slot:seconds'));
      const field = menu()?.querySelector<HTMLInputElement>('input');
      if (field === undefined || field === null) throw new Error('no field');
      field.value = 'później';
      to.focus();
      expect(menu()).not.toBeNull();
    };
    refuse(flow);
    click(flow);
    expect(stage.openPopover()).toBeUndefined();
    const flowWindow = document.querySelector<HTMLElement>('.editor-flow-window') as HTMLElement;
    key(flowWindow, { key: 'Escape' });
    expect(flowWindow.hidden).toBe(true);
    refuse(places);
    stage.left();
    expect(stage.openPopover()).toBeUndefined();
    expect(document.activeElement).toBe(places);
    stage.opened();
    refuse(places);
    click(places);
    expect(stage.openPopover()).toBeUndefined();
  });
});
