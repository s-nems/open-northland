// @vitest-environment jsdom

import type { MapModel } from '@open-northland/editor/model';
import { assetIdOf, type MapDocuments, type Page, type PageId, type Rule } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorDocument } from '../../../../../editor/test/fixtures/map.js';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import {
  buttonNamed,
  choose,
  click,
  fakeFilms,
  fakeUploads,
  film as filmOutcome,
  key,
  languageChip,
  later,
  openTextsStage,
  picture,
  recording,
  settled,
  stepName,
  stubTextsLayout,
  tabNamed,
} from '../../../support/texts-stage.js';

const showsPage = (id: Rule['id'], label: string, pages: readonly PageId[]): Rule => ({
  id,
  label,
  active: true,
  require: 'all',
  conditions: [{ kind: 'always' }],
  actions: pages.map((page) => ({ kind: 'showPage', page, current: true })),
});

/** The texts fixture, whose main map holds the editor page „Wstęp” (`pg1`, its text not in English)
 *  and the converted page „Stara strona” (`pg2`) and whose sub-map „Jaskinia” holds „Strona 1”, with
 *  rule `r3` showing „Wstęp” twice and `r4` showing it once. */
function documents(): MapDocuments {
  const { map } = textsFixture();
  const script = map.main.script;
  const [first, ...rest] = script.folders;
  if (first === undefined) throw new Error('the fixture has a folder');
  const rules = [
    ...first.rules,
    showsPage('r3', 'Odprawa', ['pg1', 'pg1']),
    showsPage('r4', 'Znowu', ['pg1']),
  ];
  return { ...map, main: { ...map.main, script: { ...script, folders: [{ ...first, rules }, ...rest] } } };
}

/** The Texts stage over {@link documents} on „Odprawy”, English beside Polish. */
async function open() {
  const opened = await openTextsStage(documents());
  click(tabNamed('Odprawy'));
  click(languageChip('English'));
  return opened;
}

const rows = () =>
  [...document.querySelectorAll('.editor-pages__items > li')].map((item) =>
    item.classList.contains('editor-pages__heading')
      ? item.textContent
      : [...item.querySelectorAll('b, small:not([hidden]), span')].map((part) => part.textContent),
  );
const row = (label: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('.editor-pages__row')].find(
    (each) => each.querySelector('.editor-pages__name')?.textContent === label,
  );
  if (found === undefined) throw new Error(`no page ${label}`);
  return found;
};
const current = () =>
  document.querySelector('.editor-pages__row[aria-current="true"] .editor-pages__name')?.textContent;
const nameField = () => document.querySelector<HTMLInputElement>('.editor-pages__name-field');
/** „Usuń” of the open page. */
const deleteButton = () => document.querySelector('.editor-pages__head .on-button:last-child') as Element;
/** The fields of the open page's sheet, top down: the base sheet's, or the second sheet's. */
const fields = (side: 'base' | 'beside' = 'base') => [
  ...document.querySelectorAll<HTMLElement>(
    `.editor-sheet__cell[data-side="${side}"]:not([hidden]) p.editor-sheet__field`,
  ),
];
/** The rows of the open page's sheet, top down. */
const lines = () => [
  ...document.querySelectorAll<HTMLElement>('.editor-sheet__page[data-side="base"] .editor-sheet__row'),
];
/** Puts the caret in `field` at character `at`. */
const caret = (field: HTMLElement, at: number) => {
  field.focus();
  const range = document.createRange();
  const node = field.firstChild;
  if (node === null) range.setStart(field, 0);
  else range.setStart(node, at);
  range.collapse(true);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};
const caretAt = (field: HTMLElement) => {
  const range = document.getSelection()?.getRangeAt(0);
  return range !== undefined && field.contains(range.startContainer) ? range.startOffset : null;
};
/** Types `text` over what `field` holds, the caret at `at`. */
const type = (field: HTMLElement, text: string, at = text.length) => {
  field.focus();
  field.textContent = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  caret(field, at);
};
const leave = (field: HTMLElement) => field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
const press = (field: HTMLElement, pressed: string, init: KeyboardEventInit = {}) =>
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: pressed, bubbles: true, cancelable: true, ...init }),
  );
const paste = (field: HTMLElement, text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
  field.dispatchEvent(event);
};
/** A control of the sheet's toolbar by its name. */
const tool = (name: string) => {
  const found = document.querySelector<HTMLElement>(`.editor-sheet__toolbar [aria-label="${name}"]`);
  if (found === null) throw new Error(`no tool ${name}`);
  return found;
};
const styleSelect = () => document.querySelector('.editor-sheet__style') as HTMLSelectElement;
/** The speaker's name field the open page's sheet shows, on the base sheet or the second one. */
const who = (side: 'base' | 'beside' = 'base') =>
  document.querySelector<HTMLElement>(
    `.editor-sheet__cell[data-side="${side}"]:not([hidden]) .editor-sheet__who:not([hidden])`,
  );
const optionOf = (value: string) =>
  [...styleSelect().options].find((option) => option.value === value) as HTMLOptionElement;
