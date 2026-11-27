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
  pickChoice,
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
  goods: [
    { slug: 'gold', name: 'Złoto' },
    { slug: 'wood', name: 'Drewno' },
  ],
  tributeGoods: [{ slug: 'wood', name: 'Drewno', group: false }],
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
    expect([panel().hidden, form()?.hidden]).toEqual([false, true]);
    const cards = [...panel().querySelectorAll('.editor-recipes__card')];
    expect(cards.map((each) => each.querySelector('b')?.textContent)).toEqual([
      'Odprawa na start',
      'Porażka po śmierci postaci',
      'Fale ataków',
      'Cel z nagrodą',
      'Sklep: trybut za nagrodę',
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
    // The attacker is the first computer seat with units; the men and both points wait for the author.
    expect(panel().querySelector('[data-key="recipe.waves.attacker"]')?.textContent).toBe(
      'gracz 1 (czerwony)',
    );
    expect(missing()).toBe('Brakuje: wojsko, gdzie się pojawia, dokąd idzie.');
    pickChoice('recipe.waves.troop.add', 'Łucznik', panel());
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

  it('write an objective with its text, what it asks and its reward', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('objective'));
    // No good is a sensible default: what is asked and the reward wait for the author's choice.
    expect(missing()).toBe('Brakuje: tekst celu, towar, nagroda.');
    type('recipe.objective.text', 'Miej 60 mieszkańców');
    pickChoice('recipe.objective.ask', 'Miej mieszkańców', panel());
    pickChoice('recipe.reward.good', 'Złoto', panel());
    expect(missing()).toBe('');
    expect(preview()).toEqual([
      'CelGdy gracz 0 (niebieski) ma co najmniej 50 mieszkańców: włóż do magazynów gracza 0 (niebieski): 20 × gold. Raz.',
    ]);
    click(buttonNamed('Utwórz reguły'));
    expect(rulesOf(model).at(-1)).toMatchObject({
      visible: true,
      conditions: [{ op: 'Population', player: 0, amount: 50 }],
      actions: [{ op: 'AddGoodsToAnyStock', player: 0, good: 'gold', amount: 20 }],
    });
  });

  it('write a shop that opens its tribute with the price and rewards the payment', async () => {
    const { model } = await openRulesStage(rulesScript(), CHOICES);
    click(card('shop'));
    expect(missing()).toBe('Brakuje: opis trybutu, cena, nagroda.');
    type('recipe.shop.text', 'Złoto za drewno');
    pickChoice('recipe.shop.price.add', 'Drewno', panel());
    pickChoice('recipe.reward.good', 'Złoto', panel());
    click(buttonNamed('Utwórz reguły'));
    const [opening, paid] = model.main.script.folders.at(-1)?.rules ?? [];
    const tribute = model.main.script.tributes.at(-1)?.id;
    expect(opening?.actions.slice(1)).toEqual([
      { op: 'AddTributeGoods', tribute, good: 'wood', amount: 50 },
      { op: 'ActivateMission', rule: paid?.id },
    ]);
    expect(paid).toMatchObject({ conditions: [{ op: 'PayTribute', tribute }] });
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

  it('refuse a wave of more men than one brings, saying why', async () => {
    await openRulesStage(rulesScript(), CHOICES);
    click(card('waves'));
    pickChoice('recipe.waves.troop.add', 'Łucznik', panel());
    pickChoice('recipe.waves.troop.add', 'Miecznik', panel());
    for (const [at, amount] of [
      ['0', '500'],
      ['1', '1'],
    ] as const) {
      const field = panel().querySelector<HTMLInputElement>(`[data-key="recipe.waves.troop.${at}"]`);
      if (field === null) throw new Error('no amount');
      field.value = amount;
      field.dispatchEvent(new Event('change'));
    }
    expect(missing()).toContain('wojsko');
    const note = [...panel().querySelectorAll<HTMLElement>('.editor-fieldnote')].find(
      (node) => !node.hidden && node.textContent === 'Fala przynosi najwyżej 500 ludzi.',
    );
    expect(note).toBeDefined();
  });

  it('keep the keyboard off the page body when a tab hides the pick it armed', async () => {
    const { map } = await openRulesStage(rulesScript(), CHOICES);
    click(card('waves'));
    const pick = panel().querySelector<HTMLButtonElement>('.editor-recipe__pick');
    pick?.focus();
    if (pick !== null) click(pick);
    expect(map.armed()).not.toBeNull();
    const places = [...document.querySelectorAll('.editor-rules .on-tab')].find((tab) =>
      tab.textContent?.startsWith('Miejsca'),
    );
    if (places === undefined) throw new Error('no tab');
    click(places);
    // The pick ended with the tab, and the keyboard stands on the tab it opened.
    expect(map.armed()).toBeNull();
    expect(document.activeElement?.closest('[hidden]')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });
});
