// @vitest-environment jsdom

import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { watchFieldTyping } from '../../../../src/shell/keys.js';
import { openList } from '../../../support/dropdown.js';
import {
  addEntry,
  addThing,
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  ruleRows,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

/** The fixture with its places on the 6 x 4 nodes of the fixture map, area `a2` left off it. */
function placed(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    places: [
      { id: 'p1', kind: 'point', hx: 1, hy: 2, label: 'Plaża' },
      { id: 'a1', kind: 'area', hx: 2, hy: 1, range: 5, label: 'Wioska' },
      { id: 'a2', kind: 'area', hx: 30, hy: 32, range: 8 },
      { id: 'sq1', kind: 'square', hx: 4, hy: 3, range: 6 },
    ],
  });
}

/** Opens the stage's tab whose words start with `name`. */
function showTab(name: string): void {
  const tab = [...document.querySelectorAll('.on-tab')].find((each) => each.textContent?.startsWith(name));
  if (tab === undefined) throw new Error(`no tab ${name}`);
  click(tab);
}

async function openTab(script: ScriptDocument = placed()) {
  const opened = await openRulesStage(script);
  showTab('Miejsca');
  return opened;
}

/** The rows of the fixture's places without a name, titled by where they lie. */
const UNNAMED_AREA = '30, 32 (zasięg 8 hexów)';
const UNNAMED_SQUARE = '4, 3 (pół boku 6 hexów)';
const visibleRows = () => [...document.querySelectorAll('.editor-things:not([hidden]) .editor-things__row')];
const rows = () => visibleRows().map((row) => [...row.children].map((part) => part.textContent));
const row = (name: string) => {
  const found = visibleRows().find((each) => each.querySelector('b')?.textContent === name);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found as HTMLButtonElement;
};
const form = () => {
  const found = document.querySelector<HTMLElement>(
    '.editor-thing-detail:not([hidden]) > .editor-place:not(.editor-route)',
  );
  if (found === null) throw new Error('no place form shown');
  return found;
};
const nameField = () => form().querySelector<HTMLInputElement>('.editor-thing__name') as HTMLInputElement;
const keyed = (name: string) =>
  form().querySelector<HTMLInputElement>(`[data-key="${name}"]`) as HTMLInputElement;
const notes = () =>
  [...form().querySelectorAll<HTMLElement>('.editor-fieldnote')]
    .filter((note) => !note.hidden)
    .map((note) => note.textContent);
/** Types `text` into `field` and keeps it with Enter. */
const type = (field: HTMLInputElement, text: string) => {
  field.value = text;
  field.dispatchEvent(new Event('input'));
  key(field, { key: 'Enter' });
};
const dialogInput = () =>
  document.querySelector<HTMLInputElement>('dialog[open] .editor-name-dialog__field input');