const pick = (select: HTMLSelectElement, value: string) => {
  select.focus();
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
/** The editor page `pg1` as its sheet reads: each block's kind, a text's Polish words after it. */
const layoutOf = (model: MapModel) => {
  const page = model.main.briefing.pages.find((each) => each.id === 'pg1');
  return (page !== undefined && 'layout' in page ? page.layout : []).map((block) =>
    block.kind === 'title' || block.kind === 'body'
      ? `${block.kind}:${model.main.texts.texts[block.text]?.pol ?? ''}`
      : block.kind === 'blank'
        ? `blank:${block.lines}`
        : block.kind,
  );
};
const blockOf = (model: MapModel, at: number) => {
  const page = model.main.briefing.pages.find((each) => each.id === 'pg1');
  return page !== undefined && 'layout' in page ? page.layout[at] : undefined;
};
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const pictureBlock = (id: string) => ({ kind: 'picture', asset: id }) as const;
type Converted = Extract<Page, { readonly converted: unknown }>['converted'];
/** A centred red title, two pictures and a view of the map in Polish, and the same blocks in English. */
const RICH_PAGE: Converted = {
  pol: [
    { kind: 'paragraph', style: 'title', words: 'Wyprawa', align: 'center', color: 'red' },
    pictureBlock(PICTURE),
    { kind: 'paragraph', style: 'body', words: 'Płyniemy na pułnoc.' },
    pictureBlock(VOICE_PL),
    { kind: 'views', views: [{ kind: 'node', hx: 4, hy: 4 }] },
  ],
  eng: [
    { kind: 'paragraph', style: 'title', words: 'Voyage' },
    pictureBlock(PICTURE),
    { kind: 'paragraph', style: 'body', words: 'We sail north.' },
    pictureBlock(VOICE_PL),
    { kind: 'views', views: [{ kind: 'node', hx: 4, hy: 4 }] },
  ],
};
/** Makes the converted page `pg2` hold `converted` and draws the tab again. */
function setConverted(model: MapModel, converted: Converted = RICH_PAGE): void {
  const briefing = model.main.briefing;
  const pages = briefing.pages.map(
    (each): Page => (each.id === 'pg2' ? { id: each.id, label: each.label, converted } : each),
  );
  model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts', 'assets']);
  click(tabNamed('Mapa'));
  click(tabNamed('Odprawy'));
}
/** Types `value` into `field` and leaves it: a name's field, or a field of the sheet. */
const change = (field: HTMLElement, value: string) => {
  if (field instanceof HTMLInputElement) {
    field.value = value;
    field.dispatchEvent(new Event('change'));
    return;
  }
  type(field, value);
  leave(field);
};
const pageIds = (documentsOf: { main: { briefing: { pages: readonly { id: string }[] } } }) =>
  documentsOf.main.briefing.pages.map((page) => page.id);
const shownPages = (script: { folders: readonly { rules: readonly Rule[] }[] }) =>
  script.folders
    .flatMap((folder) => folder.rules)
    .flatMap((rule) => rule.actions)
    .flatMap((line) => (line.kind === 'showPage' ? [line.page] : []));

beforeEach(stubTextsLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Odprawy tab', () => {
  it('lists the pages of every scope with their state and the rules that show them', async () => {
    await open();
    expect(rows()).toEqual([
      ['Wstęp', 'brakuje tłumaczenia: English', '2 reguły'],
      ['Stara strona', 'z przekonwertowanej mapy', 'bez reguł'],
      'Mapa podrzędna „Jaskinia”',
      ['Strona 1', 'brakuje tłumaczenia: English', 'bez reguł'],
    ]);
    expect(current()).toBe('Wstęp');
    expect(tabNamed('Odprawy').textContent).toBe('Odprawy3');
  });

  it('opens the recipe „Odprawa na start” in Reguły, and gives the keyboard back on the way back', async () => {
    const { openedThings, stage } = await open();
    const opening = buttonNamed('Odprawa na start');
    click(opening);
    expect(openedThings).toEqual([{ kind: 'recipes', recipe: 'opening' }]);
    stage.returned();
    expect(document.activeElement).toBe(opening);
  });

  it('walks the rows with the arrows as one tab stop', async () => {
    await open();
    row('Wstęp').focus();
    key(row('Wstęp'), { key: 'ArrowDown' });
    expect(current()).toBe('Stara strona');
    key(document.activeElement as Element, { key: 'End' });
    expect([current(), (document.activeElement as HTMLElement).textContent?.startsWith('Strona 1')]).toEqual([
      'Strona 1',
      true,
    ]);
    expect(document.querySelectorAll('.editor-pages__row[tabindex="0"]')).toHaveLength(1);
  });

  it('adds the next free „Strona n” as one undo step, the caret in its empty title over an empty paragraph', async () => {
    const { model, history } = await open();
    click(buttonNamed('Nowa strona'));
    expect(current()).toBe('Strona 3');
    expect(document.activeElement).toBe(fields()[0]);
    expect(fields().map((field) => field.dataset.placeholder)).toEqual(['Tytuł', 'Zacznij pisać…']);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newPage', params: {} });
    history.undo();
    await settled();
    expect(pageIds(model)).toEqual(['pg1', 'pg2']);
    expect(current()).toBe('Wstęp');
  });

  it('renames a page, a taken name made unique, and every rule keeps showing it', async () => {
    const { model, toasts } = await open();
    const script = model.main.script;
    change(nameField() as HTMLInputElement, 'Stara strona');
    expect(current()).toBe('Stara strona (2)');
    expect(nameField()?.value).toBe('Stara strona (2)');
    expect(toasts.at(-1)).toBe('Inna strona ma już tę nazwę, więc ta nazywa się „Stara strona (2)”.');
    expect(model.main.script).toBe(script);
    change(nameField() as HTMLInputElement, '  ');
    expect(current()).toBe('Stara strona (2)');
    expect(document.querySelector('.editor-pages__namenote')?.textContent).toBe(
      'Nazwa nie może być pusta: strona zostaje przy dawnej.',
    );
  });

  it('deletes a page no rule shows at once, and asks first for one that rules show', async () => {
    const { model, toasts, history } = await open();
    click(row('Stara strona'));
    click(deleteButton());
    expect(pageIds(model)).toEqual(['pg1']);
    expect(toasts.at(-1)).toBe('Usunięto stronę „Stara strona”.');
    // The page after it opens, here the sub-map's.
    expect(current()).toBe('Strona 1');

    click(row('Wstęp'));
    click(deleteButton());
    const dialog = document.querySelector('dialog');
    expect(dialog?.textContent).toContain('2 reguły ją pokazują.');
    expect(
      [...(dialog?.querySelectorAll('.editor-dialog__list li') ?? [])].map((item) => item.textContent),
    ).toEqual(['#3 „Odprawa”', '#4 „Znowu”']);
    click(buttonNamed('Anuluj'));
    expect(pageIds(model)).toEqual(['pg1']);
    click(deleteButton());
    click(buttonNamed('Usuń stronę'));
    expect(pageIds(model)).toEqual([]);
    expect(toasts.at(-1)).toBe('Usunięto stronę „Wstęp”.');
    expect(shownPages(model.main.script)).toEqual([null, null, null]);
    history.undo();
    await settled();
    expect(shownPages(model.main.script)).toEqual(['pg1', 'pg1', 'pg1']);
  });

  it('says what a briefing is on a map without pages, and that a skirmish needs none', async () => {
    const map = documents();
    const without = <Scope extends MapDocuments['main']>(scope: Scope): Scope => ({
      ...scope,
      briefing: { ...scope.briefing, pages: [] },
    });
    const bare = {
      ...map,
      main: without(map.main),
      subMaps: new Map([...map.subMaps].map(([id, s]) => [id, without(s)])),
    };
    const empty = () => document.querySelector('.editor-pages__empty')?.textContent ?? '';
    await openTextsStage(bare);
    click(tabNamed('Odprawy'));
    expect(empty()).toContain('Odprawa to strona z tytułem, tekstem, obrazem i głosem lektora');
    document.body.replaceChildren();
    await openTextsStage({ ...bare, editor: { ...editorDocument(), kind: 'skirmish' } });
    click(tabNamed('Odprawy'));
    expect(empty()).toContain('Potyczka nie potrzebuje odprawy');
  });

  it('keeps the row and the link a press or the keyboard is on while a field commits', async () => {
    await open();
    const pressed = row('Stara strona');
    const link = document.querySelector('.editor-pages__use');
    change(fields()[1] as HTMLElement, 'Eryk przybił do brzegu o świcie.');
    expect([pressed.isConnected, link?.isConnected]).toEqual([true, true]);
  });

  it('opens a page another stage asks for on its tab, the caret in its heading or in a converted page`s paragraph', async () => {
    const { stage } = await openTextsStage(documents());
    click(tabNamed('Mapa'));
    stage.openPage(null, 'pg2');
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Stara strona', 'true']);
    stage.openPage(null, 'pg1');
    expect(current()).toBe('Wstęp');
    expect(document.activeElement).toBe(fields()[0]);
  });

  it('opens the page an undo or redo changed, on the tab and the field it changed', async () => {
    const { stage, history } = await open();
    change(fields()[1] as HTMLElement, 'Eryk przybił do brzegu o świcie.');
    click(row('Stara strona'));
    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Wstęp', 'true']);
    expect(document.activeElement).toBe(fields()[1]);
    expect(fields()[1]?.textContent).toBe('Eryk przybił do brzegu.');

    click(row('Stara strona'));
    click(deleteButton());
    stage.travelled(stepName(history.undo()));
    expect(current()).toBe('Stara strona');
  });

  it('opens each rule that shows the page at its line with the trail back', async () => {
    const { opened } = await open();
    const links = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-pages__use')];
    expect(links().map((link) => link.textContent)).toEqual(['#3 „Odprawa”', '#4 „Znowu”']);
    click(links()[1] as Element);
    expect(opened).toEqual([
      { rule: 'r4', from: { trail: 'Odprawa „Wstęp”', line: { list: 'actions', index: 0 } } },
    ]);
    click(row('Strona 1'));
    expect(links()).toEqual([]);
  });

  it('finds the pages by words, and gives Esc in an untouched paragraph to the page`s row', async () => {
    await open();
    const search = document.querySelector<HTMLInputElement>('.editor-pages__search input');
    if (search === null) throw new Error('no search');
    search.value = 'przybił';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(rows().flat()).toContain('Wstęp');
    expect(rows().flat()).not.toContain('Stara strona');
    caret(fields()[1] as HTMLElement, 0);
    press(fields()[1] as HTMLElement, 'Escape');
    expect(document.activeElement).toBe(row('Wstęp'));
  });

  it('is where a page`s missing text of „Tylko brakujące” leads, the caret in its translation', async () => {
    await openTextsStage(documents());
    click(tabNamed('Teksty reguł'));
    click(buttonNamed('Tylko brakujące'));
    const link = [...document.querySelectorAll('.editor-texts__row')]
      .find((each) => each.querySelector('.editor-texts__where')?.textContent?.startsWith('Odprawa „Wstęp”'))
      ?.querySelector<HTMLElement>('.editor-texts__link');
    click(link as Element);
    expect(current()).toBe('Wstęp');
    expect(document.activeElement).toBe(fields('beside')[1]);
  });
});

