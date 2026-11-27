// @vitest-environment jsdom

import {
  BriefingDocument,
  ScriptDocument as ScriptSchema,
  StringsDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  NO_CHOICES,
  openRulesStage,
  rulesOf,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

const CHOICES = {
  ...NO_CHOICES,
  soldiers: [
    { slug: 'soldier_bow_long', name: 'Łucznik' },
    { slug: 'soldier_sword_long', name: 'Miecznik' },
  ],
  tribes: [{ slug: 'viking', name: 'Wiking' }],
};

const panel = () => {
  const found = document.querySelector<HTMLElement>('.editor-recipes');
  if (found === null) throw new Error('no recipes');
  return found;
};
const form = () => panel().querySelector<HTMLElement>('.editor-recipe');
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
const card = (recipe: string) => {
  const found = panel().querySelector(`.editor-recipes__card[data-recipe="${recipe}"]`);
  if (found === null) throw new Error(`no card ${recipe}`);
  return found;
};
/** The canonical text of every document a recipe writes. */
const documents = (model: MapModel) =>
  [
    writeMapDocument(ScriptSchema, model.main.script),
    writeMapDocument(StringsDocument, model.main.strings),
    writeMapDocument(BriefingDocument, model.main.briefing),
  ].join('\n');

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('„Gotowe reguły”', () => {
  it('stand in the right column while no rule is open, each recipe on a card with its picture', async () => {
    await openRulesStage(rulesScript(), CHOICES);
    expect(panel().hidden).toBe(false);
    const cards = [...panel().querySelectorAll('.editor-recipes__card')];
    expect(cards.map((each) => each.querySelector('b')?.textContent)).toEqual([
      'Odprawa na start',
      'Porażka po śmierci postaci',
      'Fale ataków',
    ]);
    expect(cards.every((each) => each.querySelector('.editor-recipe__picture svg') !== null)).toBe(true);
  });

  it('write a recipe as one step into a new folder, open its rule and say so, all of it undone at once', async () => {
    const { model, history, toasts } = await openRulesStage(rulesScript(), CHOICES);
    const before = documents(model);
    click(card('opening'));
    // The page waits for its text, and the button says so.
    expect(missing()).toBe('Brakuje: tekst odprawy.');
    expect(create()?.getAttribute('aria-disabled')).toBe('true');
    type('recipe.opening.page.body', 'Zbuduj osadę.');
    type('recipe.opening.objective', 'Przetrwaj zimę');
    expect(preview()).toEqual([
      'Odprawa na startNa początku gry: pokaż odprawę „Odprawa na start” (księga misji będzie się na niej otwierać). Raz.',
    ]);
    click(buttonNamed('Utwórz reguły'));
    const folder = model.main.script.folders.at(-1);
    expect(folder?.label).toBe('Odprawa na start');
    const rule = folder?.rules[0];
    expect(rule).toMatchObject({ visible: true, conditions: [{ op: 'True' }] });
    expect(document.querySelector<HTMLInputElement>('.editor-rule__name')?.value).toBe('Odprawa na start');
    expect(document.activeElement?.classList.contains('editor-rule__name')).toBe(true);
    expect(panel().hidden).toBe(true);
    expect(toasts.at(-1)).toBe(
      'W folderze „Odprawa na start” powstała 1 reguła. Zmienisz ją jak każdą inną.',
    );
    history.undo();
    expect(documents(model)).toBe(before);
  });

  it('ask for players first where a recipe names them and the map has fewer than two', async () => {
    const lonely = ScriptSchema.parse({ ...rulesScript(), seats: rulesScript().seats.slice(0, 1) });
    const { opens } = await openRulesStage(lonely, CHOICES);
    click(card('waves'));
    expect(form()?.textContent).toContain('Najpierw dodaj graczy');
    expect(panel().querySelector<HTMLElement>('.editor-recipe__body')?.hidden).toBe(true);
    click(buttonNamed('Otwórz etap Gracze'));
    expect(opens).toEqual(['players']);
  });

  it('pick the places of a recipe on the map and make them with its rules', async () => {
    const { model, map } = await openRulesStage(rulesScript(), CHOICES);
    const places = model.main.script.places.length;
    click(card('waves'));
    expect(missing()).toBe('Brakuje: gdzie się pojawia, dokąd idzie.');
    const picks = [...panel().querySelectorAll<HTMLButtonElement>('.editor-recipe__pick')];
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
    expect(map.marks()?.places.map((place) => place.label)).toEqual(['Przystań', 'Cel fal']);
    expect(model.main.script.places).toHaveLength(places);
    expect(preview()).toEqual([
      'FalaCo 10 min: gracz 1 (czerwony) dostaje: 8 × soldier_bow_long w punkcie „Przystań”, grupa: „Fala”; potem wyślij grupę „Fala” do punktu „Cel fal”. Powtarzaj.',
    ]);
    click(buttonNamed('Utwórz reguły'));
    expect(model.main.script.places.slice(places).map((place) => place.label)).toEqual([
      'Przystań',
      'Cel fal',
    ]);
    expect(rulesOf(model).at(-1)).toMatchObject({ label: 'Fala', repeat: true });
  });
});
