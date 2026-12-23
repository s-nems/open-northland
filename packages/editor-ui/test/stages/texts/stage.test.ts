// @vitest-environment jsdom

import type { EditorDocument } from '@open-northland/editor/model';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorDocument } from '../../../../editor/test/fixtures/map.js';
import { textsFixture } from '../../../../editor/test/fixtures/texts.js';
import { editorText } from '../../../src/i18n/index.js';
import {
  buttonNamed,
  click,
  key,
  languageChip,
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

  it('hands the keyboard to the filter once the last text listed was dropped', async () => {
    const { model } = await open();
    click(buttonNamed('Nieużywane'));
    const search = document.querySelector<HTMLInputElement>('.editor-texts__search input');
    if (search === null) throw new Error('no search');
    search.value = Object.values(model.main.texts.texts.t12 ?? {})[0] ?? '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(places()).toHaveLength(1);
    const drop = document.querySelector<HTMLButtonElement>('.editor-texts__actions button:not([hidden])');
    drop?.focus();
    drop?.click();
    expect([places(), document.activeElement]).toEqual([[], buttonNamed('Nieużywane')]);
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

  it('offers a language to add no more once a redo added it under the open list', async () => {
    const { history } = await open();
    const offered = () =>
      [...document.querySelectorAll('.editor-texts__addchoice')].map((choice) => choice.textContent);
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Deutsch'));
    history.undo();
    click(buttonNamed('Dodaj język'));
    expect(offered()).toContain('Deutsch');
    history.redo();
    expect(offered()).not.toContain('Deutsch');
    expect(document.activeElement?.contains(document.querySelector('.editor-texts__addlist'))).toBe(true);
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
    const refusal = name.closest('.editor-texts__pair')?.querySelector<HTMLElement>('.editor-fieldnote');
    expect(refusal?.textContent).toBe('Mapa musi mieć nazwę: zostaje poprzednia.');
    expect(document.querySelector('.editor-texts__card h4')?.textContent).toBe('Fiord Zachodni');
    // Characters a reader does not see make no name; in a name they stay, as the top bar keeps them.
    change(name, '\u200b\u200f');
    expect(model.meta.title).toEqual({ pol: 'Fiord Zachodni' });
    change(name, '\u200fשלום');
    expect([model.meta.title.pol, refusal?.hidden]).toEqual(['\u200fשלום', true]);
  });

  it('says why the last name of a mode or a sub-map stays when it is emptied', async () => {
    const { model, toasts } = await open();
    const refusal = 'Nazwa nie może być pusta.';
    const { mode } = model.meta.listing;
    click(tabNamed('Mapa'));
    change(field('Nazwa trybu, English'), '');
    const name = field('Nazwa trybu, Polski');
    change(name, ' ');
    expect(model.meta.listing.mode?.title).toEqual({ pol: mode?.title.pol });
    expect(name.closest('.editor-texts__pair')?.querySelector('.editor-fieldnote')?.textContent).toBe(
      refusal,
    );

    click(tabNamed('Teksty reguł'));
    click(buttonNamed('Tylko brakujące'));
    const title = model.meta.subMaps[0]?.title;
    commit(cell('Mapa podrzędna „Jaskinia”Nazwa', 'pol'), '');
    expect(model.meta.subMaps[0]?.title).toEqual(title);
    expect(toasts.at(-1)).toBe(refusal);
  });

  it('writes the author and the music piece, each one undo step', async () => {
    const { model, history } = await open();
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
});
