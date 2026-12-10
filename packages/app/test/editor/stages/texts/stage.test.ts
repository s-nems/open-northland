// @vitest-environment jsdom

import type { EditorDocument } from '@open-northland/editor/model';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import { ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { editorDocument, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import { editorText } from '../../../../src/i18n/editor/index.js';
import { musicTrack, stubMedia, stubObjectUrls, testSoundPlayer } from '../../support/game-sounds.js';
import {
  buttonNamed,
  click,
  key,
  languageChip,
  NO_UPLOADS,
  openTextsStage,
  settled,
  stepName,
  stubTextsLayout,
  tabNamed,
} from '../../support/texts-stage.js';

/** The Texts stage over the texts fixture, whose English misses 8 texts, on „Teksty reguł” with
 *  English beside Polish. */
async function open(kind: EditorDocument['kind'] = 'scenario') {
  const { map } = textsFixture();
  const opened = await openTextsStage({ ...map, editor: { ...editorDocument(), kind } });
  click(tabNamed('Teksty reguł'));
  click(languageChip('English'));
  return opened;
}

/** The „Gdzie” of each listed row, in order. */
const places = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-texts__row')]
    .sort((a, b) => Number.parseFloat(a.style.top) - Number.parseFloat(b.style.top))
    .map((row) => row.querySelector('.editor-texts__where')?.textContent);
const countLine = () => document.querySelector('.editor-texts__count')?.textContent;
const chip = () => document.querySelector<HTMLElement>('.editor-texts__lang-main');
/** The field of the row whose „Gdzie” starts with `where`, in its `language` column. */
const cell = (where: string, language: string) => {
  const row = [...document.querySelectorAll('.editor-texts__row')].find((each) =>
    each.querySelector('.editor-texts__where')?.textContent?.startsWith(where),
  );
  const field = row?.querySelector<HTMLTextAreaElement>(`textarea[data-language="${language}"]`);
  if (field === undefined || field === null) throw new Error(`no ${language} field at ${where}`);
  return field;
};
/** Type `value` into a cell and leave it, which commits it. */
const commit = (field: HTMLTextAreaElement, value: string) => {
  field.value = value;
  field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
};

beforeEach(stubTextsLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The stored name a music option shows beside its words. */
const storedPiece = (option: Element): string | null | undefined =>
  option.querySelector('[class$="-detail"]')?.textContent;

describe('the Texts stage', () => {
  it('lists the texts of the rules and players, a skipped rule’s marked, and links a player and a rule', async () => {
    const { opened, openedPlayers } = await open();
    expect(places()).toEqual([
      'Gracz 0 (Eryk)Nazwa gracza',
      'Gracz 1 (Frankowie)Nazwa gracza',
      '#1 „Powitanie”Wiersz informacji',
      '#1 „Powitanie”Opis trybutu',
      '#1 „Powitanie”Imię postaci · i jeszcze 1 miejsce',
      '#1 „Powitanie”Cel misji',
      '#2 „Stary cel”Cel misji · reguła pominięta w grze',
      'Grupa nr 201Imię postaci',
    ]);
    const links = [...document.querySelectorAll('.editor-texts__link:not([hidden])')];
    click(links[1] as Element);
    expect(openedPlayers).toEqual([1]);
    click(links[2] as Element);
    expect(opened.map(({ rule }) => rule)).toEqual(['r1']);
  });

  it('leads from a people group’s name to its group', async () => {
    const { map } = textsFixture();
    const { script } = map.main;
    // Without the line that names the group with it, the name is the group's own.
    const folders = script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => ({
        ...rule,
        actions: rule.actions.filter((line) => line.kind !== 'namePerson'),
      })),
    }));
    const { openedThings } = await openTextsStage({
      ...map,
      main: { ...map.main, script: { ...script, folders } },
    });
    click(tabNamed('Teksty reguł'));
    const link = (where: string) =>
      [...document.querySelectorAll('.editor-texts__row')]
        .find((row) => row.querySelector('.editor-texts__where')?.textContent?.startsWith(where))
        ?.querySelector('.editor-texts__link:not([hidden])');
    click(link('Grupa nr 200') as Element);
    click(link('Grupa nr 201') as Element);
    expect(openedThings).toEqual([
      { kind: 'group', group: 'gp200' },
      { kind: 'group', group: 'gp201' },
    ]);
  });

  it('leads from a sub-map rule’s text to that rule, showing the sub-map', async () => {
    const { map } = textsFixture();
    const cave = map.subMaps.get(SUB_MAP);
    if (cave === undefined) throw new Error('the fixture has a sub-map');
    const [first, ...rest] = cave.script.folders;
    if (first === undefined) throw new Error('a script holds a folder');
    const script = ScriptDocument.parse({
      ...cave.script,
      folders: [
        {
          ...first,
          rules: [
            {
              id: 'r1',
              active: true,
              require: 'all',
              conditions: [{ kind: 'always' }],
              actions: [{ kind: 'showInfoText', seat: 'every', infoLine: 0, text: 't9' }],
            },
          ],
        },
        ...rest,
      ],
    });
    const texts = { ...cave.texts, texts: { ...cave.texts.texts, t9: { pol: 'W jaskini ciemno' } } };
    const { openedElsewhere } = await openTextsStage({
      ...map,
      subMaps: new Map([[SUB_MAP, { ...cave, script, texts }]]),
    });
    click(tabNamed('Teksty reguł'));
    const row = [...document.querySelectorAll('.editor-texts__row')].find((each) =>
      each.textContent?.includes('W jaskini ciemno'),
    );
    click(row?.querySelector('.editor-texts__link:not([hidden])') as Element);
    expect(openedElsewhere).toEqual([{ subMap: SUB_MAP, rule: 'r1' }]);
  });

  it('counts a paragraph of a converted page emptied in a language as missing on its chip', async () => {
    const { model } = await open();
    expect(chip()?.textContent).toBe('English8');
    const briefing = model.main.briefing;
    const pages = briefing.pages.map((page) =>
      'converted' in page
        ? {
            ...page,
            converted: { ...page.converted, eng: [{ kind: 'paragraph', style: 'body', words: '' } as const] },
          }
        : page,
    );
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts']);
    click(tabNamed('Mapa'));
    expect(chip()?.textContent).toBe('English9');
  });

  it('counts every paragraph of a converted page a language lacks, and says so under „Tylko brakujące” with the way there', async () => {
    const { model } = await open();
    const strings = model.main.texts;
    const all = Object.fromEntries(
      Object.entries(strings.texts).map(([id, words]) => [
        id,
        'pol' in words ? { ...words, ger: 'x' } : words,
      ]),
    );
    model.setDocument(null, 'texts', { ...strings, texts: all }, ['texts']);
    click(tabNamed('Mapa'));
    const german = () =>
      [...document.querySelectorAll<HTMLElement>('.editor-texts__lang-main')].find((each) =>
        each.textContent?.startsWith('Deutsch'),
      );
    // The converted page holds Polish and English: its one paragraph is missing in German.
    const before = Number(/\d+/.exec(german()?.textContent ?? '')?.[0]);
    click(tabNamed('Teksty reguł'));
    click(german() as Element);
    click(buttonNamed('Tylko brakujące'));
    expect(document.querySelector('.editor-texts__pagesline')?.textContent).toContain(
      '1 akapit odpraw czeka na tłumaczenie po niemiecku.',
    );
    click(buttonNamed('Pokaż pierwszy'));
    expect(tabNamed('Odprawy').getAttribute('aria-selected')).toBe('true');
    click(buttonNamed('Zacznij tłumaczenie z układu: Polski'));
    expect(Number(/\d+/.exec(german()?.textContent ?? '')?.[0])).toBe(before);
  });

  it('walks the language chips with the arrows as one tab stop, and removes one with Delete', async () => {
    const { model } = await open();
    const strings = model.main.texts;
    const texts = { ...strings.texts, t1: { ...strings.texts.t1, ger: 'Baue eine Siedlung' } };
    model.setDocument(null, 'texts', { ...strings, texts }, ['texts']);
    click(tabNamed('Mapa'));
    const chips = () => [...document.querySelectorAll<HTMLElement>('.editor-texts__lang-main')];
    expect(chips().map((each) => [each.querySelector('b')?.textContent, each.tabIndex])).toEqual([
      ['English', 0],
      ['Deutsch', -1],
    ]);
    expect(
      [...document.querySelectorAll<HTMLElement>('.editor-texts__lang-remove')].map((each) => each.tabIndex),
    ).toEqual([-1, -1]);
    chips()[0]?.focus();
    key(chips()[0] as Element, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(chips()[1]);
    expect(chips().map((each) => each.tabIndex)).toEqual([-1, 0]);
    key(chips()[1] as Element, { key: 'Delete' });
    expect(document.querySelector('dialog')?.textContent).toContain('Deutsch');
  });

  it('shows the required language always and at most one more beside it, the open tab staying', async () => {
    const { model } = await open();
    const strings = model.main.texts;
    const texts = { ...strings.texts, t1: { ...strings.texts.t1, ger: 'Baue eine Siedlung' } };
    model.setDocument(null, 'texts', { ...strings, texts }, ['texts']);
    await settled();
    const pressed = () =>
      [
        ...document.querySelectorAll(
          '.editor-texts__lang--required[aria-pressed="true"] b, .editor-texts__langs [aria-pressed="true"] b',
        ),
      ].map((name) => name.textContent);
    const heads = () =>
      [...document.querySelectorAll('.editor-texts__headcell')].map((head) => head.textContent);
    expect(pressed()).toEqual(['Polski', 'English']);
    click(tabNamed('Odprawy'));
    click(languageChip('Deutsch'));
    expect(pressed()).toEqual(['Polski', 'Deutsch']);
    expect(tabNamed('Odprawy').getAttribute('aria-selected')).toBe('true');
    click(languageChip('Deutsch'));
    expect(pressed()).toEqual(['Polski']);
    click(document.querySelector('.editor-texts__lang--required') as Element);
    expect(pressed()).toEqual(['Polski']);
    expect(tabNamed('Odprawy').getAttribute('aria-selected')).toBe('true');
    click(tabNamed('Teksty reguł'));
    expect(heads()).toEqual(['Gdzie', 'Polski wymagany']);
    click(languageChip('English'));
    expect(heads()).toEqual(['Gdzie', 'Polski wymagany', 'English']);
    click(tabNamed('Mapa'));
    click(tabNamed('Teksty reguł'));
    expect(pressed()).toEqual(['Polski', 'English']);
  });

  it('lists the texts the language beside misses under „Tylko brakujące”, the count the same as the list', async () => {
    await open();
    click(buttonNamed('Tylko brakujące'));
    expect(countLine()).toBe('Brakuje 8 tekstów po angielsku, w tym 5 poza regułami.');
    expect(places()).toHaveLength(8);
    click(chip() as Element);
    expect(countLine()).toBe('8 tekstów reguł i graczy.');
  });

  it('commits a cell as one undo step and keeps its row in the missing list', async () => {
    const { model, history } = await open();
    click(buttonNamed('Tylko brakujące'));
    commit(cell('Gracz 1', 'eng'), ' Franks ');
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie', eng: 'Franks' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.translation', params: {} });
    expect(places()).toHaveLength(8);
    expect(cell('Gracz 1', 'eng').value).toBe('Franks');
    expect(chip()?.textContent).toBe('English7');
    history.undo();
    await settled();
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie' });
    expect(chip()?.textContent).toBe('English8');
  });

  it('lists what another stage changed once it opens, not while closed', async () => {
    const { history, stage } = await open();
    click(buttonNamed('Tylko brakujące'));
    commit(cell('Gracz 1', 'eng'), 'Franks');
    stage.left();
    history.undo();
    await settled();
    expect(chip()?.textContent).toBe('English7');
    stage.opened();
    expect(chip()?.textContent).toBe('English8');
  });

  it('renames the map from the top bar as a step of the stage, marking its translation „do sprawdzenia”', async () => {
    const { model, history, stage } = await open();
    const required = model.meta.language;
    const before = model.meta.title[required];
    stage.renameMap(' Nowa dolina ');
    expect(model.meta.title[required]).toBe('Nowa dolina');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.mapName', params: {} });
    click(tabNamed('Mapa'));
    expect(document.querySelector('.editor-texts__map .editor-texts__stale')?.textContent).toBe(
      'do sprawdzenia',
    );
    history.undo();
    expect(model.meta.title[required]).toBe(before);
  });

  it('marks a translation „do sprawdzenia” once its required text changed, until written anew', async () => {
    await open();
    commit(cell('Gracz 0', 'pol'), 'Eryk Rudy');
    const stale = () =>
      cell('Gracz 0', 'eng').parentElement?.querySelector('.editor-texts__stale')?.textContent;
    expect(stale()).toBe('do sprawdzenia');
    commit(cell('Gracz 0', 'eng'), 'Eric the Red');
    expect(stale()).toBeUndefined();
  });

  it('walks a row with Tab and a column with Enter, and puts the stored text back on Esc', async () => {
    await open();
    const first = cell('Gracz 0', 'eng');
    first.focus();
    key(first, { key: 'Tab' });
    expect(document.activeElement).toBe(cell('Gracz 1', 'pol'));
    key(document.activeElement as Element, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(first);
    key(first, { key: 'Enter' });
    expect(document.activeElement).toBe(cell('Gracz 1', 'eng'));
    key(document.activeElement as Element, { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(first);
    first.value = 'Erik';
    key(first, { key: 'Escape' });
    expect([first.value, document.activeElement]).toEqual(['Eric', first]);
  });

  it('is one tab stop, the first missing cell while „Tylko brakujące” is on', async () => {
    await open();
    const stops = () => [...document.querySelectorAll<HTMLElement>('.editor-texts__rows [tabindex="0"]')];
    expect(stops()).toEqual([cell('Gracz 0', 'pol')]);
    click(buttonNamed('Tylko brakujące'));
    expect(stops()).toHaveLength(1);
    expect(stops()[0]?.closest('[data-missing]')).not.toBeNull();
  });

  it('keeps a text a field cannot show whole until the author types over it, and tags it', async () => {
    const { model, history } = await open();
    const entry = mapTexts(model)
      .entries()
      .find(({ place }) => place.kind === 'record' && place.subMap === null && place.text === 't4');
    if (entry === undefined) throw new Error('no t4');
    commitTextEdit(model, history, setText(model, entry, 'eng', 'Fr\u202eanks\nof the west'));
    await settled();
    const field = cell('Gracz 1', 'eng');
    expect(field.parentElement?.querySelector('.editor-texts__stale')?.textContent).toBe('ukryte znaki');
    field.focus();
    key(field, { key: 'Enter' });
    expect(model.main.texts.texts.t4?.eng).toBe('Fr\u202eanks\nof the west');
  });

  it('finds a text by its words without diacritics, and Esc clears the search', async () => {
    await open();
    const search = document.querySelector('.editor-texts__search input') as HTMLInputElement;
    search.value = 'bron';
    search.dispatchEvent(new Event('input'));
    expect(places()).toEqual(['Grupa nr 201Imię postaci']);
    key(search, { key: 'Escape' });
    expect(places()).toHaveLength(8);
  });

  it('says so when a search finds no text', async () => {
    await open();
    const search = document.querySelector('.editor-texts__search input') as HTMLInputElement;
    const note = document.querySelector<HTMLElement>('.editor-texts__nomatch');
    expect(note?.hidden).toBe(true);
    search.value = 'qqq';
    search.dispatchEvent(new Event('input'));
    expect(places()).toEqual([]);
    expect(note?.hidden).toBe(false);
    expect(note?.textContent).toBe(
      'Żaden tekst nie pasuje do wyszukiwania. Tekstu stron odprawy szukaj w zakładce Odprawy.',
    );
    key(search, { key: 'Escape' });
    expect(note?.hidden).toBe(true);
  });

  it('lists in „Nieużywane” what the game will not show, and drops a text nothing names', async () => {
    const { model } = await open();
    click(buttonNamed('Nieużywane'));
    expect(places()).toEqual([
      'Gracz 0 (Eryk)Krótka nazwa gracza',
      '#2 „Stary cel”Cel misji · reguła pominięta w grze',
      'nic go nie używaNieużywany tekst',
      'nic go nie używaNieużywany tekst',
    ]);
    click(document.querySelector('.editor-texts__actions button:not([hidden])') as Element);
    expect(Object.keys(model.main.texts.texts)).not.toContain('t12');
  });

  it('opens a rule text the Rules stage asks for on its row, the keyboard in the second language', async () => {
    const { stage } = await open();
    click(buttonNamed('Nieużywane'));
    const search = document.querySelector('.editor-texts__search input') as HTMLInputElement;
    search.value = 'gracz';
    search.dispatchEvent(new Event('input'));
    stage.openText(null, 't8');
    expect(search.value).toBe('');
    expect(places()).toHaveLength(8);
    expect(document.activeElement).toBe(cell('#2 „Stary cel”', 'eng'));
  });

  it('opens what an undo of its own step changed, pressed from elsewhere: the cell, or the map name', async () => {
    const { model, history, stage } = await open();
    commit(cell('Gracz 1', 'eng'), 'Franks');
    click(tabNamed('Mapa'));
    // The step is undone from another stage, which leaves the keyboard nowhere here.
    (document.activeElement as HTMLElement | null)?.blur();
    stage.travelled(stepName(history.undo()));
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie' });
    expect(document.activeElement).toBe(cell('Gracz 1', 'eng'));
    click(tabNamed('Mapa'));
    const name = document.querySelector<HTMLInputElement>('.editor-texts__map input');
    if (name === null) throw new Error('no name field');
    name.value = 'Fjordheim';
    name.dispatchEvent(new Event('change'));
    click(tabNamed('Teksty reguł'));
    stage.travelled(stepName(history.undo()));
    expect([document.activeElement, name.value]).toEqual([name, 'Fiord']);
  });

  it('shows a redone text in the cell its undo left the keyboard on', async () => {
    const { model, history, stage } = await open();
    commit(cell('Gracz 1', 'eng'), 'Franks');
    stage.travelled(stepName(history.undo()));
    expect(document.activeElement).toBe(cell('Gracz 1', 'eng'));
    stage.travelled(stepName(history.redo()));
    await settled();
    expect([model.main.texts.texts.t4?.eng, cell('Gracz 1', 'eng').value]).toEqual(['Franks', 'Franks']);
  });

  it('adds a language for the session as an undo step, and asks before removing one with texts', async () => {
    const { history } = await open();
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Deutsch'));
    const chips = () =>
      [...document.querySelectorAll('.editor-texts__lang-main b')].map((name) => name.textContent);
    expect(chips()).toEqual(['English', 'Deutsch']);
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.newLanguage',
      params: { language: 'Deutsch' },
    });
    history.undo();
    expect(chips()).toEqual(['English']);

    click(document.querySelector('.editor-texts__lang-remove') as Element);
    const dialog = document.querySelector('dialog');
    expect(dialog?.textContent).toContain('Zniknie 8 przetłumaczonych tekstów.');
    click(buttonNamed('Usuń język'));
    expect(chips()).toEqual([]);
    history.undo();
    await settled();
    expect(chips()).toEqual(['English']);
  });

  it('writes a cell in the language its column shows now, and adds languages more than once', async () => {
    const { model } = await open();
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Deutsch'));
    commit(cell('Gracz 1', 'ger'), 'Franken');
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie', ger: 'Franken' });
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Italiano'));
    commit(cell('Gracz 1', 'ita'), 'Franchi');
    expect(model.main.texts.texts.t4?.ita).toBe('Franchi');
  });

  it('undoes a removed language with its texts, then its translation, then the language itself', async () => {
    const { model, history } = await open();
    const chips = () =>
      [...document.querySelectorAll('.editor-texts__lang-main b')].map((name) => name.textContent);
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Deutsch'));
    commit(cell('Gracz 1', 'ger'), 'Franken');
    click(document.querySelectorAll('.editor-texts__lang-remove')[1] as Element);
    click(buttonNamed('Usuń język'));
    expect([chips(), model.main.texts.texts.t4?.ger]).toEqual([['English'], undefined]);
    history.undo();
    await settled();
    expect([chips(), model.main.texts.texts.t4?.ger]).toEqual([['English', 'Deutsch'], 'Franken']);
    history.undo();
    await settled();
    expect([chips(), model.main.texts.texts.t4?.ger]).toEqual([['English', 'Deutsch'], undefined]);
    history.undo();
    expect(chips()).toEqual(['English']);
  });

  it('picks and hides a second language from the compact picker menu and hides the language bar on Pliki', async () => {
    await open();
    const bar = document.querySelector<HTMLElement>('.editor-texts__langbar');
    const pick = document.querySelector<HTMLButtonElement>('.editor-texts__langpick');
    expect(bar?.hidden).toBe(false);
    expect(pick?.hidden).toBe(false);
    expect(pick?.textContent).toContain('English');
    click(pick as Element);
    const choices = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-texts__langchoice')];
    expect(choices().map((each) => each.querySelector('b')?.textContent)).toEqual([
      'Tylko Polski',
      'English',
    ]);
    click(choices()[0] as Element);
    expect(pick?.getAttribute('aria-pressed')).toBe('false');
    expect(pick?.textContent).toContain('Tłumaczenia (1)');
    click(tabNamed('Pliki'));
    expect(bar?.hidden).toBe(true);
    click(tabNamed('Mapa'));
    expect(bar?.hidden).toBe(false);
    // Removing an empty last optional language from the compact menu keeps focus on „Dodaj język”.
    click(document.querySelector('.editor-texts__lang-remove') as Element);
    click(buttonNamed('Usuń język'));
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Deutsch'));
    click(pick as Element);
    click(document.querySelector('.editor-texts__langmenu .editor-texts__lang-remove') as Element);
    expect(pick?.hidden).toBe(true);
    expect(document.activeElement).toBe(buttonNamed('Dodaj język'));
  });
});