describe('the sheet of a page', () => {
  it('writes the title where the author types it and its translation on the second sheet, each one undo step', async () => {
    const { model, history } = await open();
    change(fields()[0] as HTMLElement, 'Przybycie');
    expect(model.main.texts.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Introduction' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pageText', params: {} });
    change(fields('beside')[0] as HTMLElement, 'Arrival');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.translation', params: {} });
    expect(model.main.texts.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Arrival' });
  });

  it('prints a title typed in capitals as the book does until the caret returns, and leaves Enter to an input method composing', async () => {
    const { model } = await open();
    change(fields()[0] as HTMLElement, 'WYPRAWA NA PÓŁNOC');
    expect(model.main.texts.texts.t10?.pol).toBe('WYPRAWA NA PÓŁNOC');
    fields()[1]?.focus();
    expect(fields()[0]?.textContent).toBe('Wyprawa Na Północ');
    fields()[0]?.focus();
    expect(fields()[0]?.textContent).toBe('WYPRAWA NA PÓŁNOC');

    const body = fields()[1] as HTMLElement;
    caret(body, 4);
    body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    press(body, 'Enter', { isComposing: true });
    body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'k' }));
    expect(layoutOf(model)).toHaveLength(4);
  });

  it('splits a paragraph at the caret with Enter and joins it back with Backspace, one undo step each', async () => {
    const { model, history } = await open();
    const body = fields()[1] as HTMLElement;
    caret(body, 'Eryk przybił'.length);
    press(body, 'Enter');
    expect(layoutOf(model)).toEqual([
      'title:Wstęp',
      'picture',
      'body:Eryk przybił',
      'blank:1',
      'body:do brzegu.',
      'voice',
    ]);
    const lower = fields()[2] as HTMLElement;
    expect([document.activeElement, caretAt(lower)]).toEqual([lower, 0]);
    press(lower, 'Backspace');
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
    expect([document.activeElement, caretAt(fields()[1] as HTMLElement)]).toEqual([
      fields()[1],
      'Eryk przybił'.length,
    ]);
    history.undo();
    history.undo();
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
  });

  it('holds an empty line as the gap before a paragraph: Enter at its start widens it to two, Backspace takes one back', async () => {
    const { model } = await open();
    caret(fields()[1] as HTMLElement, 'Eryk przybił'.length);
    press(fields()[1] as HTMLElement, 'Enter');
    press(fields()[2] as HTMLElement, 'Enter');
    expect(layoutOf(model).slice(2, 5)).toEqual(['body:Eryk przybił', 'blank:2', 'body:do brzegu.']);
    expect(lines()[3]?.dataset.space).toBe('wide');
    // The book tells no wider gap apart, so the page holds none.
    press(fields()[2] as HTMLElement, 'Enter');
    expect(layoutOf(model)[3]).toBe('blank:2');
    press(fields()[2] as HTMLElement, 'Backspace');
    expect(layoutOf(model)[3]).toBe('blank:1');
    expect(document.querySelector('.editor-pages__form input[type="number"]')).toBeNull();
  });

  it('opens an empty paragraph under one with Enter at its end, which goes again when left empty', async () => {
    const { model } = await open();
    const body = fields()[1] as HTMLElement;
    caret(body, body.textContent?.length ?? 0);
    press(body, 'Enter');
    expect(layoutOf(model).slice(2, 5)).toEqual(['body:Eryk przybił do brzegu.', 'blank:1', 'body:']);
    const fresh = fields()[2] as HTMLElement;
    expect(document.activeElement).toBe(fresh);
    type(fresh, 'Zbuduj osadę.');
    leave(fresh);
    expect(layoutOf(model)[4]).toBe('body:Zbuduj osadę.');
    type(fields()[2] as HTMLElement, '');
    leave(fields()[2] as HTMLElement);
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
  });

  it('makes a paragraph of each pasted line, the caret after the last', async () => {
    const { model, history } = await open();
    const body = fields()[1] as HTMLElement;
    caret(body, body.textContent?.length ?? 0);
    paste(body, ' Potem\r\nzbudował dom.\n\nI został.');
    expect(layoutOf(model).slice(2, 7)).toEqual([
      'body:Eryk przybił do brzegu.Potem',
      'blank:1',
      'body:zbudował dom.',
      'blank:1',
      'body:I został.',
    ]);
    expect(caretAt(fields()[3] as HTMLElement)).toBe('I został.'.length);
    history.undo();
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
  });

  it('moves the caret`s paragraph and a picture with Alt and the arrows, and removes a picture with Delete', async () => {
    const { model, history } = await open();
    const body = fields()[1] as HTMLElement;
    caret(body, 0);
    press(body, 'ArrowUp', { altKey: true });
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'body:Eryk przybił do brzegu.', 'picture', 'voice']);
    expect(document.activeElement).toBe(fields()[1]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.moveBlock', params: {} });
    const pictureOf = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="picture"]');
    pictureOf()?.focus();
    press(pictureOf() as HTMLElement, 'ArrowUp', { altKey: true });
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
    expect(document.activeElement).toBe(pictureOf());
    press(pictureOf() as HTMLElement, 'Delete');
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'body:Eryk przybił do brzegu.', 'voice']);
    // The arrows walk the page as one text: from the title down into the paragraph.
    caret(fields()[0] as HTMLElement, 0);
    press(fields()[0] as HTMLElement, 'ArrowDown');
    expect(document.activeElement).toBe(fields()[1]);
  });

  it('sets the toolbar by the caret`s paragraph and acts on it: alignment, ink and style, one undo step each', async () => {
    const { model, history } = await open();
    caret(fields()[1] as HTMLElement, 0);
    expect(styleSelect().value).toBe('text');
    click(tool('Do środka'));
    click(tool('Czerwony'));
    expect(blockOf(model, 2)).toEqual({ kind: 'body', text: 't11', align: 'center', color: 'red' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.blockColor', params: {} });
    expect(tool('Do środka').getAttribute('aria-pressed')).toBe('true');
    pick(styleSelect(), 'solemn');
    expect(blockOf(model, 2)).toEqual({ kind: 'title', text: 't11', color: 'red' });
    expect(lines()[2]?.dataset.look).toBe('solemn');
    // A heading takes no alignment, and the page's title neither that nor an ink: the book sets both.
    expect(tool('Do środka').getAttribute('aria-disabled')).toBe('true');
    expect(tool('Do środka').getAttribute('data-tip')).toBe('Nagłówek księga zawsze składa po swojemu.');
    caret(fields()[0] as HTMLElement, 0);
    expect([styleSelect().value, styleSelect().selectedOptions[0]?.textContent]).toEqual([
      'heading',
      'Tytuł strony',
    ]);
    expect(tool('Czerwony').getAttribute('aria-disabled')).toBe('true');
    expect(optionOf('solemn').disabled).toBe(true);
    caret(fields()[1] as HTMLElement, 0);
    press(fields()[1] as HTMLElement, '0', { ctrlKey: true, altKey: true, code: 'Digit0' });
    expect(blockOf(model, 2)).toEqual({ kind: 'body', text: 't11' });
  });

  it('states a paragraph as the author`s signature or a spoken line, its words as typed and the speaker a text of its own', async () => {
    const { model } = await open();
    caret(fields()[1] as HTMLElement, 0);
    pick(styleSelect(), 'signature');
    expect(blockOf(model, 2)).toEqual({ kind: 'signature', text: 't11' });
    expect([lines()[2]?.dataset.look, fields()[1]?.textContent]).toEqual([
      'signature',
      'Eryk przybił do brzegu.',
    ]);
    expect(styleSelect().value).toBe('signature');
    pick(styleSelect(), 'speech');
    const block = blockOf(model, 2);
    const speaker = block?.kind === 'speech' ? block.speaker : 't0';
    expect(block).toEqual({ kind: 'speech', speaker, text: 't11' });
    expect(document.activeElement).toBe(who());
    change(who() as HTMLElement, 'Eryk');
    expect(model.main.texts.texts[speaker]).toEqual({ pol: 'Eryk' });
    expect(model.main.texts.texts.t11).toEqual({ pol: 'Eryk przybił do brzegu.' });
    expect(lines()[2]?.dataset.look).toBe('speech');
    // The speaker's name translates on the second sheet, the base name its placeholder.
    expect(who('beside')?.dataset.placeholder).toBe('Eryk');
    change(who('beside') as HTMLElement, 'Eric');
    expect(model.main.texts.texts[speaker]).toEqual({ pol: 'Eryk', eng: 'Eric' });
    caret(fields()[1] as HTMLElement, 0);
    pick(styleSelect(), 'text');
    expect(blockOf(model, 2)).toEqual({ kind: 'body', text: 't11' });
    expect(model.main.texts.texts.t11).toEqual({ pol: 'Eryk przybił do brzegu.' });
  });

  it('keeps a paragraph of an editor page prose whatever it starts with', async () => {
    const { model } = await open();
    for (const words of ['Uwaga: wróg nadchodzi', 'by the river', '~~ Koniec ~~']) {
      change(fields()[1] as HTMLElement, words);
      expect([model.main.texts.texts.t11, lines()[2]?.dataset.look, who()]).toEqual([
        { pol: words },
        'para',
        null,
      ]);
    }
  });

  it('shows a converted page`s signature and spoken line as the book reads their words, and writes a style into them', async () => {
    const { model } = await open();
    setConverted(model, {
      pol: [
        { kind: 'paragraph', style: 'title', words: 'Wyprawa' },
        { kind: 'paragraph', style: 'body', words: 'Eryk: Płyniemy na północ.' },
        { kind: 'paragraph', style: 'body', words: '~~ Stworzone przez Eryka ~~' },
      ],
    });
    click(row('Stara strona'));
    const converted = () => {
      const page = model.main.briefing.pages.find((each) => each.id === 'pg2');
      return page !== undefined && 'converted' in page ? (page.converted.pol ?? []) : [];
    };
    expect(lines().map((line) => line.dataset.look)).toEqual(['title', 'speech', 'signature']);
    expect([who()?.textContent, fields()[1]?.textContent, fields()[2]?.textContent]).toEqual([
      'Eryk',
      'Płyniemy na północ.',
      'Stworzone przez Eryka',
    ]);
    change(fields()[1] as HTMLElement, 'Zostajemy.');
    expect(converted()[1]).toMatchObject({ words: 'Eryk: Zostajemy.' });
    caret(fields()[1] as HTMLElement, 0);
    pick(styleSelect(), 'signature');
    expect(converted()[1]).toMatchObject({ words: '~~ Zostajemy. ~~' });
    pick(styleSelect(), 'text');
    expect(converted()[1]).toMatchObject({ words: 'Zostajemy.' });
  });

  it('takes translations alone on the second sheet: no split, no style, the base words greyed where one lacks', async () => {
    const { model } = await open();
    const translation = fields('beside')[1] as HTMLElement;
    expect(translation.dataset.placeholder).toBe('Eryk przybił do brzegu.');
    type(translation, 'Eric landed.', 4);
    press(translation, 'Enter');
    leave(translation);
    expect(model.main.texts.texts.t11).toEqual({ pol: 'Eryk przybił do brzegu.', eng: 'Eric landed.' });
    expect(layoutOf(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
    caret(fields('beside')[1] as HTMLElement, 0);
    expect(styleSelect().disabled).toBe(true);
    expect(tool('Do środka').getAttribute('data-tip')).toBe('Styl ustawiasz na arkuszu w języku: Polski.');
  });

  it('opens a converted page in the same sheet, its view of the map one the author changes as on an own page', async () => {
    const { model, history, stage, shownNodes, picks } = await open();
    setConverted(model);
    click(row('Stara strona'));
    expect(lines().map((line) => line.dataset.look)).toEqual(['title', 'picture', 'para', 'picture', 'view']);
    const view = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="view"]');
    expect(view()?.getAttribute('aria-label')).toBe('Widok mapy wokół hexu x 4, y 4');
    // „Pokaż na mapie” of the view shows its node of the page's map, and makes no step.
    const step = history.nextUndo;
    click(view()?.querySelector('.editor-show-on-map') as Element);
    expect([shownNodes, history.nextUndo]).toEqual([[{ subMap: null, nodes: [{ hx: 4, hy: 4 }] }], step]);
    change(fields()[1] as HTMLElement, 'Płyniemy na północ.');
    const converted = () => {
      const page = model.main.briefing.pages.find((each) => each.id === 'pg2');
      return page !== undefined && 'converted' in page ? page.converted : {};
    };
    expect(converted().pol?.[2]).toMatchObject({ words: 'Płyniemy na północ.' });
    expect(converted().eng?.[2]).toMatchObject({ words: 'We sail north.' });
    // „Wskaż na mapie” takes the place the map is clicked at, in every language laid alike.
    click(view()?.querySelector('.editor-sheet__viewplace .on-button') as Element);
    picks.at(-1)?.picked({ col: 30, row: 8 }, 0, { alt: false, clientX: 0, clientY: 0 });
    expect([converted().pol?.[4], converted().eng?.[4]]).toEqual([
      { kind: 'views', views: [{ kind: 'node', hx: 30, hy: 8 }] },
      { kind: 'views', views: [{ kind: 'node', hx: 30, hy: 8 }] },
    ]);
    expect(document.activeElement).toBe(view());
    // An undo of a change of its layout opens the page on the block, whichever language reads it.
    press(view() as HTMLElement, 'Delete');
    expect(converted().pol).toHaveLength(4);
    expect(converted().eng).toHaveLength(4);
    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect(document.activeElement).toBe(view());
  });

  it('inserts a map view under the caret`s paragraph, the map armed for its place and a group of people offered instead', async () => {
    const { model, history, picks } = await open();
    caret(fields()[1] as HTMLElement, 0);
    click(tool('Wstaw widok mapy pod akapitem, w którym stoi kursor'));
    const waiting = document.querySelector<HTMLElement>('.editor-sheet__object[data-pending="true"]');
    expect(waiting?.parentElement).toBe(lines()[3]);
    expect([picks.length, layoutOf(model)]).toEqual([
      1,
      ['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice'],
    ]);
    picks[0]?.picked({ col: 12, row: 40 }, 0, { alt: false, clientX: 0, clientY: 0 });
    expect(blockOf(model, 3)).toEqual({ kind: 'view', shows: { kind: 'node', hx: 12, hy: 40 } });
    expect(document.querySelector('.editor-sheet__object[data-pending="true"]')).toBeNull();
    const view = document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="view"]');
    expect([document.activeElement, view?.getAttribute('aria-label')]).toEqual([
      view,
      'Widok mapy wokół hexu x 12, y 40',
    ]);
    // The person of a group instead: the fixture's one people group, named as the rules name it.
    const kinds = [
      ...(view?.querySelectorAll<HTMLElement>('.editor-sheet__viewcontrols .editor-sheet__tool') ?? []),
    ];
    click(kinds[2] as HTMLElement);
    expect(blockOf(model, 3)).toEqual({ kind: 'view', shows: { kind: 'portrait', group: 'gp200' } });
    expect(view?.getAttribute('aria-label')).toBe('Postać z grupy nr 200');
    history.undo();
    expect(blockOf(model, 3)).toEqual({ kind: 'view', shows: { kind: 'node', hx: 12, hy: 40 } });
  });

  it('shows a new map view or camera move waiting on the map as its place chosen, and ends that wait once the row shows otherwise or goes', async () => {
    const { model, picks, armed } = await open();
    /** The controls of the object's kind: a map view's or a move's. */
    const SHOWN_CONTROLS = '.editor-sheet__viewcontrols:not([hidden])';
    const waiting = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-pending="true"]');
    const kinds = (object: HTMLElement | null) => [
      ...(object?.querySelectorAll<HTMLElement>(
        `${SHOWN_CONTROLS} .editor-sheet__group .editor-sheet__tool`,
      ) ?? []),
    ];
    const pressed = (object: HTMLElement | null) =>
      kinds(object).flatMap((kind) =>
        kind.getAttribute('aria-pressed') === 'true' ? [kind.textContent] : [],
      );
    const placeLine = (object: HTMLElement | null) =>
      object?.querySelector<HTMLElement>(`${SHOWN_CONTROLS} .editor-sheet__viewplace:not([hidden])`);
    /** The words of the place line, which name the place or say where to click. */
    const placeWords = (object: HTMLElement | null) => placeLine(object)?.firstElementChild?.textContent;
    const pickButton = (object: HTMLElement | null) =>
      placeLine(object)?.querySelector<HTMLElement>('.on-button:not([hidden])') ?? null;
    caret(fields()[1] as HTMLElement, 0);
    click(tool('Wstaw widok mapy pod akapitem, w którym stoi kursor'));
    // The map waits for the place: the panel says so where the author looks, the place chosen.
    expect([pressed(waiting()), placeWords(waiting()), pickButton(waiting())]).toEqual([
      ['Mapę wokół miejsca'],
      'Kliknij miejsce, wokół którego księga pokaże mapę',
      null,
    ]);
    // Choosing it again arms the map again, still the place chosen.
    click(kinds(waiting())[0] as HTMLElement);
    expect([picks.length, armed(), pressed(waiting())]).toEqual([2, picks[1], ['Mapę wokół miejsca']]);
    // A person instead: the view shows the group's first person and the map waits no longer.
    click(kinds(waiting())[1] as HTMLElement);
    expect([blockOf(model, 3), armed()]).toEqual([
      { kind: 'view', shows: { kind: 'person', group: 'gp200' } },
      null,
    ]);
    // Taken off the page while the map waits, the view takes the wait with it.
    caret(fields()[1] as HTMLElement, 0);
    click(tool('Wstaw widok mapy pod akapitem, w którym stoi kursor'));
    press(waiting() as HTMLElement, 'Delete');
    expect([waiting(), armed()]).toEqual([null, null]);
    // A camera move waits the same way, and another page opened ends its wait.
    setConverted(model, {
      pol: [{ kind: 'paragraph', style: 'body', words: 'Płyniemy.' }],
      eng: [{ kind: 'paragraph', style: 'body', words: 'We sail.' }],
    });
    click(row('Stara strona'));
    caret(fields()[0] as HTMLElement, 0);
    click(tool('Wstaw przesunięcie kamery gry pod akapitem, w którym stoi kursor'));
    expect([pressed(waiting()), placeWords(waiting()), armed()]).toEqual([
      ['Miejsce'],
      'Kliknij miejsce, na które przesunie się kamera gry',
      picks.at(-1),
    ]);
    click(row('Wstęp'));
    expect(armed()).toBeNull();
  });

  it('retargets and adds a converted page`s camera move as it does a map view, and leaves an own page`s camera to its rule', async () => {
    const { model, picks } = await open();
    const insertMove = 'Wstaw przesunięcie kamery gry pod akapitem, w którym stoi kursor';
    expect(tool(insertMove).getAttribute('aria-disabled')).toBe('true');
    const toPeople = { kind: 'lookAtGroup', group: 'gp200' } as const;
    const paragraph = (words: string) => ({ kind: 'paragraph', style: 'body', words }) as const;
    setConverted(model, {
      pol: [toPeople, paragraph('Płyniemy.')],
      eng: [toPeople, paragraph('We sail.')],
    });
    click(row('Stara strona'));
    const move = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="move"]');
    expect(move()?.getAttribute('aria-label')).toBe('Widok gry przesuwa się na ludzi z grupy nr 200');
    const converted = () => {
      const page = model.main.briefing.pages.find((each) => each.id === 'pg2');
      return page !== undefined && 'converted' in page ? page.converted : {};
    };
    // „Miejsce” arms the map, and the place clicked is where the camera goes in every language.
    click(move()?.querySelector('.editor-sheet__movecontrols .editor-sheet__tool') as Element);
    picks.at(-1)?.picked({ col: 30, row: 8 }, 0, { alt: false, clientX: 0, clientY: 0 });
    const toPlace = { kind: 'lookAt', hx: 30, hy: 8 };
    expect([converted().pol?.[0], converted().eng?.[0]]).toEqual([toPlace, toPlace]);
    expect(document.activeElement).toBe(move());
    // A new move under the caret's paragraph starts with its place, picked on the map.
    caret(fields()[0] as HTMLElement, 0);
    click(tool(insertMove));
    picks.at(-1)?.picked({ col: 12, row: 40 }, 0, { alt: false, clientX: 0, clientY: 0 });
    expect([converted().pol?.[2], converted().eng?.[2]]).toEqual([
      { kind: 'lookAt', hx: 12, hy: 40 },
      { kind: 'lookAt', hx: 12, hy: 40 },
    ]);
  });

  it('inserts a picture under the caret`s paragraph, which waits for its file and enters the page with the one picked', async () => {
    const { model } = await open();
    caret(fields()[1] as HTMLElement, 0);
    click(tool('Wstaw obraz pod akapitem, w którym stoi kursor'));
    const waiting = document.querySelector<HTMLElement>('.editor-sheet__object[data-pending="true"]');
    expect(waiting?.parentElement).toBe(lines()[3]);
    expect(layoutOf(model)).toHaveLength(4);
    const option = [...(waiting?.querySelectorAll('[role="option"]') ?? [])].find((each) =>
      each.textContent?.startsWith('Wstęp: obraz'),
    );
    click(option as Element);
    expect(layoutOf(model)).toEqual([
      'title:Wstęp',
      'picture',
      'body:Eryk przybił do brzegu.',
      'picture',
      'voice',
    ]);
    expect(document.querySelector('.editor-sheet__object[data-pending="true"]')).toBeNull();
  });

  it('inserts a film under the caret`s paragraph, drawn as the book draws it, by its poster, which plays it', async () => {
    const posterBytes = new Uint8Array([9, 8, 7]);
    const filmBytes = new Uint8Array([1, 2, 3, 4, 5]);
    const poster = assetIdOf(posterBytes);
    const film = assetIdOf(filmBytes);
    const map = documents();
    const opened = await openTextsStage({
      ...map,
      meta: {
        ...map.meta,
        assets: [
          ...map.meta.assets,
          { id: film, type: 'video/webm', bytes: filmBytes.length, poster, label: 'Intro' },
          { id: poster, type: 'image/png', bytes: posterBytes.length, width: 64, height: 36 },
        ],
      },
    });
    opened.model.assetFiles.put({ type: 'video/webm', bytes: filmBytes });
    opened.model.assetFiles.put({ type: 'image/png', bytes: posterBytes });
    click(tabNamed('Odprawy'));
    caret(fields()[1] as HTMLElement, 0);
    click(tool(opened.words.texts.pages.sheet.insertTips.film));
    const waiting = document.querySelector<HTMLElement>('.editor-sheet__object[data-pending="true"]');
    const option = [...(waiting?.querySelectorAll('[role="option"]') ?? [])].find((each) =>
      each.textContent?.startsWith('Intro'),
    );
    click(option as Element);
    expect(layoutOf(opened.model)).toEqual([
      'title:Wstęp',
      'picture',
      'body:Eryk przybił do brzegu.',
      'film',
      'voice',
    ]);
    expect(stepName(opened.history.nextUndo)).toEqual({
      key: 'texts.steps.pageFilm',
      params: { name: 'Intro' },
    });
    const shown = document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="film"]');
    expect(shown?.querySelector('.on-film-mark')).not.toBeNull();
    click(shown?.querySelector('.editor-sheet__figure') as Element);
    expect(opened.watched).toEqual([{ id: film, title: 'Intro' }]);
  });

  it('keeps a new film`s row while the film waits for a poster, with the buttons that give it one', async () => {
    const films = fakeFilms();
    films.answers.set('intro.mp4', Promise.resolve(filmOutcome(5000, 'noPoster')));
    const opened = await openTextsStage(undefined, undefined, undefined, undefined, films.converter);
    click(tabNamed('Odprawy'));
    caret(fields()[1] as HTMLElement, 0);
    click(tool(opened.words.texts.pages.sheet.insertTips.film));
    const waiting = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-pending="true"]');
    choose(
      waiting()?.querySelector('input[type="file"]') ?? null,
      new File([new Uint8Array(4)], 'intro.mp4', { type: 'video/mp4' }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const drop = [...(waiting()?.querySelectorAll('button') ?? [])].find(
      (each) => each.textContent?.trim() === opened.words.texts.files.films.posterDrop,
    );
    expect(drop?.hidden).toBe(false);
    click(drop as Element);
    expect(waiting()).toBeNull();
  });
});

