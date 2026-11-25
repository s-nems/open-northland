// @vitest-environment jsdom

import type { MetaDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { textsFixture } from '../../../../../../editor/test/fixtures/texts.js';
import { createTextsStage, type TextsStage } from '../../../../../src/entries/editor/stages/texts/stage.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** Design px the table's view is tall: every row of the fixture fits. */
const VIEW_HEIGHT = 900;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: TextsStage;
  /** The rules the stage asked the Rules stage to open. */
  readonly opened: readonly string[];
}

/** The Texts stage over the texts fixture, whose English misses 8 texts, on „Teksty reguł”. */
async function open(kind: MetaDocument['kind'] = 'scenario'): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { map } = textsFixture();
  const model = openMapModel({ ...map, meta: { ...map.meta, kind } });
  const history = createHistory();
  const opened: string[] = [];
  const stage = createTextsStage({
    words,
    model,
    history,
    frame: () => document.body,
    scale: () => 1,
    openRule: (rule) => opened.push(rule),
    toast: () => {},
  });
  document.body.append(stage.element);
  click(tabNamed('Teksty reguł'));
  return { words, model, history, stage, opened };
}

const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const tabNamed = (name: string) => {
  const found = [...document.querySelectorAll('.on-tab')].find((tab) => tab.textContent?.startsWith(name));
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
};
const buttonNamed = (name: string) => {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
};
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
const settled = () => Promise.resolve();

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Texts stage', () => {
  it('says so on a map whose texts the editor does not read yet', async () => {
    const words = await loadEditorMessages('pol');
    const stage = createTextsStage({
      words,
      model: null,
      history: createHistory(),
      frame: () => document.body,
      scale: () => 1,
      openRule: () => {},
      toast: () => {},
    });
    expect(stage.element.textContent).toContain(words.texts.unavailable);
  });

  it('lists the texts of the rules and players, a skipped rule’s marked, and links a rule', async () => {
    const { opened } = await open();
    expect(places()).toEqual([
      'Gracz 0Nazwa gracza',
      'Gracz 1Nazwa gracza',
      '#1 „Powitanie”Wiersz informacji',
      '#1 „Powitanie”Opis trybutu',
      '#1 „Powitanie”Imię postaci · i jeszcze 1 miejsce',
      '#1 „Powitanie”Cel misji',
      '#2 „Stary cel”Cel misji · reguła pominięta w grze',
      'Dodatki: Dostawy uzbrojenia w czasieTytuł komunikatu',
    ]);
    click(document.querySelector('.editor-texts__link:not([hidden])') as Element);
    expect(opened).toEqual(['r1']);
  });

  it('opens the missing texts of a language from its chip, the count the same as the list', async () => {
    await open();
    expect(chip()?.textContent).toBe('English8brakuje');
    click(chip() as Element);
    expect(countLine()).toBe('Brakuje 8 tekstów po angielsku, w tym 5 poza regułami.');
    expect(places()).toHaveLength(8);
    click(chip() as Element);
    expect(places()).toHaveLength(8);
    expect(countLine()).toBe('8 tekstów reguł i graczy.');
  });

  it('commits a cell as one undo step and keeps its row in the missing list', async () => {
    const { model, history } = await open();
    click(chip() as Element);
    commit(cell('Gracz 1', 'eng'), ' Franks ');
    expect(model.main.strings.texts.t4).toEqual({ pol: 'Frankowie', eng: 'Franks' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.translation', params: {} });
    expect(places()).toHaveLength(8);
    expect(cell('Gracz 1', 'eng').value).toBe('Franks');
    expect(chip()?.textContent).toBe('English7brakuje');
    history.undo();
    await settled();
    expect(model.main.strings.texts.t4).toEqual({ pol: 'Frankowie' });
    expect(chip()?.textContent).toBe('English8brakuje');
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
    click(chip() as Element);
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
    expect(model.main.strings.texts.t4?.eng).toBe('Fr\u202eanks\nof the west');
  });

  it('finds a text by its words without diacritics, and Esc clears the search', async () => {
    await open();
    const search = document.querySelector('.editor-texts__search input') as HTMLInputElement;
    search.value = 'bron';
    search.dispatchEvent(new Event('input'));
    expect(places()).toEqual(['Dodatki: Dostawy uzbrojenia w czasieTytuł komunikatu']);
    key(search, { key: 'Escape' });
    expect(places()).toHaveLength(8);
  });

  it('lists in „Nieużywane” what the game will not show, and drops a text nothing names', async () => {
    const { model } = await open();
    click(buttonNamed('Nieużywane'));
    expect(places()).toEqual([
      'Gracz 0Krótka nazwa gracza',
      '#2 „Stary cel”Cel misji · reguła pominięta w grze',
      'nic go nie używaNieużywany tekst',
      'nic go nie używaNieużywany tekst',
    ]);
    click(document.querySelector('.editor-texts__actions button:not([hidden])') as Element);
    expect(Object.keys(model.main.strings.texts)).not.toContain('t12');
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
    expect(model.main.strings.texts.t4).toEqual({ pol: 'Frankowie', ger: 'Franken' });
    click(buttonNamed('Dodaj język'));
    click(buttonNamed('Italiano'));
    commit(cell('Gracz 1', 'ita'), 'Franchi');
    expect(model.main.strings.texts.t4?.ita).toBe('Franchi');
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
    expect([chips(), model.main.strings.texts.t4?.ger]).toEqual([['English'], undefined]);
    history.undo();
    await settled();
    expect([chips(), model.main.strings.texts.t4?.ger]).toEqual([['English', 'Deutsch'], 'Franken']);
    history.undo();
    await settled();
    expect([chips(), model.main.strings.texts.t4?.ger]).toEqual([['English', 'Deutsch'], undefined]);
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
    expect(document.querySelector('.editor-texts__card h4')?.textContent).toBe('Fiord Zachodni');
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
      [...document.querySelectorAll('[role="option"]')].find((option) =>
        option.textContent?.startsWith('10:'),
      ) as Element,
    );
    expect([model.meta.listing.music, history.nextUndo?.name.key]).toEqual([10, 'texts.steps.music']);
  });

  it('folds author and music away on a skirmish', async () => {
    await open('skirmish');
    click(tabNamed('Mapa'));
    expect(field('na przykład').closest('details')).not.toBeNull();
  });
});
