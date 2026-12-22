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

  it('read a place or page the map lost meanwhile as not chosen, and never write it', async () => {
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
    click(panel().querySelector('.editor-recipe__head .on-button') as Element);
    click(card('opening'));
    pickChoice('recipe.opening.page', 'Strona 1', panel());
    expect(missing()).toBe('');
    model.setDocument(null, 'briefing', { ...model.main.briefing, pages: [] }, ['texts']);
    expect(missing()).toBe('Brakuje: strona odprawy.');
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
});
