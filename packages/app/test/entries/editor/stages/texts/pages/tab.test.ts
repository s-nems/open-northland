// @vitest-environment jsdom

import type { MapDocuments, Page, PageId, Rule } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../../../../editor/test/fixtures/texts.js';
import {
  buttonNamed,
  choose,
  click,
  fakeUploads,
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
} from '../../../../../support/texts-stage.js';

const showsPage = (id: Rule['id'], label: string, pages: readonly PageId[]): Rule => ({
  id,
  label,
  active: true,
  visible: false,
  require: 'all',
  conditions: [{ op: 'True' }],
  actions: pages.map((page) => ({ op: 'PlayCutscene', page, replay: true })),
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
/** The text fields of the open page's blocks, top down, the required language's first. */
const fields = () => [
  ...document.querySelectorAll<HTMLTextAreaElement>(
    '.editor-pages__blocklist .editor-texts__pairfield:not([hidden]) .editor-texts__field',
  ),
];
/** The open page's blocks, top down: each one's kind. */
const blockKinds = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-pages__block')].map((block) => block.dataset.kind);
/** The block at `at` of the open page. */
const blockAt = (at: number) => {
  const block = document.querySelectorAll<HTMLElement>('.editor-pages__block')[at];
  if (block === undefined) throw new Error(`no block ${at}`);
  return block;
};
/** A control of `block`'s head or tools, by the start of its name. */
const control = (block: Element, name: string) => {
  const found = [...block.querySelectorAll<HTMLButtonElement>('button')].find((each) =>
    (each.getAttribute('aria-label') ?? each.textContent ?? '').startsWith(name),
  );
  if (found === undefined) throw new Error(`no control ${name}`);
  return found;
};
/** Adds a block of kind `kind` through the „+” before the block at `at`. */
const addAt = (at: number, kind: string) => {
  const adder = document.querySelectorAll<HTMLButtonElement>('.editor-pages__add')[at];
  if (adder === undefined) throw new Error(`no adder ${at}`);
  click(adder);
  click(control(adder.parentElement as Element, kind));
};
/** What the open converted page's blocks the editor does not change say. */
const fixedLines = () =>
  [...document.querySelectorAll('.editor-pages__fixed > span')].map((line) => line.textContent);
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const pictureBlock = (id: string) => ({ kind: 'picture', file: `${id}.png`, width: 64, height: 64 }) as const;
type Converted = Extract<Page, { readonly converted: unknown }>['converted'];
/** A centred red title, two pictures and a view of the map in Polish, and the same blocks in English. */
const RICH_PAGE: Converted = {
  pol: [
    { kind: 'text', style: 'title', text: 'Wyprawa', align: 'center', color: 'red' },
    pictureBlock(PICTURE),
    { kind: 'text', style: 'body', text: 'Płyniemy na pułnoc.' },
    pictureBlock(VOICE_PL),
    { kind: 'icons', icons: [[1, 4, 4, 0]] },
  ],
  eng: [
    { kind: 'text', style: 'title', text: 'Voyage' },
    pictureBlock(PICTURE),
    { kind: 'text', style: 'body', text: 'We sail north.' },
    pictureBlock(VOICE_PL),
    { kind: 'icons', icons: [[1, 4, 4, 0]] },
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
const change = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  field.value = value;
  field.dispatchEvent(new Event('change'));
};
const pageIds = (documentsOf: { main: { briefing: { pages: readonly { id: string }[] } } }) =>
  documentsOf.main.briefing.pages.map((page) => page.id);
const shownPages = (script: { folders: readonly { rules: readonly Rule[] }[] }) =>
  script.folders
    .flatMap((folder) => folder.rules)
    .flatMap((rule) => rule.actions)
    .flatMap((line) => (line.op === 'PlayCutscene' ? [line.page] : []));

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

  it('adds the next free „Strona n” as one undo step, the keyboard in its name', async () => {
    const { model, history } = await open();
    click(buttonNamed('Nowa strona'));
    expect(current()).toBe('Strona 3');
    expect(document.activeElement).toBe(nameField());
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
    await openTextsStage({ ...bare, meta: { ...bare.meta, kind: 'skirmish' } });
    click(tabNamed('Odprawy'));
    expect(empty()).toContain('Potyczka nie potrzebuje odprawy');
  });

  it('keeps the row and the link a press or the keyboard is on while a field commits', async () => {
    await open();
    const pressed = row('Stara strona');
    const link = document.querySelector('.editor-pages__use');
    change(fields()[2] as HTMLTextAreaElement, 'Eryk przybił do brzegu o świcie.');
    expect([pressed.isConnected, link?.isConnected]).toEqual([true, true]);
  });

  it('opens a page another stage asks for on its tab, the keyboard in its heading or on a converted page`s row', async () => {
    const { stage } = await openTextsStage(documents());
    click(tabNamed('Mapa'));
    stage.openPage(null, 'pg2');
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Stara strona', 'true']);
    expect(document.activeElement).toBe(row('Stara strona'));
    stage.openPage(null, 'pg1');
    expect(current()).toBe('Wstęp');
    expect(document.activeElement).toBe(fields()[0]);
  });

  it('opens the page an undo or redo changed, on the tab and the field it changed', async () => {
    const { stage, history } = await open();
    change(fields()[2] as HTMLTextAreaElement, 'Eryk przybił do brzegu o świcie.');
    click(row('Stara strona'));
    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Wstęp', 'true']);
    expect(document.activeElement).toBe(fields()[2]);
    await settled();
    expect(current()).toBe('Wstęp');

    click(row('Stara strona'));
    click(deleteButton());
    stage.travelled(stepName(history.undo()));
    expect(current()).toBe('Stara strona');
  });

  it('writes the title in the required language and its translation, each one undo step', async () => {
    const { model, history } = await open();
    const [title, translation] = fields();
    change(title as HTMLTextAreaElement, 'Przybycie');
    expect(model.main.strings.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Introduction' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pageText', params: {} });
    change(translation as HTMLTextAreaElement, 'Arrival');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.translation', params: {} });
    expect(model.main.strings.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Arrival' });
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

  it('writes a paragraph of a converted page in place, and an undo and a redo open it on that field', async () => {
    const { model, history, stage } = await open();
    setConverted(model);
    click(row('Stara strona'));
    expect(nameField()?.readOnly).toBe(false);
    expect(fields().map((field) => field.value)).toEqual([
      'Wyprawa',
      'Voyage',
      'Płyniemy na pułnoc.',
      'We sail north.',
    ]);
    expect(fields().map((field) => field.getAttribute('aria-label'))).toEqual([
      'Nagłówek, Polski',
      'Nagłówek, English',
      'Akapit 1, Polski',
      'Akapit 1, English',
    ]);
    expect(blockKinds()).toEqual(['text', 'picture', 'text', 'picture', 'fixed']);
    expect(fixedLines()).toEqual(['Widok mapy wokół hexu x 4, y 4']);
    const before = model.main.briefing.pages[1];
    change(fields()[2] as HTMLTextAreaElement, 'Płyniemy na północ.');
    const after = model.main.briefing.pages[1];
    if (before === undefined || after === undefined || !('converted' in before) || !('converted' in after))
      throw new Error('the page stays converted');
    expect(after.converted.pol?.[2]).toEqual({ kind: 'text', style: 'body', text: 'Płyniemy na północ.' });
    expect(after.converted.pol?.filter((_, at) => at !== 2)).toEqual(
      before.converted.pol?.filter((_, at) => at !== 2),
    );
    expect(after.converted.eng).toBe(before.converted.eng);
    expect(history.nextUndo?.name.key).toBe('texts.steps.pageText');
    change(fields()[1] as HTMLTextAreaElement, 'Journey');
    expect(history.nextUndo?.name.key).toBe('texts.steps.translation');
    history.undo();

    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Stara strona', 'true']);
    expect(model.main.briefing.pages[1]).toBe(before);
    expect(document.activeElement).toBe(fields()[2]);
    expect(fields()[2]?.value).toBe('Płyniemy na pułnoc.');
    stage.travelled(stepName(history.redo()));
    expect(document.activeElement).toBe(fields()[2]);
    expect(fields()[2]?.value).toBe('Płyniemy na północ.');
  });

  it('says which shown language a converted page lacks and writes the one it holds', async () => {
    const { model } = await open();
    setConverted(model, { eng: [{ kind: 'text', style: 'title', text: 'Voyage' }] });
    click(row('Stara strona'));
    expect(fields().map((field) => field.value)).toEqual(['Voyage']);
    expect(document.querySelector('.editor-pages__absent')?.textContent).toContain(
      'Polski: tej strony nie ma w tym języku. Gracz zobaczy ją po angielsku.',
    );
    change(fields()[0] as HTMLTextAreaElement, 'Journey');
    expect(model.main.briefing.pages[1]).toMatchObject({ converted: { eng: [{ text: 'Journey' }] } });
  });

  it('starts a translation from the layout of the language the player gets, in one step, the keyboard on its first paragraph', async () => {
    const { model, history } = await open();
    setConverted(model, { eng: RICH_PAGE.eng ?? [] });
    click(row('Stara strona'));
    click(buttonNamed('Zacznij tłumaczenie z układu: English'));
    const page = model.main.briefing.pages[1];
    if (page === undefined || !('converted' in page)) throw new Error('the page stays converted');
    expect(page.converted.pol?.map((block) => block.kind)).toEqual(RICH_PAGE.eng?.map((block) => block.kind));
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.startTranslation',
      params: { language: 'Polski' },
    });
    expect(fields().map((field) => field.value)).toEqual(['', 'Voyage', '', 'We sail north.']);
    expect(document.activeElement).toBe(fields()[0]);
    expect(fields()[0]?.placeholder).toBe('pusty akapit: gracz nic tu nie zobaczy');
    expect(document.querySelector('.editor-pages__absent')?.textContent).toBe('');
  });

  it('keeps a paragraph one language holds alone in that language`s column, the other side saying so', async () => {
    const { model } = await open();
    setConverted(model, {
      pol: [{ kind: 'text', style: 'body', text: 'Jeden.' }],
      eng: [
        { kind: 'text', style: 'body', text: 'One.' },
        { kind: 'text', style: 'body', text: 'Two.' },
      ],
    });
    click(row('Stara strona'));
    const pairs = [...document.querySelectorAll('.editor-pages__block')].map((block) => ({
      caption: block.querySelector('.editor-pages__blockname')?.textContent,
      fields: [...block.querySelectorAll('.editor-texts__pairfield')].map((label) =>
        (label as HTMLElement).hidden ? null : label.querySelector('textarea')?.value,
      ),
      gap: block.querySelector<HTMLElement>('.editor-texts__gap:not([hidden])')?.textContent ?? null,
    }));
    expect(pairs).toEqual([
      {
        caption: 'Akapit 1',
        fields: ['Jeden.', null],
        gap: 'tylko po polsku: strona po angielsku nie ma tego akapitu',
      },
      {
        caption: 'Akapit 1 (po angielsku)',
        fields: [null, 'One.'],
        gap: 'tylko po angielsku: strona po polsku nie ma tego akapitu',
      },
      {
        caption: 'Akapit 2 (po angielsku)',
        fields: [null, 'Two.'],
        gap: 'tylko po angielsku: strona po polsku nie ma tego akapitu',
      },
    ]);
    // A paragraph the first language lacks takes words alone: no control moves it.
    expect(blockAt(1).querySelector<HTMLElement>('.editor-pages__tools')?.hidden).toBe(true);
    expect(control(blockAt(1), 'Usuń blok').hidden).toBe(true);
    change(fields()[2] as HTMLTextAreaElement, 'Second.');
    expect(model.main.briefing.pages[1]).toMatchObject({ converted: { eng: [{}, { text: 'Second.' }] } });
  });

  it('keeps a found page listed after an edit takes the searched word from it', async () => {
    const { model } = await open();
    setConverted(model);
    const search = document.querySelector<HTMLInputElement>('.editor-pages__search input');
    if (search === null) throw new Error('no search');
    search.value = 'pułnoc';
    search.dispatchEvent(new Event('input'));
    click(row('Stara strona'));
    change(fields()[2] as HTMLTextAreaElement, 'Płyniemy na północ.');
    expect(rows()).toEqual([['Stara strona', 'z przekonwertowanej mapy', 'bez reguł']]);
  });

  it('refuses an empty line inside a paragraph beside its field, until the next text it takes', async () => {
    const { model, history } = await open();
    setConverted(model);
    click(row('Stara strona'));
    const refusal = () => document.querySelector<HTMLElement>('.editor-pages__refusal:not([hidden])');
    change(fields()[2] as HTMLTextAreaElement, 'Płyniemy.\n\nJutro.');
    expect(refusal()?.textContent).toContain('Akapit nie może mieć pustej linii w środku');
    expect(history.nextUndo).toBeNull();
    // What was typed stays for the author to mend, through a redraw too.
    expect(fields()[2]?.value).toBe('Płyniemy.\n\nJutro.');
    click(tabNamed('Mapa'));
    click(tabNamed('Odprawy'));
    expect(fields()[2]?.value).toBe('Płyniemy.\n\nJutro.');
    key(fields()[2] as Element, { key: 'Escape' });
    expect([fields()[2]?.value, refusal()]).toEqual(['Płyniemy na pułnoc.', null]);
    change(fields()[2] as HTMLTextAreaElement, 'Płyniemy.\n\nJutro.');
    change(fields()[2] as HTMLTextAreaElement, 'Płyniemy.\nJutro.');
    expect(refusal()).toBeNull();
    expect(history.nextUndo?.name.key).toBe('texts.steps.pageText');
  });

  it('finds the pages by name, rule and words, and gives Esc in an untouched paragraph to the page`s row', async () => {
    const { model } = await open();
    setConverted(model);
    const search = document.querySelector<HTMLInputElement>('.editor-pages__search input');
    const type = (value: string) => {
      if (search === null) throw new Error('no search');
      search.value = value;
      search.dispatchEvent(new Event('input'));
    };
    type('pułnoc');
    expect(rows()).toEqual([['Stara strona', 'z przekonwertowanej mapy', 'bez reguł']]);
    expect(document.querySelector('.editor-pages__list .editor-pages__found')?.textContent).toBe(
      'Pasuje 1 z 3 stron.',
    );
    type('odprawa');
    expect(rows().map((each) => (Array.isArray(each) ? each[0] : each))).toEqual(['Wstęp']);
    type('');
    click(row('Stara strona'));
    fields()[0]?.focus();
    key(fields()[0] as Element, { key: 'Escape' });
    expect(document.activeElement).toBe(row('Stara strona'));
  });

  it('adds a paragraph between two blocks, moves, centres, colours and removes it, one undo step each', async () => {
    const { model, history } = await open();
    const layout = () => {
      const page = model.main.briefing.pages[0];
      return page !== undefined && 'layout' in page ? page.layout : [];
    };
    expect(document.querySelector('.editor-pages__can')?.textContent).toBe(
      'Księga misji zna nagłówek, wyrównanie i kolor tekstu. Pogrubienia, kursywy ani cytatów w niej nie ma.',
    );
    // Esc closes the choice with the keyboard back on its „+”.
    const adder = document.querySelectorAll<HTMLButtonElement>('.editor-pages__add')[2] as HTMLButtonElement;
    click(adder);
    expect(document.activeElement?.textContent).toBe('Nagłówek');
    key(document.activeElement as Element, { key: 'Escape' });
    expect(document.activeElement).toBe(adder);

    addAt(2, 'Akapit');
    expect(layout()[2]).toEqual({ kind: 'body', text: 't14' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newBlock', params: {} });
    expect(blockKinds()).toEqual(['text', 'picture', 'text', 'text', 'voice']);
    expect(document.activeElement).toBe(fields()[2]);
    change(fields()[2] as HTMLTextAreaElement, 'Wpleciony akapit.');
    expect(model.main.strings.texts.t14).toEqual({ pol: 'Wpleciony akapit.' });

    click(control(blockAt(2), 'Przesuń niżej'));
    expect(layout().map((block) => block.kind)).toEqual(['title', 'picture', 'body', 'body', 'voice']);
    expect(layout()[3]).toEqual({ kind: 'body', text: 't14' });
    expect(history.nextUndo?.name.key).toBe('texts.steps.moveBlock');
    expect(document.activeElement).toBe(control(blockAt(3), 'Przesuń niżej'));
    click(control(blockAt(3), 'Do środka'));
    click(control(blockAt(3), 'Czerwony'));
    expect(layout()[3]).toEqual({ kind: 'body', text: 't14', align: 'center', color: 'red' });
    expect(control(blockAt(3), 'Czerwony').getAttribute('aria-pressed')).toBe('true');
    // A heading offers the book's ink and red alone, and no alignment.
    click(control(blockAt(3), 'Nagłówek'));
    expect(control(blockAt(3), 'Przygaszony').hidden).toBe(true);
    expect(blockAt(3).querySelector<HTMLElement>('.editor-pages__toggle')?.hidden).toBe(true);
    expect(control(blockAt(0), 'Przesuń wyżej').getAttribute('aria-disabled')).toBe('true');

    click(control(blockAt(3), 'Usuń blok'));
    expect(layout().map((block) => block.kind)).toEqual(['title', 'picture', 'body', 'voice']);
    expect(document.activeElement).toBe(document.querySelectorAll('.editor-pages__add')[3]);
    for (let step = 0; step < 6; step++) history.undo();
    await settled();
    expect(layout()[2]).toEqual({ kind: 'body', text: 't14' });
  });

  it('adds a picture that waits under its „+” for a file and enters the page with the one picked', async () => {
    const { model, history } = await open();
    addAt(4, 'Obraz');
    expect(blockKinds()).toEqual(['text', 'picture', 'text', 'voice', 'picture']);
    const waiting = blockAt(4);
    expect(waiting.dataset.pending).toBe('true');
    expect(history.nextUndo).toBeNull();
    click(control(waiting, 'Nie dodawaj'));
    expect(blockKinds()).toEqual(['text', 'picture', 'text', 'voice']);
    addAt(4, 'Obraz');
    const option = [...blockAt(4).querySelectorAll('[role="option"]')].find((each) =>
      each.textContent?.startsWith('Wstęp: obraz'),
    );
    click(option as Element);
    const page = model.main.briefing.pages[0];
    expect(page !== undefined && 'layout' in page ? page.layout.at(-1) : null).toEqual({
      kind: 'picture',
      asset: PICTURE,
    });
    expect(blockAt(4).dataset.pending).toBe('false');
    expect(history.nextUndo?.name.key).toBe('texts.steps.pagePicture');
  });

  it('adds and moves a converted page`s block in each language laid out alike, saying which are not', async () => {
    const { model } = await open();
    setConverted(model, {
      ...RICH_PAGE,
      ger: [{ kind: 'text', style: 'title', text: 'Reise' }],
    });
    click(row('Stara strona'));
    expect(document.querySelector('.editor-pages__blocknotes')?.textContent).toBe(
      'Ta strona ma inny układ w językach: Deutsch. Dodawanie, przesuwanie i usuwanie bloków ich nie zmienia.',
    );
    addAt(1, 'Pusta linia');
    click(control(blockAt(0), 'Przesuń niżej'));
    const page = model.main.briefing.pages[1];
    const kinds = (language: 'pol' | 'eng' | 'ger') =>
      page !== undefined && 'converted' in page ? page.converted[language]?.map((block) => block.kind) : [];
    expect([kinds('pol'), kinds('eng'), kinds('ger')]).toEqual([
      ['blank', 'text', 'picture', 'text', 'picture', 'icons'],
      ['blank', 'text', 'picture', 'text', 'picture', 'icons'],
      ['text'],
    ]);
    // A view of the map moves and goes, and its words stay as they are.
    expect(control(blockAt(5), 'Usuń blok').hidden).toBe(false);
    expect(blockAt(5).querySelector('textarea')).toBeNull();
  });

  it('shows the first rule beside a label the conversion made up, until the author names the page', async () => {
    const { model } = await open();
    const briefing = model.main.briefing;
    const numbered: Page[] = [
      { id: 'pg70', label: 'Strona 70', converted: {} },
      { id: 'pg71', label: 'Strona 71', converted: {} },
    ];
    model.setDocument(null, 'briefing', { ...briefing, pages: [...briefing.pages, ...numbered] }, ['texts']);
    const script = model.main.script;
    const [first, ...rest] = script.folders;
    if (first === undefined) throw new Error('the fixture has a folder');
    const rules = [...first.rules, showsPage('r5', 'Kupiec', ['pg70']), showsPage('r6', 'Żona', ['pg70'])];
    model.setDocument(null, 'script', { ...script, folders: [{ ...first, rules }, ...rest] }, ['rules']);
    click(tabNamed('Mapa'));
    click(tabNamed('Odprawy'));
    expect(rows().slice(2, 4)).toEqual([
      ['Strona 70', 'reguła #5 „Kupiec” i inne', 'z przekonwertowanej mapy', '2 reguły'],
      ['Strona 71', 'z przekonwertowanej mapy', 'bez reguł'],
    ]);
    click(row('Strona 70'));
    expect(nameField()?.value).toBe('Strona 70');
    change(nameField() as HTMLInputElement, 'Rozmowa z kupcem');
    expect(rows()[2]).toEqual(['Rozmowa z kupcem', 'z przekonwertowanej mapy', '2 reguły']);
  });

  it('turns the mission book to the language put beside, flips it back, a missing text in another', async () => {
    await openTextsStage(documents());
    click(tabNamed('Odprawy'));
    const book = () => document.querySelector('.editor-pages__book');
    const title = () => book()?.querySelector('.on-book__title')?.textContent;
    const prose = () => book()?.querySelector('.on-book__p')?.textContent;
    const flip = (name: string) =>
      [...document.querySelectorAll('.editor-pages__previewhead button')].find(
        (button) => button.textContent === name,
      );
    const switcher = () => document.querySelector('.editor-pages__previewhead .on-segmented');
    expect([title(), prose()]).toEqual(['Wstęp', 'Eryk przybił do brzegu.']);
    expect(switcher()?.hasAttribute('hidden')).toBe(true);
    click(languageChip('English'));
    expect([title(), prose()]).toEqual(['Introduction', 'Eryk przybił do brzegu.']);
    expect(switcher()?.hasAttribute('hidden')).toBe(false);
    click(flip('Polski') as Element);
    expect(title()).toBe('Wstęp');
    click(flip('English') as Element);
    expect(title()).toBe('Introduction');
    const notes = () =>
      [...document.querySelectorAll('.editor-pages__previewnotes')].map((box) => box.textContent).join(' ');
    // The session holds no bytes of the fixture's files.
    expect(notes()).toContain('Obrazu tej strony nie ma w edytorze, więc podgląd go nie rysuje.');
    expect(notes()).toContain('Nagrania tej strony nie ma w edytorze, więc podgląd go nie odtworzy.');
    expect(notes()).toContain(
      'Brak tłumaczenia po angielsku: tekst stoi po polsku, tak jak zobaczy go gracz.',
    );
    // Only a page that shows a view of the map reads otherwise in the game than here.
    click(row('Stara strona'));
    expect(notes()).not.toContain('Podgląd jest przybliżony');
    click(buttonNamed('Nowa strona'));
    expect(notes()).toContain('Strona nie ma jeszcze tekstu.');
    expect(book()?.textContent).not.toContain('Ta mapa nie ma odprawy.');
  });

  it('puts the keyboard on the block a press on the book`s page shows', async () => {
    const { model } = await open();
    const segment = (at: number) =>
      document.querySelector(`.editor-pages__book [data-segment="${at}"]`) as Element;
    // Each page reads its picture first, which the session holds no bytes of, and its paragraph next.
    click(segment(1));
    expect(document.activeElement).toBe(fields()[2]);
    setConverted(model);
    click(row('Stara strona'));
    // The book reads English, put beside: the keyboard goes to the English paragraph.
    click(segment(1));
    expect(document.activeElement).toBe(fields()[3]);
    expect(fields()[3]?.value).toBe('We sail north.');
  });

  it('is where a page`s missing text of „Tylko brakujące” leads, the keyboard on its field', async () => {
    await openTextsStage(documents());
    click(tabNamed('Teksty reguł'));
    click(buttonNamed('Tylko brakujące'));
    const link = [...document.querySelectorAll('.editor-texts__row')]
      .find((each) => each.querySelector('.editor-texts__where')?.textContent?.startsWith('Odprawa „Wstęp”'))
      ?.querySelector<HTMLElement>('.editor-texts__link');
    click(link as Element);
    expect(current()).toBe('Wstęp');
    expect(document.activeElement).toBe(fields()[3]);
  });
});

describe('the slots of a page`s files', () => {
  const PICTURE = '0123456789abcdef';
  const VOICE_PL = '1111111111111111';
  /** The picture's slot of the open page. */
  const pictureSlot = () => {
    const slot = document.querySelector<HTMLElement>(
      '.editor-pages__block[data-kind="picture"] .editor-files__slotbox',
    );
    if (slot === null) throw new Error('no picture slot');
    return slot;
  };
  /** The recording's slot of the language shown as `name`. */
  const voiceSlot = (name: string) => {
    const row = [...document.querySelectorAll<HTMLElement>('.editor-pages__voice')].find(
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
    // The block without its picture went: the keyboard stays at its place, on the „+” there.
    expect(document.activeElement).toBe(document.querySelectorAll('.editor-pages__add')[1]);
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
    expect(chosen(voiceSlot('English'))).toBe('Wstęp: nagranie (English) · 1 KiB');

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
    pickIn(voiceSlot('English'), 'lektor.wav');
    expect(play()?.textContent).toBe('Odtwórz');
    click(play() as Element);
    answers.set('drugi.wav', Promise.resolve(recording(60)));
    upload(voiceSlot('English'), 'drugi.wav', 'audio/wav');
    await ticks();
    expect(chosen(voiceSlot('English'))).toBe('Wstęp: nagranie (English) · 1 KiB');
    pickIn(voiceSlot('English'), 'lektor.wav');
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
    const row = [...document.querySelectorAll('.editor-files__row')].find(
      (each) => each.querySelector('b')?.textContent === 'Wstęp: nagranie (Polski)',
    );
    const link = [...(row?.querySelectorAll('button') ?? [])].find((each) =>
      each.textContent?.startsWith('odprawa „Wstęp”'),
    );
    click(link as Element);
    expect([current(), document.activeElement]).toEqual(['Wstęp', select(voiceSlot('Polski'))]);

    click(tabNamed('Pliki'));
    const remove = [...(row?.querySelectorAll('button') ?? [])].find((each) => each.textContent === 'Usuń');
    click(remove as Element);
    click(buttonNamed('Usuń plik'));
    await settled();
    click(tabNamed('Odprawy'));
    expect(chosen(voiceSlot('Polski'))).toBe('bez nagrania');
  });

  it('draws the picture and plays the recording the slots set in the preview`s book', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const { answers } = await openWithUploads();
    answers.set('fiord.png', Promise.resolve(picture(320, 200, { width: 320, height: 200 })));
    answers.set('lektor.wav', Promise.resolve(recording(40)));
    upload(pictureSlot(), 'fiord.png', 'image/png');
    await ticks();
    upload(voiceSlot('Polski'), 'lektor.wav', 'audio/wav');
    await ticks();
    const book = () => document.querySelector<HTMLElement>('.editor-pages__book');
    const notes = () =>
      [...document.querySelectorAll('.editor-pages__previewnotes')].map((box) => box.textContent).join(' ');
    expect(book()?.querySelector('.on-book__img')?.getAttribute('src')).toBe('blob:file');
    expect(notes()).toContain('Lektor czyta tę stronę po polsku.');
    expect(notes()).not.toContain('nie ma w edytorze');
    const row = () => book()?.querySelector<HTMLElement>('.on-voice');
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const slotPlay = () => voiceSlot('Polski').querySelector('.editor-files__slotplay') as Element;
    await frame();
    // The slot plays the recording, and the book follows it without having played it.
    click(slotPlay());
    await frame();
    expect([play.mock.calls.length, row()?.dataset.state]).toEqual([1, 'playing']);
    click(row()?.querySelector('[data-voice-toggle]') as Element);
    await frame();
    expect([play.mock.calls.length, row()?.dataset.state]).toEqual([1, 'paused']);
    click(row()?.querySelector('[data-voice-toggle]') as Element);
    await frame();
    expect([row()?.dataset.state, slotPlay().textContent]).toEqual(['playing', 'Pauza']);
    click(row()?.querySelector('[data-voice-toggle]') as Element);
    await frame();
    expect(row()?.dataset.state).toBe('paused');
    // The slot holds and resumes the one recording the book holds.
    expect(voiceSlot('Polski').querySelector('.editor-files__slotplay')?.textContent).toBe('Odtwórz');
    // The page keeps an English recording, so Polish says it reads without one.
    pickIn(voiceSlot('Polski'), 'bez nagrania');
    await settled();
    expect(notes()).toContain('Gracz czyta tę stronę po polsku bez lektora.');
  });

  it('shows a page naming a file the map lacks or of the other kind without a preview, and plays nothing', async () => {
    const { model } = await openWithUploads();
    // A recording whose bytes the session holds, named as the page's picture.
    const held = model.assetFiles.put({ type: 'audio/ogg', bytes: new Uint8Array([5, 5]) });
    model.setMeta(
      { ...model.meta, assets: [...model.meta.assets, { id: held, type: 'audio/ogg', bytes: 2 }] },
      ['assets'],
    );
    const briefing = model.main.briefing;
    const pages = briefing.pages.map((page) =>
      page.id === 'pg1' && 'layout' in page
        ? {
            ...page,
            layout: page.layout.map((block) =>
              block.kind === 'picture'
                ? { ...block, asset: held }
                : block.kind === 'voice'
                  ? { ...block, assets: { pol: 'ffffffffffffffff', eng: PICTURE } }
                  : block,
            ),
          }
        : page,
    );
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts', 'assets']);
    await settled();
    expect(pictureSlot().querySelector('.editor-files__thumb')?.textContent).toBe('bez podglądu');
    expect(pictureSlot().querySelector('img')?.hidden).toBe(true);
    for (const name of ['Polski', 'English']) {
      const play = voiceSlot(name).querySelector('.editor-files__slotplay');
      expect(play?.getAttribute('aria-disabled')).toBe('true');
    }
  });
});