describe('the „Mapa” tab', () => {
  /** The tab's field whose label starts with `label`. */
  const field = (label: string) => {
    const found = [
      ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        '.editor-texts__map :is(input, textarea)',
      ),
    ].find(
      (control) =>
        control.getAttribute('aria-label')?.startsWith(label) === true ||
        control.placeholder.startsWith(label),
    );
    if (found === undefined) throw new Error(`no field ${label}`);
    return found;
  };
  const change = (control: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    control.value = value;
    control.dispatchEvent(new Event('change'));
  };

  it('writes the name, keeps a name the map must have, and takes the stored text back', async () => {
    const { model, history } = await open();
    click(tabNamed('Mapa'));
    const name = field('Nazwa mapy, Polski');
    change(name, '  Fiord Zachodni ');
    expect([model.meta.title.pol, name.value]).toEqual(['Fiord Zachodni', 'Fiord Zachodni']);
    expect(history.nextUndo?.name.key).toBe('texts.steps.mapName');
    change(field('Nazwa mapy, English'), '');
    change(name, '');
    expect([model.meta.title, name.value]).toEqual([{ pol: 'Fiord Zachodni' }, 'Fiord Zachodni']);
    expect(document.querySelector('.editor-texts__card h4')?.textContent).toBe('Fiord Zachodni');
    // Characters a reader does not see make no name; in a name they stay, as the top bar keeps them.
    change(name, '\u200b\u200f');
    expect(model.meta.title).toEqual({ pol: 'Fiord Zachodni' });
    change(name, '\u200fשלום');
    expect(model.meta.title.pol).toBe('\u200fשלום');
  });

  it('shows an undo and a redo of the name in its field the keyboard stays in', async () => {
    const { history, stage } = await open();
    click(tabNamed('Mapa'));
    const name = field('Nazwa mapy, Polski');
    name.focus();
    change(name, 'Fiord Zachodni');
    stage.travelled(stepName(history.undo()));
    expect([document.activeElement, name.value]).toEqual([name, 'Fiord']);
    stage.travelled(stepName(history.redo()));
    expect(name.value).toBe('Fiord Zachodni');
  });

  it('writes the author and the music piece, each one undo step', async () => {
    const { model, history } = await open();
    // jsdom lacks the popover API the dropdown opens with.
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
    click(tabNamed('Mapa'));
    change(field('na przykład'), ' Sigrid ');
    expect([model.meta.author, history.nextUndo?.name.key]).toEqual([
      { name: 'Sigrid' },
      'texts.steps.author',
    ]);
    click(document.querySelector('.editor-texts__music button') as Element);
    click(
      [...document.querySelectorAll('[role="option"]')].find(
        (option) => storedPiece(option) === 'missionViking1',
      ) as Element,
    );
    expect([model.meta.listing.music, history.nextUndo?.name.key]).toEqual([
      'missionViking1',
      'texts.steps.music',
    ]);
    // The sub-map's own line writes only its piece.
    const lines = document.querySelectorAll('.editor-texts__musicrow');
    expect(lines[1]?.querySelector('.editor-texts__musicname')?.textContent).toBe('Jaskinia');
    click(lines[1]?.querySelector('button') as Element);
    click(
      [...(lines[1]?.querySelectorAll('[role="option"]') ?? [])].find(
        (option) => storedPiece(option) === 'missionFranken1',
      ) as Element,
    );
    expect([model.meta.subMaps[0]?.music, model.meta.listing.music, history.nextUndo?.name.key]).toEqual([
      'missionFranken1',
      'missionViking1',
      'texts.steps.subMapMusic',
    ]);
  });

  it('plays the chosen music piece from its button, and stops it for another piece, a tab or a stage', async () => {
    const media = stubMedia();
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
    const { map } = textsFixture();
    const tracks = {
      mission_viking1_standard: musicTrack('mission_viking1_standard.ogg'),
      theme_viking_neutral: musicTrack('theme_viking_neutral.ogg'),
    };
    const { stage, words } = await openTextsStage(map, NO_UPLOADS, testSoundPlayer([], tracks));
    const listen = () => document.querySelector<HTMLButtonElement>('.editor-texts__music .editor-preview');
    // The music manifest answers, then the play.
    const played = () => new Promise((resolve) => setTimeout(resolve));
    const choose = (piece: string) => {
      click(document.querySelector('.editor-texts__music button') as Element);
      click(
        [...document.querySelectorAll('[role="option"]')].find(
          (option) => storedPiece(option) === piece,
        ) as Element,
      );
    };
    click(tabNamed('Mapa'));
    expect([listen()?.getAttribute('aria-disabled'), listen()?.dataset.tip]).toEqual([
      'true',
      words.texts.map.musicNoPiece,
    ]);
    choose('missionViking1');
    // The button names the piece as the dropdown does.
    expect(listen()?.getAttribute('aria-label')).toContain('Wikingowie: misja 1');
    click(listen() as HTMLButtonElement);
    await played();
    expect(media.playing()?.getAttribute('src')).toMatch(/mission_viking1_standard\.ogg$/);
    choose('cultureViking');
    expect(media.playing()).toBeNull();
    click(listen() as HTMLButtonElement);
    await played();
    expect(media.playing()?.getAttribute('src')).toMatch(/theme_viking_neutral\.ogg$/);
    click(tabNamed('Teksty reguł'));
    expect(media.playing()).toBeNull();
    click(tabNamed('Mapa'));
    click(listen() as HTMLButtonElement);
    await played();
    stage.left();
    expect(media.playing()).toBeNull();
  });

  it('offers the map’s recordings as its music, and plays the chosen one from the same button', async () => {
    const media = stubMedia();
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    stubObjectUrls();
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
    const recording = { type: 'audio/ogg' as const, bytes: new Uint8Array([1]) };
    const { model, history } = await openTextsStage(
      textsFixture().map,
      NO_UPLOADS,
      testSoundPlayer([], {}, () => recording),
    );
    click(tabNamed('Mapa'));
    const line = document.querySelector('.editor-texts__musicrow') as Element;
    click(line.querySelector('.on-res-select-btn') as Element);
    const options = [...line.querySelectorAll('[role="option"]')];
    const groups = [...line.querySelectorAll('[class$="-group-label"]')].map((each) => each.textContent);
    expect(groups).toEqual(['Nagrania mapy', 'Muzyka gry']);
    // The fixture's two recordings, under the names their pages give them.
    click(options[1] as Element);
    expect([model.meta.listing.music, history.nextUndo?.name.key]).toEqual([
      { recording: '1111111111111111' },
      'texts.steps.music',
    ]);
    const note = line.querySelector('.editor-note:not([hidden])')?.textContent;
    expect(note).toContain('w kółko');
    click(line.querySelector('.editor-preview') as Element);
    await new Promise((resolve) => setTimeout(resolve));
    expect(media.playing()?.getAttribute('src')).toBe('blob:0');
  });

  it('changes the kind after asking, as one step whose undo gives back the very documents', async () => {
    const { model, history, words } = await open();
    click(tabNamed('Mapa'));
    const { meta, editor } = model;
    const script = model.main.script;
    const pressed = () => document.querySelector('.editor-texts__kind [aria-pressed="true"]')?.textContent;
    expect(pressed()).toBe('Scenariusz');
    click(buttonNamed('Potyczka'));
    const dialog = document.querySelector('dialog');
    expect(dialog?.getAttribute('aria-label')).toBe('Zmienić rodzaj mapy na: Potyczka?');
    expect(dialog?.textContent).toContain(
      'Mapa trafia też na listę „Multiplayer” i dostaje ustawienia pokoju.',
    );
    expect(document.activeElement?.textContent).toBe('Anuluj');
    click(buttonNamed('Zmień na: Potyczka'));
    expect(model.editor.kind).toBe('skirmish');
    expect(editorText(words, stepName(history.nextUndo))).toBe('zmiana rodzaju mapy: Potyczka');
    await settled();
    expect(pressed()).toBe('Potyczka');
    history.undo();
    expect([model.meta, model.editor, model.main.script]).toEqual([meta, editor, script]);
    expect(model.editor).toBe(editor);
    expect(model.main.script).toBe(script);
  });

  it('gives the keys back as the kind dialog closes, before the browser says it closed', async () => {
    const { stage } = await open();
    click(tabNamed('Mapa'));
    // A browser fires a dialog's close event a task after it closed.
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      setTimeout(() => this.dispatchEvent(new Event('close')));
    };
    click(buttonNamed('Potyczka'));
    expect(stage.openPopover()).toBeDefined();
    click(buttonNamed('Zmień na: Potyczka'));
    expect(stage.openPopover()).toBeUndefined();
  });
});