describe('the slots of a page`s files', () => {
  const PICTURE = '0123456789abcdef';
  const VOICE_PL = '1111111111111111';
  /** The picture's slot of the open page. */
  const pictureSlot = () => {
    const slot = document.querySelector<HTMLElement>(
      '.editor-sheet__object[data-kind="picture"] .editor-files__slotbox',
    );
    if (slot === null) throw new Error('no picture slot');
    return slot;
  };
  /** The recording's slot of the language shown as `name`. */
  const voiceSlot = (name: string) => {
    const row = [...document.querySelectorAll<HTMLElement>('.editor-sheet__slot')].find(
      (each) => each.querySelector('.editor-texts__tag')?.textContent === name,
    );
    const slot = row?.querySelector<HTMLElement>('.editor-files__slotbox');
    if (slot === undefined || slot === null) throw new Error(`no recording slot ${name}`);
    return slot;
  };
  const chosen = (slot: HTMLElement) => slot.querySelector('.on-res-select-btn')?.textContent;
  const select = (slot: HTMLElement) => slot.querySelector('.on-res-select-btn');
  const pickIn = (slot: HTMLElement, label: string) => {
    const option = [...slot.querySelectorAll('[role="option"]')].find((each) =>
      each.textContent?.startsWith(label),
    );
    if (option === undefined) throw new Error(`no choice ${label}`);
    click(option);
  };
  const upload = (slot: HTMLElement, file: string, type: string) =>
    choose(slot.querySelector('input[type="file"]'), new File([new Uint8Array(4)], file, { type }));
  const blocksOf = (model: { main: { briefing: { pages: readonly Page[] } } }) => {
    const page = model.main.briefing.pages[0];
    return page !== undefined && 'layout' in page ? page.layout : [];
  };
  const voicesOf = (model: { main: { briefing: { pages: readonly Page[] } } }) =>
    blocksOf(model).find((block) => block.kind === 'voice');
  const ticks = () => new Promise((resolve) => setTimeout(resolve, 0));

  async function openWithUploads(map: MapDocuments = documents()) {
    const uploads = fakeUploads();
    const opened = await openTextsStage(map, uploads.converter);
    click(tabNamed('Odprawy'));
    click(languageChip('English'));
    return { ...opened, answers: uploads.answers };
  }

  beforeEach(() => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:file', revokeObjectURL: () => {} }),
    );
  });

  it('sets the picture and each language`s recording from the map`s files, one undo step each', async () => {
    const { model, history, stage } = await openWithUploads();
    expect([chosen(pictureSlot()), chosen(voiceSlot('Polski')), chosen(voiceSlot('English'))]).toEqual([
      'Wstęp: obraz · 1 KiB',
      'Wstęp: nagranie (Polski) · 1 KiB',
      'Wstęp: nagranie (English) · 1 KiB',
    ]);
    pickIn(pictureSlot(), 'bez obrazu');
    expect(blocksOf(model).some((block) => block.kind === 'picture')).toBe(false);
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.pagePicture',
      params: { name: 'bez obrazu' },
    });
    // The picture went with its file: the keyboard stays at its place, in the paragraph there.
    expect(document.activeElement).toBe(fields()[1]);
    pickIn(voiceSlot('English'), 'Wstęp: nagranie (Polski)');
    expect(voicesOf(model)).toEqual({ kind: 'voice', assets: { pol: VOICE_PL, eng: VOICE_PL } });
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.pageVoice',
      params: { name: 'Wstęp: nagranie (Polski)' },
    });

    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect(tabNamed('Odprawy').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(select(voiceSlot('English')));
    // A mouse user sees where the undo landed.
    expect(voiceSlot('English').querySelector('.editor-files__slot')?.hasAttribute('data-flash')).toBe(true);
    stage.travelled(stepName(history.undo()));
    expect(document.activeElement).toBe(select(pictureSlot()));
    await settled();
    expect(chosen(pictureSlot())).toBe('Wstęp: obraz · 1 KiB');
  });

  it('uploads into a slot in one step, converting there alone, and names the file it left unused', async () => {
    const { model, history, toasts, answers } = await openWithUploads();
    const slow = later();
    answers.set('lektor.wav', slow.answer);
    upload(voiceSlot('English'), 'lektor.wav', 'audio/wav');
    await ticks();
    expect(voiceSlot('English').querySelector('.editor-files__thumb')?.textContent).toBe('Konwertuję…');
    expect(voiceSlot('Polski').querySelector('.editor-files__thumb')?.getAttribute('data-converting')).toBe(
      'false',
    );
    slow.settle(recording(50));
    await ticks();
    const voice = model.meta.assets.at(-1)?.id;
    expect(voicesOf(model)).toEqual({ kind: 'voice', assets: { pol: VOICE_PL, eng: voice } });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pageVoice', params: { name: 'lektor.wav' } });
    // The English recording before it still plays on the converted page.
    expect(toasts.at(-1)).toBe('Nagranie „lektor.wav” zapisano jako Ogg Opus: 1 KiB.');
    expect(chosen(voiceSlot('English'))).toBe('lektor · 1 KiB');

    answers.set('fiord.png', Promise.resolve(picture(320, 200, { width: 320, height: 200 })));
    upload(pictureSlot(), 'fiord.png', 'image/png');
    await ticks();
    expect(toasts.at(-1)).toBe(
      'Obraz „fiord.png” zapisano jako PNG: 1 KiB. Poprzedni plik „obraz nr 1” zostaje w zakładce Pliki jako nieużywany.',
    );
    expect(pictureSlot().querySelector('img')?.getAttribute('src')).toBe('blob:file');
    const fiord = model.meta.assets.at(-1)?.id;
    history.undo();
    expect(model.meta.assets.map((asset) => asset.id)).not.toContain(fiord);
    expect(blocksOf(model)).toContainEqual({ kind: 'picture', asset: PICTURE });
  });

  it('puts a file in the block it was picked for though the block moved meanwhile, and in „Pliki” alone when the block went', async () => {
    const { model, toasts, answers } = await openWithUploads();
    const pictureOf = () => document.querySelector<HTMLElement>('.editor-sheet__object[data-kind="picture"]');
    const slow = later();
    answers.set('fiord.png', slow.answer);
    upload(pictureSlot(), 'fiord.png', 'image/png');
    pictureOf()?.focus();
    pictureOf()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }),
    );
    expect(blocksOf(model).map((block) => block.kind)).toEqual(['title', 'body', 'picture', 'voice']);
    slow.settle(picture(30, 20, { width: 30, height: 20 }));
    await ticks();
    const moved = blocksOf(model)[2];
    expect(moved?.kind === 'picture' && moved.asset !== PICTURE).toBe(true);

    const gone = later();
    answers.set('zatoka.png', gone.answer);
    upload(pictureSlot(), 'zatoka.png', 'image/png');
    pictureOf()?.focus();
    pictureOf()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
    );
    gone.settle(picture(40, 20, { width: 40, height: 20 }));
    await ticks();
    expect(blocksOf(model).map((block) => block.kind)).toEqual(['title', 'body', 'voice']);
    expect(toasts.at(-1)).toBe(
      'Strona zmieniła się, zanim plik się wczytał. „zatoka.png” czeka w Plikach: wstaw go jeszcze raz.',
    );
  });

  it('says a file whose page went while it converted stays in „Pliki” alone, and names no file left unused', async () => {
    const { model, toasts, answers } = await openWithUploads();
    const slow = later();
    answers.set('lektor.wav', slow.answer);
    upload(voiceSlot('Polski'), 'lektor.wav', 'audio/wav');
    const briefing = model.main.briefing;
    model.setDocument(null, 'briefing', { ...briefing, pages: briefing.pages.slice(1) }, ['texts', 'assets']);
    slow.settle(recording(50));
    await ticks();
    expect(toasts.at(-1)).toBe(
      'Nagranie „lektor.wav” zapisano jako Ogg Opus: 1 KiB. Strony, dla której był, już nie ma: plik zostaje tylko w zakładce Pliki.',
    );
    expect(model.meta.assets).toHaveLength(4);
  });

  it('refuses a file of the other kind beside its slot alone, the keyboard on „Rozumiem” and back', async () => {
    const { model, answers } = await openWithUploads();
    answers.set('lektor.wav', Promise.resolve(recording(30)));
    upload(pictureSlot(), 'lektor.wav', 'audio/wav');
    await ticks();
    const refusal = pictureSlot().querySelector<HTMLElement>('.editor-files__error');
    expect(refusal?.textContent).toContain('Plik „lektor.wav” to nie obraz, a tu pasuje tylko obraz.');
    expect(voiceSlot('Polski').querySelector<HTMLElement>('.editor-files__error')?.hidden).toBe(true);
    expect(document.activeElement).toBe(refusal?.querySelector('button'));
    expect(model.meta.assets).toHaveLength(3);
    click(refusal?.querySelector('button') as Element);
    expect(refusal?.hidden).toBe(true);
    expect(document.activeElement).toBe(select(pictureSlot()));
    expect(pictureSlot().querySelector('[data-flash]')).toBeNull();
  });

  it('keeps one refusal per slot standing until that slot is set, dismissed, or a step is undone', async () => {
    const { history, stage, answers } = await openWithUploads();
    const refusal = (slot: HTMLElement) => slot.querySelector<HTMLElement>('.editor-files__error');
    answers.set('lektor.wav', Promise.resolve(recording(30)));
    answers.set('fiord.png', Promise.resolve(picture(10, 10, { width: 10, height: 10 })));
    upload(pictureSlot(), 'lektor.wav', 'audio/wav');
    await ticks();
    upload(voiceSlot('English'), 'fiord.png', 'image/png');
    await ticks();
    expect([refusal(pictureSlot())?.hidden, refusal(voiceSlot('English'))?.hidden]).toEqual([false, false]);
    expect(refusal(voiceSlot('English'))?.textContent).toContain(
      'Plik „fiord.png” to nie nagranie, a tu pasuje tylko nagranie.',
    );
    // A file nobody can read names only what the slot takes.
    answers.set(
      'notatki.txt',
      Promise.resolve({ kind: 'refused', refusal: { kind: 'unreadable', as: 'unknown' } }),
    );
    upload(voiceSlot('Polski'), 'notatki.txt', 'text/plain');
    await ticks();
    expect(refusal(voiceSlot('Polski'))?.textContent).toContain(
      'Nie umiem odczytać pliku „notatki.txt”. Tu pasuje tylko nagranie (WAV, MP3, M4A, FLAC, OGG, OPUS, WEBM).',
    );
    answers.set('mapa.png', Promise.resolve(picture(10, 10, { width: 10, height: 10 })));
    upload(pictureSlot(), 'mapa.png', 'image/png');
    await ticks();
    expect([refusal(pictureSlot())?.hidden, refusal(voiceSlot('English'))?.hidden]).toEqual([true, false]);
    stage.travelled(stepName(history.undo()));
    await settled();
    expect(refusal(voiceSlot('English'))?.hidden).toBe(true);
  });

  it('plays a slot`s recording, empties the slot when „Pliki” removes its file, and leads there from „Gdzie używany”', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const { answers, stage } = await openWithUploads();
    const play = () => voiceSlot('English').querySelector<HTMLButtonElement>('.editor-files__slotplay');
    expect(play()?.getAttribute('aria-disabled')).toBe('true');
    answers.set('lektor.wav', Promise.resolve(recording(40)));
    upload(voiceSlot('English'), 'lektor.wav', 'audio/wav');
    await ticks();
    click(play() as Element);
    expect(play()?.textContent).toBe('Pauza');
    click(play() as Element);
    expect(play()?.textContent).toBe('Odtwórz');
    // A slot that gives up its recording, picked or uploaded over, stops it.
    click(play() as Element);
    pickIn(voiceSlot('English'), 'Wstęp: nagranie (Polski)');
    pickIn(voiceSlot('English'), 'lektor');
    expect(play()?.textContent).toBe('Odtwórz');
    click(play() as Element);
    answers.set('drugi.wav', Promise.resolve(recording(60)));
    upload(voiceSlot('English'), 'drugi.wav', 'audio/wav');
    await ticks();
    expect(chosen(voiceSlot('English'))).toBe('drugi · 1 KiB');
    pickIn(voiceSlot('English'), 'lektor');
    expect(play()?.textContent).toBe('Odtwórz');
    // Nothing plays on out of view: another tab or another stage stops it.
    click(play() as Element);
    click(tabNamed('Mapa'));
    click(tabNamed('Odprawy'));
    expect(play()?.textContent).toBe('Odtwórz');
    click(play() as Element);
    stage.left();
    expect(play()?.textContent).toBe('Odtwórz');

    click(tabNamed('Pliki'));
    const row = [...document.querySelectorAll('.editor-files__row')].find((each) => {
      const input = each.querySelector<HTMLInputElement>('.editor-files__nameinput');
      return (input?.value || input?.placeholder) === 'Wstęp: nagranie (Polski)';
    });
    const link = [...(row?.querySelectorAll('button') ?? [])].find((each) =>
      each.textContent?.startsWith('odprawa „Wstęp”'),
    );
    click(link as Element);
    expect([current(), document.activeElement]).toEqual(['Wstęp', select(voiceSlot('Polski'))]);

    click(tabNamed('Pliki'));
    const remove = [...(row?.querySelectorAll('button') ?? [])].find(
      (each) => each.getAttribute('aria-label') === 'Usuń',
    );
    click(remove as Element);
    click(buttonNamed('Usuń plik'));
    await settled();
    click(tabNamed('Odprawy'));
    expect(chosen(voiceSlot('Polski'))).toBe('bez nagrania');
  });
});