const dialogButton = (name: string) => {
  const found = [...document.querySelectorAll('dialog[open] button')].find(
    (node) => node.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no dialog button ${name}`);
  return found;
};

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Miejsca tab', () => {
  it('lists points, areas and squares by name, where they lie and the rules that use them', async () => {
    const { map } = await openTab();
    expect(rows()).toEqual([
      ['Plaża', '1, 2', '1 reguła'],
      ['Wioska', '2, 1 (zasięg 5 hexów)', '1 reguła'],
      // A place without a name is titled by where it lies, over the rule that names it.
      ['30, 32 (zasięg 8 hexów)', 'Obszar bez nazwy, poza mapą', 'bez reguł'],
      ['4, 3 (pół boku 6 hexów)', 'w regule #5', '1 reguła'],
    ]);
    expect(nameField().value).toBe('Plaża');
    expect(map.marks()?.places).toEqual([
      { kind: 'point', hx: 1, hy: 2, size: 0, label: 'Plaża', lit: true },
    ]);
    click(row(UNNAMED_AREA));
    expect(form().querySelector<HTMLElement>('.editor-thing__warning')?.hidden).toBe(false);
    // The view goes to the nearest node of the map for a place off it, and fits an area on it whole.
    expect(map.fitted().at(-1)).toEqual({ x0: 5, x1: 5, y0: 3, y1: 3 });
    click(row('Wioska'));
    expect(map.fitted().at(-1)).toEqual({ x0: 0, x1: 5, y0: 0, y1: 3 });
    click(row(UNNAMED_AREA));
    expect(form().textContent).toContain('Używa go też plan komputera: gracz 1 (czerwony).');
  });

  it('adds an area picked on the map with the range dragged, named in a dialog, as one undo step', async () => {
    const { model, history, map, stage } = await openTab();
    addThing('Obszar');
    expect(map.armed()?.purpose).toBe('Wskaż na mapie nowy obszar');
    map.click(3, 2, 4);
    expect(dialogInput()?.value).toBe('Obszar 3');
    click(dialogButton('Dodaj obszar'));
    expect(model.main.script.places.at(-1)).toEqual({
      id: 'a3',
      kind: 'area',
      hx: 3,
      hy: 2,
      range: 4,
      label: 'Obszar 3',
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newArea');
    expect([document.activeElement, nameField().value]).toEqual([nameField(), 'Obszar 3']);
    expect(row('Obszar 3').getAttribute('aria-current')).toBe('true');
    history.undo();
    stage.travelled();
    expect(rows()).toHaveLength(4);
    // The area that went leaves the one beside it in its list chosen, not the first point.
    expect([nameField().value, document.activeElement]).toEqual(['', row(UNNAMED_AREA)]);
    history.redo();
    stage.travelled();
    expect([document.activeElement, nameField().value]).toEqual([nameField(), 'Obszar 3']);
  });

  it('draws a route click by click, a drag moving a point, and names it as one undo step', async () => {
    const { model, history, map } = await openTab();
    addThing('Trasa');
    expect(map.armed()?.purpose).toBe('Rysujesz trasę: klikaj kolejne punkty, dwuklik stawia ostatni');
    expect(map.armed()?.end).toBe('Zakończ trasę');
    map.stroke({ col: 0, row: 0 });
    // One point is no route yet: Enter says so and the drawing goes on.
    map.armed()?.enter?.({ col: 0, row: 0 });
    expect(dialogInput()).toBeNull();
    map.stroke({ col: 3, row: 0 });
    map.stroke({ col: 5, row: 3 });
    // A press on the second point dragged down moves it.
    map.stroke({ col: 3, row: 0 }, { col: 3, row: 2 });
    expect(map.previewed()).toMatchObject({
      kind: 'route',
      nodes: [
        { hx: 0, hy: 0 },
        { hx: 3, hy: 2 },
        { hx: 5, hy: 3 },
      ],
    });
    map.armed()?.enter?.({ col: 0, row: 0 });
    expect(dialogInput()?.value).toBe('Trasa 1');
    click(dialogButton('Dodaj trasę'));
    expect(model.main.script.places.at(-1)).toEqual({
      id: 'rt1',
      kind: 'route',
      nodes: [
        { hx: 0, hy: 0 },
        { hx: 3, hy: 2 },
        { hx: 5, hy: 3 },
      ],
      label: 'Trasa 1',
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newRoute');
    expect(map.armed()).toBeNull();
    expect(row('Trasa 1').getAttribute('aria-current')).toBe('true');
  });

  it('ends a drawing on a click on its last point or on its button, and keeps one the author leaves', async () => {
    const { model, history, map, toasts } = await openTab();
    const routes = () => model.main.script.places.filter((place) => place.kind === 'route');
    addThing('Trasa');
    map.stroke({ col: 0, row: 0 });
    // The button of a drawing too short to be a route leaves it, with nothing made.
    map.armed()?.done?.();
    expect([map.armed(), routes()]).toEqual([null, []]);

    addThing('Trasa');
    map.stroke({ col: 0, row: 0 });
    map.stroke({ col: 4, row: 0 });
    // The second click of a double click lands on the point the first put down.
    map.stroke({ col: 4, row: 0 });
    expect(dialogInput()?.value).toBe('Trasa 1');
    click(dialogButton('Dodaj trasę'));
    expect(routes().map((route) => route.label)).toEqual(['Trasa 1']);

    addThing('Trasa');
    map.stroke({ col: 0, row: 2 });
    map.stroke({ col: 4, row: 2 });
    map.armed()?.done?.();
    expect(dialogInput()?.value).toBe('Trasa 2');
    // Esc on the map with the dialog open: the drawing is kept under the name proposed.
    map.cancel();
    expect(dialogInput()).toBeNull();
    expect(routes().at(-1)).toMatchObject({
      label: 'Trasa 2',
      nodes: [
        { hx: 0, hy: 2 },
        { hx: 4, hy: 2 },
      ],
    });
    expect(toasts.at(-1)).toBe('Trasa „Trasa 2” została zapisana.');
    history.undo();
    expect(routes().map((route) => route.label)).toEqual(['Trasa 1']);
  });

  it('keeps a drawing left for another one under a name of its own, and the second one under the next', async () => {
    const { model, map, toasts } = await openTab();
    const routes = () => model.main.script.places.filter((place) => place.kind === 'route');
    addThing('Trasa');
    map.stroke({ col: 0, row: 0 });
    map.stroke({ col: 4, row: 0 });
    // Both drawings were offered the same name, the first not kept yet when the second began.
    addThing('Trasa');
    map.stroke({ col: 0, row: 2 });
    map.stroke({ col: 4, row: 2 });
    map.cancel();
    expect(routes().map((route) => route.label)).toEqual(['Trasa 1', 'Trasa 2']);
    expect(toasts.slice(-2)).toEqual([
      'Trasa „Trasa 1” została zapisana.',
      'Trasa „Trasa 2” została zapisana.',
    ]);
  });

  it('keeps a drawing left for another row with that row chosen and the keyboard on it', async () => {
    const { model, map } = await openTab();
    addThing('Trasa');
    map.stroke({ col: 0, row: 0 });
    map.stroke({ col: 4, row: 0 });
    row('Wioska').focus();
    click(row('Wioska'));
    map.cancel();
    expect(model.main.script.places.at(-1)).toMatchObject({ kind: 'route', label: 'Trasa 1' });
    expect([row('Wioska').getAttribute('aria-current'), nameField().value]).toEqual(['true', 'Wioska']);
    expect(document.activeElement).toBe(row('Wioska'));
  });

  it('edits a route on the map, each gesture one step, and reverses it from its form', async () => {
    const script = placed();
    const routed = ScriptSchema.parse({
      ...script,
      places: [
        ...script.places,
        {
          id: 'rt1',
          kind: 'route',
          nodes: [
            { hx: 0, hy: 0 },
            { hx: 5, hy: 0 },
          ],
          label: 'Szlak',
        },
      ],
    });
    const { model, history, map } = await openTab(routed);
    const nodes = () => {
      const route = model.main.script.places.find((place) => place.id === 'rt1');
      return route?.kind === 'route' ? route.nodes.map(({ hx, hy }) => [hx, hy]) : null;
    };
    click(row('Szlak'));
    click(buttonNamed('Edytuj na mapie'));
    expect(map.armed()?.purpose).toBe('Edytuj na mapie trasę „Szlak”');
    // A press on the leg puts a point in, dragged to where it is let go.
    map.stroke({ col: 2, row: 0 }, { col: 2, row: 3 });
    expect([nodes(), history.nextUndo?.name.key]).toEqual([
      [
        [0, 0],
        [2, 3],
        [5, 0],
      ],
      'rules.steps.routeNodeAdded',
    ]);
    // Open ground adds a point at the end, and Alt with a click takes one away.
    map.stroke({ col: 5, row: 3 });
    map.stroke({ col: 2, row: 3 }, { col: 2, row: 3 }, true);
    expect(nodes()).toEqual([
      [0, 0],
      [5, 0],
      [5, 3],
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.routeNodeRemoved');
    // The map stays armed through its own steps, until the author ends the edit.
    expect(map.armed()?.stays).toBe(true);
    map.cancel();
    click(buttonNamed('Odwróć kierunek'));
    expect(nodes()).toEqual([
      [5, 3],
      [5, 0],
      [0, 0],
    ]);
  });

  it('lets an area follow a group, its own node then neither shown nor typed, and refuses one a rule moves', async () => {
    const { model } = await openTab({
      ...placed(),
      folders: placed().folders.map((folder, at) => ({
        ...folder,
        rules: folder.rules.map((rule, run) =>
          at === 0 && run === 0
            ? { ...rule, actions: [...rule.actions, { kind: 'movePlace', place: 'p1', group: 'gp200' }] }
            : rule,
        ),
      })),
    });
    const follows = () => {
      const found = form().querySelector<HTMLButtonElement>('[data-key="place.follows"]');
      if (found === null) throw new Error('no group to follow');
      return found;
    };
    click(row('Wioska'));
    openList(follows());
    click(buttonNamed('„Bjarni”'));
    expect(model.main.script.places[1]).toMatchObject({ id: 'a1', follows: 'gp200' });
    expect(keyed('place.hx').closest('[hidden]')).not.toBeNull();
    expect(row('Wioska').textContent).toContain('tam, gdzie grupa „Bjarni”');
    click(row('Plaża'));
    expect(follows().disabled).toBe(true);
  });

  it('renames a place in one step, refusing an empty name and one another place of its kind has', async () => {
    const { model, history } = await openTab();
    click(row('Wioska'));
    const rename = (text: string) => {
      nameField().value = text;
      key(nameField(), { key: 'Enter' });
    };
    rename('Wieś');
    expect(model.main.script.places[1]?.label).toBe('Wieś');
    expect(history.nextUndo?.name.key).toBe('rules.steps.placeLabel');
    const renamed = model.main.script;
    const lifetime = new AbortController();
    const typing = watchFieldTyping(window, lifetime.signal);
    nameField().dispatchEvent(new Event('input', { bubbles: true }));
    rename(' ');
    expect([nameField().value, model.main.script]).toEqual(['Wieś', renamed]);
    // The refused text gone, the field holds no typing: Ctrl+Z steps the editor's history.
    expect(typing(nameField())).toBe(false);
    lifetime.abort();
    // A point may share the name; another area may not.
    click(row(UNNAMED_AREA));
    rename('Wieś');
    expect(nameField().value).toBe('');
    expect(model.main.script).toBe(renamed);
  });

  it('shows an undo and a redo of a name in its field the keyboard stays in', async () => {
    const { history } = await openTab();
    click(row('Wioska'));
    nameField().focus();
    nameField().value = ' Wieś ';
    key(nameField(), { key: 'Enter' });
    expect(nameField().value).toBe('Wieś');
    for (const [travel, name] of [
      [() => history.undo(), 'Wioska'],
      [() => history.redo(), 'Wieś'],
    ] as const) {
      travel();
      await Promise.resolve();
      expect([document.activeElement === nameField(), nameField().value]).toEqual([true, name]);
    }
  });

  it('moves and sizes a place as typed, each kept number one step, cutting it to the map and saying so', async () => {
    const { model, history, map, stage } = await openTab();
    click(row('Wioska'));
    const range = keyed('place.size');
    range.value = '9';
    range.dispatchEvent(new Event('input'));
    expect(map.previewed()).toMatchObject({ kind: 'area', hx: 2, hy: 1, size: 9, lit: true });
    // A position typed off the map draws nothing and says so.
    const warning = () => form().querySelector<HTMLElement>('.editor-thing__warning')?.hidden;
    keyed('place.hx').value = '999';
    keyed('place.hx').dispatchEvent(new Event('input'));
    expect([map.previewed(), warning()]).toEqual([null, false]);
    keyed('place.hx').value = '2';
    keyed('place.hx').dispatchEvent(new Event('input'));
    expect(warning()).toBe(true);
    key(range, { key: 'Enter' });
    expect(model.main.script.places[1]).toMatchObject({ hx: 2, hy: 1, range: 9 });
    expect(history.nextUndo?.name.key).toBe('rules.steps.areaRange');
    type(keyed('place.hx'), '40');
    expect(model.main.script.places[1]).toMatchObject({ hx: 5, hy: 1 });
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveArea');
    expect(notes()).toEqual(['Przycięto do 5.']);
    // Enter in a browser also fires the field's change, which reads the cut value back: the note stays.
    keyed('place.hx').dispatchEvent(new Event('change'));
    expect(notes()).toEqual(['Przycięto do 5.']);
    type(keyed('place.hx'), '4');
    expect(notes()).toEqual([]);
    expect(model.main.script.places[1]).toMatchObject({ hx: 4, hy: 1 });
    type(keyed('place.hx'), '99');
    click(row('Plaża'));
    expect(notes()).toEqual([]);
    click(row('Wioska'));
    // An undo of the move opens the area with the keyboard on its position, and the view goes with it.
    click(row('Plaża'));
    const fits = map.fitted().length;
    history.undo();
    stage.travelled();
    expect([nameField().value, document.activeElement]).toEqual(['Wioska', keyed('place.hx')]);
    expect([map.fitted().length > fits, map.fitted().at(-1)]).toEqual([true, { x0: 0, x1: 5, y0: 0, y1: 3 }]);
  });

  it('keeps a size past the map the author did not touch, and switches an area to the whole map and back', async () => {
    const script = placed();
    const wide = ScriptSchema.parse({
      ...script,
      places: script.places.map((place) => (place.id === 'a1' ? { ...place, range: 9001 } : place)),
    });
    const { model, history } = await openTab(wide);
    click(row('Wioska'));
    const whole = keyed('place.whole');
    const sizeShown = () =>
      !(keyed('place.size').closest<HTMLElement>('.editor-form__field')?.hidden ?? true);
    // A size past the map reads as the whole map, and a move leaves it as it was.
    expect([whole.getAttribute('aria-checked'), sizeShown()]).toEqual(['true', false]);
    expect(form().querySelector('.editor-place__whole-value')?.textContent).toBe('cała mapa');
    type(keyed('place.hx'), '3');
    expect(model.main.script.places[1]).toMatchObject({ hx: 3, range: 9001 });
    // Off, a place that reached the map from the start takes a new place's size, short of the map.
    click(whole);
    expect(model.main.script.places[1]).toMatchObject({ range: 9 });
    expect([whole.getAttribute('aria-checked'), sizeShown()]).toEqual(['false', true]);
    type(keyed('place.size'), '2');
    click(whole);
    // The fixture map's lattice is 6 by 4 nodes.
    expect(model.main.script.places[1]).toMatchObject({ range: 10 });
    expect([history.nextUndo?.name.key, whole.getAttribute('aria-checked')]).toEqual([
      'rules.steps.areaRange',
      'true',
    ]);
    click(whole);
    expect(model.main.script.places[1]).toMatchObject({ range: 2 });
    type(keyed('place.size'), '0');
    expect(model.main.script.places[1]).toMatchObject({ range: 0 });
    expect(form().textContent).toContain('Zasięg 0 to w regule sam środkowy hex');
  });

  it('points a place out on the map again, a drag setting its size too, in one step', async () => {
    const { model, history, map } = await openTab();
    click(row(UNNAMED_SQUARE));
    click(buttonNamed('Wskaż na mapie od nowa'));
    expect(map.armed()?.drag).toBe('half');
    map.click(0, 1);
    expect(model.main.script.places[3]).toMatchObject({ hx: 0, hy: 1, range: 6 });
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveSquare');
    click(buttonNamed('Wskaż na mapie od nowa'));
    map.click(1, 1, 3);
    expect(model.main.script.places[3]).toMatchObject({ hx: 1, hy: 1, range: 3 });
  });

  it('„Pokaż na mapie” beside the position frames the area and leaves the form, the pick and the history', async () => {
    const { history, map } = await openTab();
    click(row('Wioska'));
    const step = history.nextUndo;
    const show = form().querySelector<HTMLButtonElement>('.editor-show-on-map') as HTMLButtonElement;
    expect(show.getAttribute('aria-label')).toBe('Pokaż na mapie: Wioska');
    click(show);
    expect(map.placesShown()).toMatchObject([{ kind: 'nodes', box: { x0: 0, x1: 5, y0: 0, y1: 3 } }]);
    expect([history.nextUndo, map.armed(), nameField().value]).toEqual([step, null, 'Wioska']);
  });

  it('asks before deleting a place rules use and leaves their fields empty in one step', async () => {
    const { model, history, toasts } = await openTab();
    click(row('Wioska'));
    click(form().querySelector('.editor-thing__head .on-button') as Element);
    expect(document.querySelector('dialog[open] h2')?.textContent).toBe('Usunąć obszar „Wioska”?');
    click(dialogButton('Usuń obszar'));
    expect(model.main.script.places.map((place) => place.id)).toEqual(['p1', 'a2', 'sq1']);
    const waits = rulesOf(model).find((rule) => rule.id === 'r2')?.conditions[0];
    expect(waits).toEqual({ kind: 'groupInArea', group: 'gp200', area: null });
    expect(history.nextUndo?.name.key).toBe('rules.steps.deletePlace');
    expect(toasts.at(-1)).toBe('Usunięto obszar „Wioska”.');
    expect(document.activeElement).toBe(row(UNNAMED_AREA));
  });

  it('shows the rules that use a square on the list', async () => {
    await openTab();
    click(row(UNNAMED_SQUARE));
    click(buttonNamed('Pokaż na liście (1)'));
    expect(ruleRows().map((rule) => rule.querySelector('.editor-rules__number')?.textContent)).toEqual(['5']);
  });

  it('ends a pick armed for one place once another place is chosen', async () => {
    const { map } = await openTab();
    click(row('Wioska'));
    click(buttonNamed('Wskaż na mapie od nowa'));
    click(row('Plaża'));
    expect(map.armed()).toBeNull();
  });

  it('draws a window of a long list, and opens hostile places without throwing', async () => {
    const base = placed();
    const many = Array.from({ length: 60_000 }, (_, n) => ({
      id: `a${100 + n}` as const,
      kind: 'area' as const,
      hx: n % 6,
      hy: 3,
      range: 2,
      label: `Obszar ${n + 1}`,
    }));
    const { toasts, map } = await openTab({
      ...base,
      places: [
        ...base.places,
        { id: 'p999999999', kind: 'point', hx: -40, hy: 99_999, label: '__proto__' },
        { id: 'a999999999', kind: 'area', hx: 1, hy: 1, range: 2 ** 31 - 1, label: 'constructor' },
        ...many,
      ],
    });
    expect(visibleRows().length).toBeLessThan(60);
    click(row('constructor'));
    expect(keyed('place.size').value).toBe(String(2 ** 31 - 1));
    click(row('__proto__'));
    expect(nameField().value).toBe('__proto__');
    // The numbers ran out: the point in „Dodaj” says so up front and arms nothing.
    const add = addEntry('Punkt');
    expect([
      add.getAttribute('aria-disabled'),
      add.querySelector('.editor-things__kind-hint')?.textContent,
    ]).toEqual(['true', 'Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.']);
    click(add);
    expect([map.armed(), toasts]).toEqual([null, []]);
    expect(
      document.querySelector('.editor-things:not([hidden]) .editor-fieldnote:not([hidden])')?.textContent,
    ).toBe('Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.');
  });

  it('opens a place from the opened rule: its „Używa:” link, leaving a trail back to the view, and its slot', async () => {
    const { map, trails } = await openRulesStage(placed());
    click(ruleRow(3));
    // The rule opened brings the first thing its lines name into view: the member of its group.
    expect(map.fitted().at(-1)).toEqual({ x0: 2, x1: 2, y0: 2, y1: 2 });
    // While the view shows one of its marks, opening it moves nothing.
    map.showAll(true);
    const fits = map.fitted().length;
    click(ruleRow(1));
    click(ruleRow(3));
    expect(map.fitted()).toHaveLength(fits);
    map.showAll(false);
    const link = [...document.querySelectorAll<HTMLElement>('.editor-rule__links .editor-link')].find(
      (each) => each.textContent === 'punkt „Plaża”',
    );
    link?.focus();
    click(link as Element);
    expect([nameField().value, document.activeElement]).toEqual(['Plaża', nameField()]);
    expect([trails.at(-1)?.label, trails.at(-1)?.back.label]).toEqual(['Miejsca', 'Wróć do: #3']);
    const viewsBack = map.viewsBack();
    trails.at(-1)?.back.run();
    // The way back brings the map's view back as it was when the place was opened.
    expect([document.activeElement, map.viewsBack()]).toEqual([link, viewsBack + 1]);
    showTab('Reguły');
    const slot = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
      (each) => each.dataset.focus === 'actions:0:slot:destination',
    );
    click(slot as Element);
    click(buttonNamed('Pokaż w zakładce Miejsca'));
    expect([nameField().value, document.activeElement]).toEqual(['Plaża', nameField()]);
    // Back on rule #3 by its tab, not the trail's way back, the trail has said its part.
    expect(trails.at(-1)?.left).toBe(false);
    showTab('Reguły');
    expect(trails.at(-1)?.left).toBe(true);
  });

  it('adds a point by keyboard: Enter on the banner names one at the middle of the view', async () => {
    const { model, map } = await openTab();
    addThing('Punkt');
    expect(map.armed()?.keepsView).toBe(true);
    map.armed()?.enter?.({ col: 3, row: 2 });
    const numbers = [
      ...document.querySelectorAll<HTMLInputElement>('dialog[open] .editor-name-dialog__number input'),
    ];
    expect(numbers.map((input) => input.value)).toEqual(['3', '2']);
    click(dialogButton('Dodaj punkt'));
    expect(model.main.script.places.at(-1)).toMatchObject({ kind: 'point', hx: 3, hy: 2 });
  });
});
