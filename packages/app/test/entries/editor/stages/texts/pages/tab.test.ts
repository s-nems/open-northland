// @vitest-environment jsdom

import type { MapDocuments, PageId, Rule } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../../../../editor/test/fixtures/texts.js';
import {
  buttonNamed,
  click,
  key,
  openTextsStage,
  settled,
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

/** The Texts stage over {@link documents} on „Odprawy”. */
async function open() {
  const opened = await openTextsStage(documents());
  click(tabNamed('Odprawy'));
  return opened;
}

const rows = () =>
  [...document.querySelectorAll('.editor-pages__items > li')].map((item) =>
    item.classList.contains('editor-pages__heading')
      ? item.textContent
      : [...item.querySelectorAll('b, small, span')].map((part) => part.textContent),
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
/** The fields of the open page's title and text, the required language's first. */
const fields = () => [
  ...document.querySelectorAll<HTMLInputElement>('.editor-pages__made .editor-texts__field'),
];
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
    change(fields()[2] as HTMLInputElement, 'Eryk przybił do brzegu o świcie.');
    expect([pressed.isConnected, link?.isConnected]).toEqual([true, true]);
  });

  it('opens the page an undo or redo changed, on the tab and the field it changed', async () => {
    const { stage, history } = await open();
    change(fields()[2] as HTMLInputElement, 'Eryk przybił do brzegu o świcie.');
    click(row('Stara strona'));
    click(tabNamed('Mapa'));
    history.undo();
    stage.travelled();
    expect([current(), tabNamed('Odprawy').getAttribute('aria-selected')]).toEqual(['Wstęp', 'true']);
    expect(document.activeElement).toBe(fields()[2]);
    await settled();
    expect(current()).toBe('Wstęp');

    click(row('Stara strona'));
    click(deleteButton());
    history.undo();
    stage.travelled();
    expect(current()).toBe('Stara strona');
  });

  it('writes the title in the required language and its translation, each one undo step', async () => {
    const { model, history } = await open();
    const [title, translation] = fields();
    change(title as HTMLInputElement, 'Przybycie');
    expect(model.main.strings.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Introduction' });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pageText', params: {} });
    change(translation as HTMLInputElement, 'Arrival');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.translation', params: {} });
    expect(model.main.strings.texts.t10).toEqual({ pol: 'Przybycie', eng: 'Arrival' });
  });

  it('opens each rule that shows the page at its line with the trail back; a sub-map`s rule leads nowhere', async () => {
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

  it('shows a converted page as it is and replaces it with an editor page that keeps its text', async () => {
    const { model } = await open();
    click(row('Stara strona'));
    expect(nameField()?.readOnly).toBe(true);
    click(buttonNamed('Zastąp stroną edytora'));
    expect(document.activeElement).toBe(fields()[0]);
    expect(model.main.briefing.pages[1]).toMatchObject({ id: 'pg2', label: 'Stara strona' });
    expect(rows()[1]).toEqual(['Stara strona', 'strona edytora', 'bez reguł']);
    expect(fields().map((field) => field.value)).toEqual(['', '', 'Stara strona', 'Old page']);
  });

  it('shows the page in the mission book in the language picked, a missing text in another', async () => {
    await open();
    const book = () => document.querySelector('.editor-pages__book');
    const title = () => book()?.querySelector('.on-book__title')?.textContent;
    const prose = () => book()?.querySelector('.on-book__p')?.textContent;
    expect([title(), prose()]).toEqual(['Wstęp', 'Eryk przybił do brzegu.']);
    const english = [...document.querySelectorAll('.editor-pages__previewhead button')].find(
      (button) => button.textContent === 'English',
    );
    click(english as Element);
    expect([title(), prose()]).toEqual(['Introduction', 'Eryk przybił do brzegu.']);
    // The text reads in Polish, whose recording the narration row stands for.
    expect(book()?.querySelector('.on-voice')?.hasAttribute('inert')).toBe(true);
    const notes = () =>
      [...document.querySelectorAll('.editor-pages__previewnotes')].map((box) => box.textContent).join(' ');
    expect(notes()).toContain('Lektor czyta tę stronę.');
    expect(notes()).toContain(
      'Brak tłumaczenia po angielsku: tekst stoi po polsku, tak jak zobaczy go gracz.',
    );
    click(row('Stara strona'));
    expect(notes()).toContain('Podgląd jest przybliżony');
    click(buttonNamed('Nowa strona'));
    expect(notes()).toContain('Strona nie ma jeszcze tekstu.');
    expect(book()?.textContent).not.toContain('Ta mapa nie ma odprawy.');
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
