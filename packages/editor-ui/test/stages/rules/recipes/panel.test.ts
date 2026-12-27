// @vitest-environment jsdom

import type { MapModel } from '@open-northland/editor/model';
import { NO_OBJECT } from '@open-northland/editor/model';
import {
  BriefingDocument,
  ScriptDocument as ScriptSchema,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  key,
  listForMultiplayer,
  NO_CHOICES,
  openRulesStage,
  pickChoice,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const CHOICES = {
  ...NO_CHOICES,
  soldiers: [
    { slug: 'soldier_bow_long', name: 'Łucznik' },
    { slug: 'soldier_sword_long', name: 'Miecznik' },
  ],
  tribes: [{ slug: 'viking', name: 'Wiking' }],
  buildings: [{ slug: 'school', name: 'Szkoła' }],
  ships: [
    {
      slug: 'ship_small',
      name: 'Mały statek',
      seats: 2,
      passengers: new Set(['soldier_sword_long']),
      door: 4,
    },
  ],
  goods: [
    { slug: 'gold', name: 'Złoto' },
    { slug: 'wood', name: 'Drewno' },
  ],
  tributeGoods: [{ slug: 'wood', name: 'Drewno', group: false }],
  chests: ['chest wooden'],
};

const panel = () => {
  const found = document.querySelector<HTMLElement>('.editor-recipes');
  if (found === null) throw new Error('no recipes');
  return found;
};

const create = () => panel().querySelector<HTMLButtonElement>('.editor-recipe__create');
const preview = () =>
  [...panel().querySelectorAll('.editor-recipe__preview li')].map((item) => item.textContent);
const missing = () => panel().querySelector('.editor-recipe__missing')?.textContent;
function type(key: string, text: string): void {
  const field = panel().querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-key="${key}"]`);
  if (field === null) throw new Error(`no field ${key}`);
  field.value = text;
  field.dispatchEvent(new Event('input'));
}

/** The entries of the rule list the rule field keyed `key` opens: each title and why it is refused. */
function openRules(key: string): HTMLButtonElement[] {
  const button = panel().querySelector(`[data-key="${key}"]`);
  if (button === null) throw new Error(`no rule field ${key}`);
  click(button);
  return [...document.querySelectorAll<HTMLButtonElement>('.editor-slot-menu .editor-choices__entry')];
}

const entryNamed = (entries: readonly HTMLButtonElement[], start: string) => {
  const found = entries.find((entry) => entry.textContent?.startsWith(start));
  if (found === undefined) throw new Error(`no rule ${start}`);
  return found;
};

/** A lobby that lets a person or the computer take seat 1, read once the map is listed for multiplayer,
 *  and no rule that ends the match. */
const roomScript = () =>
  ScriptSchema.parse({
    ...rulesScript(),
    folders: [{ id: 'f1', rules: [] }],
    lobby: {
      offers: [{ seat: 1, allowed: ['human', 'computer'] }],
    },
  });
/** One terrain edit that puts an object of `name` on each node of `nodes` of the main map. */
function placeObjects(model: MapModel, name: string, nodes: readonly (readonly [number, number])[]): void {
  const edit = model.editTerrain(null);
  const across = model.main.terrain.width * 2;
  for (const [hx, hy] of nodes) edit.set('objectType', hy * across + hx, edit.nameIndex('objects', name));
  edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
}
const card = (recipe: string) => {
  const found = panel().querySelector(`.editor-recipes__card[data-recipe="${recipe}"]`);
  if (found === null) throw new Error(`no card ${recipe}`);
  return found;
};
/** The canonical text of every document a recipe writes. */
const documents = (model: MapModel) =>
  [
    writeMapDocument(ScriptSchema, model.main.script),
    writeMapDocument(TextsDocument, model.main.texts),
    writeMapDocument(BriefingDocument, model.main.briefing),
  ].join('\n');

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('„Gotowe reguły”', () => {
  it('write a recipe as one step into a new folder, open its rule and say so, all of it undone at once', async () => {
    const { model, history, toasts } = await openRulesStage(rulesScript(), CHOICES);
    const before = documents(model);
    click(card('opening'));
    // The page waits for its text, and the button says so.
    expect(missing()).toBe('Brakuje: tekst odprawy.');
    expect(create()?.getAttribute('aria-disabled')).toBe('true');
    type('recipe.opening.page.body', 'Zbuduj osadę.');
    type('recipe.opening.objective', 'Przetrwaj zimę');
    // The objective the mission objectives will show stands under the rule's sentence.
    expect(preview()).toEqual([
      'Odprawa na startNa początku gry: pokaż odprawę „Odprawa na start” (księga misji będzie się na niej otwierać). Raz.W księdze misji: „Przetrwaj zimę”',
    ]);
    click(buttonNamed('Utwórz reguły'));
    const folder = model.main.script.folders.at(-1);
    expect(folder?.label).toBe('Odprawa na start');
    const rule = folder?.rules[0];
    expect(rule).toMatchObject({ visible: true, conditions: [{ kind: 'always' }] });
    expect(document.querySelector<HTMLInputElement>('.editor-rule__name')?.value).toBe('Odprawa na start');
    expect(document.activeElement?.classList.contains('editor-rule__name')).toBe(true);
    expect(panel().hidden).toBe(true);
    expect(toasts.at(-1)).toBe(
      'W folderze „Odprawa na start” powstała 1 reguła. Zmienisz ją jak każdą inną.',
    );
    history.undo();
    expect(documents(model)).toBe(before);
  });

  it('pick the places of a recipe on the map and make them with its rules', async () => {
    const { model, map } = await openRulesStage(rulesScript(), CHOICES);
    const places = model.main.script.places.length;
    click(card('waves'));
    // The attacker is the first computer seat with units; the men and both points wait for the author.
    expect(panel().querySelector('[data-key="recipe.waves.attacker"]')?.textContent).toBe(
      'gracz 1 (czerwony)',
    );
    expect(missing()).toBe('Brakuje: wojsko, gdzie się pojawia, dokąd idzie.');
    pickChoice('recipe.waves.troop.add', 'Łucznik', panel());
    // The route's pick waits hidden for „idzie trasą”.
    const picks = [...panel().querySelectorAll<HTMLButtonElement>('.editor-recipe__pick')].filter(
      (pick) => pick.closest('[hidden]') === null,
    );
    for (const [at, pick] of picks.entries()) {
      click(pick);
      map.click(30 + at, 40);
      const confirm = [...(document.querySelector('dialog')?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent?.trim() === 'Dodaj punkt',
      );
      if (confirm === undefined) throw new Error('no name dialog');
      click(confirm);
    }
    // The form's places show on the map while it is open, and nothing is made before the rules are.
    expect(map.marks()?.places.map((place) => place.label)).toEqual(['Wejście fal', 'Cel fal']);
    expect(model.main.script.places).toHaveLength(places);
    expect(preview()).toEqual([
      'FalaCo 10 min: gracz 1 (czerwony) dostaje: 8 × soldier_bow_long w punkcie „Wejście fal”, grupa: „Fala”; potem wyślij grupę „Fala” do punktu „Cel fal” (jej wojownicy atakują po drodze wszystko, na co trafią). Powtarzaj.',
    ]);
    click(buttonNamed('Utwórz reguły'));
    expect(model.main.script.places.slice(places).map((place) => place.label)).toEqual([
      'Wejście fal',
      'Cel fal',
    ]);
    expect(rulesOf(model).at(-1)).toMatchObject({ label: 'Fala', repeat: true });
  });

  it('write an objective with its text, what it asks and its reward', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('objective'));
    // No good is a sensible default, and an objective without a text has to do something.
    expect(missing()).toBe('Brakuje: towar, obszar, tekst w księdze misji albo co się stanie.');
    type('recipe.objective.text', 'Miej 60 mieszkańców');
    pickChoice('recipe.objective.ask', 'Miej mieszkańców', panel());
    pickChoice('recipe.reward.kind', 'Towary do magazynów', panel());
    pickChoice('recipe.reward.good', 'Złoto', panel());
    expect(missing()).toBe('');
    expect(preview()).toEqual([
      'CelGdy gracz 0 (niebieski) ma co najmniej 50 mieszkańców: włóż do magazynów gracza 0 (niebieski): 20 × gold. Raz.W księdze misji: „Miej 60 mieszkańców”',
    ]);
    click(buttonNamed('Utwórz reguły'));
    expect(rulesOf(model).at(-1)).toMatchObject({
      visible: true,
      conditions: [{ kind: 'inhabitantCount', seat: 0, count: 50 }],
      actions: [{ kind: 'addGoodsToStock', seat: 0, good: 'gold', amount: 20 }],
    });
  });

  it('write a tribute that opens once the players meet, and rewards its payment with peace', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('tribute'));
    expect(missing()).toBe('Brakuje: opis trybutu, cena, nagroda.');
    type('recipe.tribute.text', 'Pokój za drewno');
    pickChoice('recipe.tribute.price.add', 'Drewno', panel());
    pickChoice('recipe.reward.kind', 'Pokój albo sojusz', panel());
    click(buttonNamed('Utwórz reguły'));
    const [opening, paid] = model.main.script.folders.at(-1)?.rules ?? [];
    const tribute = model.main.script.tributes.at(-1)?.id;
    expect(opening?.conditions).toEqual([{ kind: 'seatMet', seer: 0, seen: 1 }]);
    expect(opening?.actions.slice(1)).toEqual([
      { kind: 'addTributeGoods', tribute, good: 'wood', amount: 50 },
      { kind: 'switchOnRule', rule: paid?.id },
    ]);
    expect(paid).toMatchObject({
      conditions: [{ kind: 'tributePaid', tribute }],
      actions: [
        { kind: 'setStance', from: 0, to: 1, stance: 'neutral' },
        { kind: 'setStance', from: 1, to: 0, stance: 'neutral' },
      ],
    });
  });

  it('write a button shown at the start whose every press gives goods, a wait apart, for a price', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('button'));
    expect(missing()).toBe('Brakuje: napis, nagroda.');
    type('recipe.button.text', 'Dostawa drewna');
    click(panel().querySelector('[data-key="recipe.button.icon.coins"]') as Element);
    pickChoice('recipe.reward.good', 'Drewno', panel());
    pickChoice('recipe.button.repeat', 'za każdym', panel());
    const wait = panel().querySelector<HTMLInputElement>('[data-key="recipe.button.cooldown"]');
    if (wait === null) throw new Error('no wait field');
    wait.value = '2:00';
    wait.dispatchEvent(new Event('change'));
    pickChoice('recipe.button.cost.add', 'Drewno', panel());
    click(buttonNamed('Utwórz reguły'));
    const [shown, pressed] = model.main.script.folders.at(-1)?.rules ?? [];
    const button = model.main.script.buttons?.at(-1);
    expect(button).toEqual({
      id: 'bt1',
      text: button?.text,
      icon: 'coins',
      cooldownSeconds: 120,
      cost: [{ good: 'wood', amount: 10 }],
    });
    expect(model.main.texts.texts[button?.text ?? 't0']).toEqual({ pol: 'Dostawa drewna' });
    expect(shown?.actions).toEqual([
      { kind: 'showButton', button: 'bt1', seat: 0 },
      { kind: 'switchOnRule', rule: pressed?.id },
    ]);
    expect(pressed).toMatchObject({
      repeat: true,
      conditions: [{ kind: 'buttonPressed', button: 'bt1', seat: 0 }],
      actions: [{ kind: 'addGoodsToStock', seat: 0, good: 'wood', amount: 20 }],
    });
  });

  it('read a place, player or page the map lost meanwhile as not chosen, and never write it', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('waves'));
    pickChoice('recipe.waves.troop.add', 'Łucznik', panel());
    pickChoice('recipe.waves.spawn', 'Plaża', panel());
    pickChoice('recipe.waves.target', 'Plaża', panel());
    expect(missing()).toBe('');
    // Another stage takes the point away.
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      { ...script, places: script.places.filter((place) => place.id !== 'p1') },
      ['rules'],
    );
    expect(missing()).toBe('Brakuje: gdzie się pojawia, dokąd idzie.');
    expect(create()?.getAttribute('aria-disabled')).toBe('true');
    expect(panel().querySelector('[data-key="recipe.waves.spawn"]')?.textContent).toBe('wybierz');
    const back = () => click(panel().querySelector('.editor-recipe__head .on-button') as Element);
    back();
    click(card('defeat'));
    pickChoice('recipe.defeat.loser', 'gracz 1', panel());
    const { seats } = model.main.script;
    model.setDocument(
      null,
      'script',
      { ...model.main.script, seats: seats.filter((row) => row.seat !== 1) },
      ['rules'],
    );
    expect(panel().querySelector('[data-key="recipe.defeat.loser"]')?.textContent).toBe('wybierz');
    back();
    click(card('opening'));
    pickChoice('recipe.opening.page', 'Strona 1', panel());
    expect(missing()).toBe('');
    model.setDocument(null, 'briefing', { ...model.main.briefing, pages: [] }, ['texts']);
    expect(missing()).toBe('Brakuje: strona odprawy.');
  });

  it('write a win once another rule fired, and read that rule as not chosen once it left', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('victory'));
    expect(missing()).toBe('Brakuje: która reguła.');
    // A rule the game reads as done from the start is listed with why and picks nothing.
    const { script: before } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...before,
        folders: before.folders.map((folder) => ({
          ...folder,
          rules: folder.rules.map((rule) =>
            rule.id === 'r3' ? { ...rule, require: 'none' as const } : rule,
          ),
        })),
      },
      ['rules'],
    );
    const entries = openRules('recipe.victory.trigger.rule');
    const done = entryNamed(entries, '#3');
    expect([done.getAttribute('aria-disabled'), done.textContent]).toEqual([
      'true',
      '#3czeka na „żaden z warunków”: gra uzna ją za spełnioną od razu',
    ]);
    click(done);
    expect(missing()).toBe('Brakuje: która reguła.');
    click(entryNamed(entries, '#2'));
    expect(missing()).toBe('');
    expect(preview()).toEqual([
      'WygranaGdy reguła #2 już zadziałała: gracz 0 (niebieski) wygrywa; potem wyłącz wszystkie reguły. Raz.',
    ]);
    const { script } = model.main;
    const folders = script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.filter((rule) => rule.id !== 'r2'),
    }));
    model.setDocument(null, 'script', { ...script, folders }, ['rules']);
    expect(missing()).toBe('Brakuje: która reguła.');
    expect(panel().querySelector('[data-key="recipe.victory.trigger.rule"]')?.textContent).toBe('wybierz');
  });

  it('empty the search of their list of rules with the first Esc, and close the list with the next', async () => {
    const script = rulesScript();
    const [first] = script.folders;
    const [rule] = first?.rules ?? [];
    if (first === undefined || rule === undefined) throw new Error('no rule to copy');
    // A list this long takes a search.
    const many = Array.from({ length: 20 }, (_, at) => ({ ...rule, id: `r${100 + at}` as const }));
    const folders = [{ ...first, rules: [...first.rules, ...many] }, ...script.folders.slice(1)];
    await openRulesStage({ ...script, folders }, CHOICES);
    click(card('victory'));
    openRules('recipe.victory.trigger.rule');
    const list = () => document.querySelector<HTMLElement>('.editor-slot-menu:not([hidden])');
    const search = list()?.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
    expect(document.activeElement).toBe(search);
    search.value = '#1';
    search.dispatchEvent(new Event('input'));
    key(search, { key: 'Escape', isComposing: true });
    expect([search.value, list() === null]).toEqual(['#1', false]);
    key(search, { key: 'Escape' });
    expect([search.value, list() === null]).toEqual(['', false]);
    key(search, { key: 'Escape' });
    expect(list()).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.key).toBe('recipe.victory.trigger.rule');
  });

  it('write an attitude both ways, and say on a map with a room that friends left alone win', async () => {
    const { model } = await openRulesStage(roomScript(), CHOICES);
    listForMultiplayer(model);
    click(card('attitude'));
    const friends = () =>
      [...panel().querySelectorAll<HTMLElement>('.editor-note')].some(
        (node) => !node.hidden && node.textContent?.includes('gra skończy mecz ich wygraną') === true,
      );
    expect(friends()).toBe(true);
    pickChoice('recipe.attitude.other', 'gracz 0', panel());
    // The meeting the change waits for takes the same two players.
    expect(missing()).toBe('Brakuje: wobec gracza, kto kogo spotyka.');
    pickChoice('recipe.attitude.other', 'gracz 2', panel());
    pickChoice('recipe.attitude.stance', 'enemy', panel());
    expect(friends()).toBe(false);
    click(buttonNamed('Utwórz reguły'));
    expect(rulesOf(model).at(-1)?.actions).toEqual([
      { kind: 'setStance', from: 0, to: 2, stance: 'enemy' },
      { kind: 'setStance', from: 2, to: 0, stance: 'enemy' },
    ]);
  });

  it('say the village that joins is out of the game, the match may end in a room, and a person may play it', async () => {
    const script = roomScript();
    const seats = script.seats.map((row) => (row.seat === 2 ? { ...row, neverDies: true as const } : row));
    const { model } = await openRulesStage(ScriptSchema.parse({ ...script, seats }), CHOICES);
    listForMultiplayer(model);
    click(card('village'));
    const notes = () =>
      [...panel().querySelectorAll<HTMLElement>('.editor-recipe__fields > .editor-note')]
        .filter((node) => !node.hidden)
        .map((node) => node.textContent);
    expect(notes()).toEqual([
      'gracz 0 (niebieski) przejmie wszystko, co ma gracz 1 (czerwony): ludzi, budynki i wehikuły.',
      'gracz 1 (czerwony) zostaje z niczym i odpada z gry przy najbliższym sprawdzeniu.',
      'Na mapie z pokojem mecz może się wtedy skończyć.',
      'W pokoju gracza 1 (czerwony) może prowadzić człowiek, a przejęcie zostawi go z niczym.',
    ]);
    // A seat that cannot die stays in the game, and nobody in the room may play it.
    pickChoice('recipe.village.village', 'gracz 2', panel());
    expect(notes().slice(1)).toEqual([
      'gracz 2 (żółty) zostaje z niczym, ale nie odpada z gry: na tej mapie nie może zginąć.',
    ]);
  });

  it('pick the objects of a passage on the map, take one off again, and forget one another stage removed', async () => {
    const { model, map, toasts } = await openRulesStage(rulesScript(), CHOICES);
    // The fixture's terrain is 6 x 4 nodes.
    placeObjects(model, 'tree', [
      [0, 0],
      [3, 1],
      [5, 3],
    ]);
    click(card('passage'));
    expect(missing()).toBe('Brakuje: obiekty, dokąd.');
    click(buttonNamed('Wskaż obiekty na mapie'));
    // A click beside an object takes the object nearest it.
    map.click(1, 0);
    map.click(3, 1);
    map.click(5, 3);
    expect(toasts).toEqual(['Dodano: tree.', 'Dodano: tree.', 'Dodano: tree.']);
    map.click(5, 3);
    expect(toasts.at(-1)).toBe('Zdjęto z listy: tree.');
    expect(map.marks()?.places.map((place) => [place.hx, place.hy])).toEqual([
      [0, 0],
      [3, 1],
    ]);
    // An object another stage takes away reads as not picked.
    const edit = model.editTerrain(null);
    edit.set('objectType', 1 * model.main.terrain.width * 2 + 3, NO_OBJECT);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    pickChoice('recipe.passage.trigger.kind', 'Po czasie gry', panel());
    expect(missing()).toBe('');
    expect(preview()).toEqual(['PrzejściePo 10 min gry: usuń obiekt z punktu „tree”. Raz.']);
    map.cancel();
    click(buttonNamed('Utwórz reguły'));
    const point = model.main.script.places.at(-1);
    expect(point).toMatchObject({ kind: 'point', hx: 0, hy: 0, label: 'tree' });
    expect(rulesOf(model).at(-1)?.actions).toEqual([{ kind: 'removeObject', point: point?.id }]);
  });

  it('bound reinforcements by ship to its seats, its trades and a shore, and let the men ashore', async () => {
    const { model, map } = await openRulesStage(rulesScript(), CHOICES);
    click(card('reinforcements'));
    pickChoice('recipe.reinforcements.troop.add', 'Łucznik', panel());
    pickChoice('recipe.reinforcements.way', 'statkiem', panel());
    pickChoice('recipe.reinforcements.ship', 'Mały statek', panel());
    const shown = () =>
      [...panel().querySelectorAll<HTMLElement>('.editor-fieldnote, .editor-note')]
        .filter((node) => !node.hidden)
        .map((node) => node.textContent);
    expect(shown()).toContain('Statek nie bierze na pokład jednego z tych zawodów.');
    expect(shown()).toContain('Na pokład wejdzie najwyżej 2 ludzi.');
    click(panel().querySelector('.editor-recipe__amount .editor-form__remove') as Element);
    pickChoice('recipe.reinforcements.troop.add', 'Miecznik', panel());
    // Five men, the default of a trade, are more than the ship seats.
    expect(shown()).toContain('Posiłki przynoszą najwyżej 2 ludzi naraz.');
    expect(missing()).toBe('Brakuje: wojsko, gdzie przybywają, gdzie stoi statek, gdzie wsiadają.');
    const field = panel().querySelector<HTMLInputElement>('[data-key="recipe.reinforcements.troop.0"]');
    if (field === null) throw new Error('no amount');
    field.value = '2';
    field.dispatchEvent(new Event('change'));
    // The fixture's nodes from x 3 on are water. A ship on land and men on the water are refused.
    const pickAt = (at: number, hx: number, hy: number) => {
      const shownPicks = [...panel().querySelectorAll<HTMLButtonElement>('.editor-recipe__pick')].filter(
        (each) => each.closest('[hidden]') === null,
      );
      const pick = shownPicks[at];
      if (pick === undefined) throw new Error('no pick');
      click(pick);
      map.click(hx, hy);
      const confirm = [...(document.querySelector('dialog[open]')?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent?.trim() === 'Dodaj punkt',
      );
      if (confirm === undefined) throw new Error('no name dialog');
      click(confirm);
    };
    pickAt(0, 0, 3);
    pickAt(1, 1, 1);
    pickAt(2, 5, 1);
    expect(shown()).toContain(
      'Statek musi stać na wodzie, najwyżej 4 hexy od lądu, inaczej nie przybije do brzegu i wojsko nie wsiądzie.',
    );
    expect(shown()).toContain(
      'Wojsko musi pojawić się na lądzie, najwyżej 12 hexów od statku, inaczej do niego nie dojdzie.',
    );
    expect(missing()).toBe('Brakuje: gdzie stoi statek, gdzie wsiadają.');
    pickAt(1, 4, 1);
    pickAt(2, 1, 1);
    expect(missing()).toBe('');
    click(buttonNamed('Utwórz reguły'));
    // The ship sails them; once all are aboard a second rule lets them ashore, and a third sees them arrive.
    const [sail, ashore, seen] = rulesOf(model).slice(-3);
    expect(sail?.actions.map((line) => line.kind)).toEqual([
      'spawnPeople',
      'spawnVehicle',
      'embarkPeople',
      'dockVehicles',
      'switchOnRule',
      'switchOnRule',
    ]);
    expect([ashore?.conditions[0]?.kind, ashore?.actions]).toEqual([
      'peopleAboard',
      [{ kind: 'disembarkPeople', people: model.main.script.groups.at(-2)?.id }],
    ]);
    expect([seen?.conditions[0]?.kind, seen?.actions.map((line) => line.kind)]).toEqual([
      'groupInArea',
      ['moveCamera'],
    ]);
  });

  it('lay an empty chest where the author clicks, its rule waiting for no closed chest there, in one step', async () => {
    const { model, map, history } = await openRulesStage(rulesScript(), CHOICES);
    const before = documents(model);
    click(card('chest'));
    expect(missing()).toBe('Brakuje: skrzynia, co się stanie.');
    click(buttonNamed('Wskaż skrzynię na mapie'));
    // The fixture's nodes from x 3 on are water, where no chest stands.
    map.click(4, 1);
    expect(missing()).toBe('Brakuje: skrzynia, co się stanie.');
    expect(panel().textContent).toContain('Skrzynia stoi tylko na lądzie.');
    click(buttonNamed('Wskaż skrzynię na mapie'));
    map.click(1, 1);
    pickChoice('recipe.reward.kind', 'Towary do magazynów', panel());
    pickChoice('recipe.reward.good', 'Złoto', panel());
    expect(missing()).toBe('');
    expect(panel().textContent).toContain('Nowa pusta skrzynia w 1, 1');
    click(buttonNamed('Utwórz reguły'));
    const area = model.main.script.places.at(-1);
    expect(rulesOf(model).at(-1)).toMatchObject({
      require: 'none',
      conditions: [{ kind: 'chestInArea', area: area?.id }],
      actions: [{ kind: 'addGoodsToStock', seat: 0, good: 'gold', amount: 20 }],
    });
    const { terrain } = model.main;
    const node = terrain.width * 2 + 1;
    expect(terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT]).toBe('chest wooden');
    // The chest and the rule are one undo step.
    history.undo();
    expect(documents(model)).toBe(before);
    expect(model.main.terrain.lanes.objectType[node]).toBe(NO_OBJECT);
  });

  it('write snow over the whole map for a time, and the rule that clears it after', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('weather'));
    pickChoice('recipe.weather.light', 'noc', panel());
    pickChoice('recipe.weather.lasts', 'na pewien czas', panel());
    expect(missing()).toBe('');
    expect(preview()).toHaveLength(2);
    click(buttonNamed('Utwórz reguły'));
    const [change, back] = model.main.script.folders.at(-1)?.rules ?? [];
    expect(change?.actions.map((line) => line.kind)).toEqual(['setWeather', 'tintArea', 'switchOnRule']);
    expect(back).toMatchObject({ conditions: [{ kind: 'timePassed', seconds: 300 }] });
    expect(back?.active).toBeUndefined();
    expect(model.main.script.places.slice(-2).map((place) => [place.kind, place.label])).toEqual([
      ['square', 'Cała mapa'],
      ['area', 'Cała mapa'],
    ]);
  });
});
