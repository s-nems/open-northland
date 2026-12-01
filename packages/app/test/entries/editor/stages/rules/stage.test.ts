// @vitest-environment jsdom

import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUB_MAP } from '../../../../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { focusArrivesBy, pressOnFocus } from '../../../../support/keyboard-focus.js';
import {
  buttonNamed,
  click,
  key,
  NO_CHOICES,
  openRulesStage as open,
  ruleRow as row,
  ruleRows as rows,
  rulesOf,
  searchRules as search,
  stubRulesLayout,
  VIEW_HEIGHT,
} from '../../../../support/rules-stage.js';

/** Design px of a view that holds about one row of the list. */
const ONE_ROW_VIEW = 40;
const numbers = () => rows().map((each) => each.querySelector('.editor-rules__number')?.textContent);
const summary = () => document.querySelector('.editor-rules__summary')?.textContent;
const picks = () =>
  rows()
    .filter((each) => each.hasAttribute('data-picked'))
    .map((each) => each.dataset.rule);
/** The fixture's script with rule `id` changed. */
function withRule(id: string, change: Record<string, unknown>): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === id ? { ...rule, ...change } : rule)),
    })),
  });
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Rules stage', () => {
  it('offers „Pokaż na mapie” beside a slot that names a place, and showing it makes no step', async () => {
    const { history, map } = await open();
    click(row(2));
    const show = document.querySelector<HTMLButtonElement>('[data-focus="conditions:0:show:area"]');
    expect(show?.getAttribute('aria-label')).toBe('Pokaż na mapie: „Wioska”');
    const step = history.nextUndo;
    click(show as Element);
    // „Wioska” lies past the fixture's small map, so the view goes to its centre.
    expect(map.placesShown()).toEqual([{ kind: 'node', hx: 20, hy: 22 }]);
    expect(history.nextUndo).toBe(step);
  });

  it('lists the folders in run order with their rules, numbered from 1, and the tags of each', async () => {
    const { words } = await open();
    const headings = [...document.querySelectorAll('.editor-rules__line--folder .editor-rules__folder-name')];
    expect(headings.map((node) => node.textContent)).toEqual(['Start', 'Koniec']);
    expect(numbers()).toEqual(['1', '2', '3', '4', '5']);
    const tags = (number: number) => row(number).querySelector('.editor-rules__tags')?.textContent;
    expect(tags(2)).toBe(words.rules.list.tags.offAtStart);
    expect(tags(4)).toBe(words.rules.list.tags.goal);
    expect(row(3).querySelector('.editor-rules__tag--glyph')).not.toBeNull();
    // A row says what kind of rule it is in the vocabulary's groups, and never its sentence.
    const { categories } = words.rules.vocabulary;
    const kinds = (number: number) =>
      [...row(number).querySelectorAll('.editor-rules__kind')].map((kind) => kind.getAttribute('aria-label'));
    expect(kinds(1)).toEqual([categories.flow, categories.messages, categories.places, categories.flow]);
    expect(kinds(2)).toEqual([categories.places, categories.goods, categories.players, categories.flow]);
    expect(row(1).querySelector('.editor-rules__name')?.textContent).toBe('Odprawa');
    expect(row(1).textContent).not.toContain('Na początku gry');
    // A rule without a name stands by what it waits for and its first action.
    expect(row(4).querySelector('.editor-rules__short')?.textContent).toContain(words.rules.list.arrow);
    // The line under the toolbar takes no room while the list is neither narrowed nor selected from.
    expect(document.querySelector<HTMLElement>('.editor-rules__countline')?.hidden).toBe(true);
  });

  it('narrows the list by the phrase of the search, and opens exactly the rule #n names', async () => {
    await open();
    // Group „Bjarni” is named by r2's condition and r3's action; each row shows where, the phrase marked.
    search('bjarni');
    expect(numbers()).toEqual(['2', '3']);
    expect(summary()).toBe('Pasuje 2 z 5');
    const hit = row(2).querySelector('.editor-rules__found');
    expect([hit?.querySelector('mark')?.textContent, row(2).querySelector('.editor-rules__short')]).toEqual([
      'Bjarni',
      null,
    ]);
    search('odpr');
    expect(row(1).querySelector('.editor-rules__name')?.innerHTML).toBe(
      '<mark class="editor-rules__mark">Odpr</mark>awa',
    );
    search('#4');
    expect(numbers()).toEqual(['4']);
    expect(row(4).getAttribute('aria-current')).toBe('true');
    click(buttonNamed('Wyczyść'));
    expect(numbers()).toHaveLength(5);
  });

  it('finds a seat by the lines that name it, whichever form of its name the search takes', async () => {
    await open();
    const found = (phrase: string) => {
      search(phrase);
      return numbers();
    };
    const byWord = found('gracz 1');
    expect(byWord.length).toBeGreaterThan(0);
    // „graczowi 1” stands in no sentence: only the seat finds it.
    expect([found('gracza 1'), found('graczowi 1'), found('1 (czerwony)'), found('GRACZ 1 (cz')]).toEqual([
      byWord,
      byWord,
      byWord,
      byWord,
    ]);
    // Each row marks the seat where its sentence names it.
    expect(rows().every((each) => each.querySelector('mark')?.textContent?.startsWith('1 ('))).toBe(true);
  });

  it('says how the match ends over the tabs, and shows the rules that give a win or a defeat', async () => {
    const { stage } = await open();
    const ending = (part: string) => document.querySelector(`.editor-rules__ending ${part}`)?.textContent;
    // Wins and defeats are counted apart: the fixture's r4 declares a player won.
    expect(ending('[data-key="ending.choice"]')).toBe('Własne reguły');
    expect(ending('.editor-rules__ending-counts')).toBe('1 reguła wygranej, 0 reguł porażkiPokaż je');
    click([...document.querySelectorAll('.editor-rules .on-tab')][1] as Element);
    // Asked from the Gracze stage, the list shows those rules with the keyboard in it.
    stage.showEnding();
    expect([numbers(), summary()]).toEqual([['4'], 'Pasuje 1 z 5']);
    expect(document.activeElement?.closest('.editor-rules__view')).not.toBeNull();
  });

  it('shows the rules with a field left empty when another stage asks, the keyboard in the list', async () => {
    const { stage } = await open();
    // `r5` sends people to a point not picked yet.
    stage.showUnfilled();
    expect([numbers(), summary()]).toEqual([['5'], 'Pasuje 1 z 5']);
    expect(document.activeElement?.closest('.editor-rules__view')).not.toBeNull();
  });

  it('opens the rule another stage names with the keyboard on the line it names', async () => {
    const { stage } = await open();
    stage.select('r4', { list: 'actions', index: 0 });
    expect(row(4).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:0:line');
  });

  it('shows the Reguły tab for a rule another stage names while another tab was open', async () => {
    const { stage } = await open();
    const tabNamed = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('.on-tab')].find((each) =>
        each.textContent?.startsWith(name),
      );
    tabNamed('Trybuty i sygnały')?.click();
    expect(tabNamed('Reguły')?.getAttribute('aria-selected')).toBe('false');
    stage.select('r4');
    expect(tabNamed('Reguły')?.getAttribute('aria-selected')).toBe('true');
    expect(row(4).getAttribute('aria-current')).toBe('true');
  });

  it('takes Esc in the search field as clearing it, and the list follows', async () => {
    await open();
    search('bjarni');
    const input = document.querySelector('.editor-rules__search input') as HTMLInputElement;
    key(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(numbers()).toHaveLength(5);
  });

  it('shows the rules that use the thing „Które używają” found by name', async () => {
    await open();
    click(buttonNamed('Filtry'));
    const field = document.querySelector<HTMLInputElement>('.editor-rules__uses-field input');
    if (field === null) throw new Error('no field');
    field.value = 'obszar wioska';
    field.dispatchEvent(new Event('input'));
    const hits = [...document.querySelectorAll('.editor-rules__hit')];
    expect(hits.map((hit) => hit.textContent)).toEqual(['Wioskaobszar']);
    click(hits[0] as Element);
    expect(numbers()).toEqual(['2']);
    expect(buttonNamed('Filtry (1)')).toBeDefined();
  });

  it('brings a row opened half under the stuck folder heading wholly into view', async () => {
    await open();
    const scroller = document.querySelector<HTMLElement>('.editor-rules__scroll') as HTMLElement;
    // Rule 1's row starts under the heading, 34 px tall, and the view's top cuts it.
    scroller.scrollTop = 50;
    scroller.dispatchEvent(new Event('scroll'));
    click(row(1));
    expect(scroller.scrollTop).toBe(0);
  });

  it('folds a folder by its heading and unfolds it by the heading again', async () => {
    await open();
    const heading = () =>
      document.querySelector('.editor-rules__line--folder .editor-rules__folder') as Element;
    click(heading());
    expect(numbers()).toEqual(['4', '5']);
    click(heading());
    expect(numbers()).toHaveLength(5);
  });

  it('adds a rule after the open one as one undo step, and follows the script back on undo', async () => {
    const { model, history } = await open();
    click(row(1));
    click(document.querySelector('.editor-rules__tools .on-button--primary') as Element);
    expect(numbers()).toHaveLength(6);
    expect(row(2).getAttribute('aria-current')).toBe('true');
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r6', 'r2', 'r3', 'r4', 'r5']);
    expect(history.nextUndo?.name.key).toBe('rules.steps.newRule');
    history.undo();
    expect(numbers()).toHaveLength(5);
  });

  it('refuses a new or copied rule once the rule ids ran out, saying so in a toast', async () => {
    const { model, toasts } = await open(withRule('r5', { id: 'r999999999' }));
    const before = model.main.script;
    click(row(1));
    click(document.querySelector('.editor-rules__tools .on-button--primary') as Element);
    expect([model.main.script, toasts.at(-1)]).toEqual([
      before,
      'Mapa wyczerpała numery tego rodzaju: nowej rzeczy nie da się dodać.',
    ]);
    click(buttonNamed('Duplikuj'));
    expect([model.main.script, toasts]).toEqual([before, [toasts[0], toasts[0]]]);
  });

  it('duplicates the rule or the selection under the keyboard with Ctrl + D, one step each', async () => {
    const { model, history, stage, toasts } = await open();
    const ids = () => model.main.script.folders.map((folder) => folder.rules.map((rule) => rule.id));
    click(row(2));
    row(2).focus();
    key(row(2), { key: 'd', ctrlKey: true });
    expect(ids()).toEqual([
      ['r1', 'r2', 'r6', 'r3'],
      ['r4', 'r5'],
    ]);
    expect(row(3).getAttribute('aria-current')).toBe('true');
    // r1 switches r2 on, and nothing its copy.
    expect(toasts.at(-1)).toBe(
      'Dodano #3, kopię reguły #2. Kopia jest wyłączona na starcie i nic jej nie włącza: dodaj ją tam, gdzie inna reguła włącza oryginał.',
    );
    history.undo();
    click(row(1));
    click(row(4), { ctrlKey: true });
    row(4).focus();
    key(row(4), { key: 'd', ctrlKey: true });
    expect(ids()).toEqual([
      ['r1', 'r6', 'r2', 'r3'],
      ['r4', 'r7', 'r5'],
    ]);
    expect(picks()).toEqual(['r6', 'r7']);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.duplicateRules', params: { count: 2 } });
    expect(toasts.at(-1)).toBe('Dodano 2 kopie pod oryginałami.');
    history.undo();
    stage.travelled();
    expect(picks()).toEqual(['r1', 'r4']);
    // The tool of a row the mouse is over copies that rule alone.
    click(row(5).parentElement?.querySelector('.editor-rules__row-tool') as Element);
    expect(ids()[1]).toEqual(['r4', 'r5', 'r6']);
  });

  it('shows „Gotowe reguły” pressed while they are open, and closes them to the rule open before', async () => {
    const { words } = await open();
    const recipes = buttonNamed(words.rules.list.recipes);
    const closedNote = () =>
      document.querySelector<HTMLElement>('.editor-rules__nothing .editor-stage__note');
    expect(recipes.getAttribute('aria-pressed')).toBe('true');
    // No rule was open: closing them says nothing is open.
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), closedNote()?.hidden]).toEqual(['false', false]);
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), closedNote()?.hidden]).toEqual(['true', true]);
    click(row(3));
    expect(recipes.getAttribute('aria-pressed')).toBe('false');
    click(recipes);
    expect(row(3).getAttribute('aria-current')).toBeNull();
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), row(3).getAttribute('aria-current')]).toEqual([
      'false',
      'true',
    ]);
  });

  it('selects a range with Shift and leaves the selection out of the game in one step', async () => {
    const { model, history, words } = await open();
    click(row(2));
    click(row(4), { shiftKey: true });
    click(row(5), { ctrlKey: true });
    click(row(5), { ctrlKey: true });
    expect(document.querySelector('.editor-rules__picked')?.textContent).toBe('Zaznaczono 3');
    click(buttonNamed(words.rules.list.bulk.skip));
    expect(
      rulesOf(model)
        .filter((rule) => rule.skip === true)
        .map((rule) => rule.id),
    ).toEqual(['r2', 'r3', 'r4']);
    expect(buttonNamed(words.rules.list.bulk.restore)).toBeDefined();
    history.undo();
    expect(rulesOf(model).some((rule) => rule.skip === true)).toBe(false);
  });

  it('deletes the selection after a dialog that lists the lines naming it, which may stay emptied', async () => {
    const { model, words } = await open();
    click(row(2), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.delete));
    const dialog = document.querySelector('dialog.editor-dialog');
    // r1 switches r2 on, r3 switches it off.
    const items = [...(dialog?.querySelectorAll('.editor-dialog__list li') ?? [])].map(
      (item) => item.textContent,
    );
    expect(items).toEqual(['#2', '#1 „Odprawa”: włącz regułę #2', '#3: wyłącz regułę #2']);
    click(buttonNamed('Usuń regułę, linie zostaw'));
    expect(document.querySelector('dialog.editor-dialog')).toBeNull();
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r3', 'r4', 'r5']);
    expect(rulesOf(model)[0]?.actions[2]).toEqual({ kind: 'switchOnRule', rule: null });
    expect(numbers()).toEqual(['1', '2', '3', '4']);
  });

  it("marks a rule's warnings from the map's problems, which „Z uwagami” filters by", async () => {
    const { stage, words } = await open();
    click(buttonNamed('Filtry'));
    const warnings = buttonNamed(words.rules.list.filters.toggles.warnings.label);
    const warning: ProblemRow = {
      section: 'warning',
      check: 'terrain.unknownMaterial',
      stage: 'rules',
      message: { key: 'test.row', params: {} },
      findings: [
        {
          check: 'terrain.unknownMaterial',
          subject: { subMap: null, thing: { kind: 'id', id: 'r4' } },
          message: { key: 'test.row', params: {} },
          fix: null,
        },
      ],
      blocksPlay: false,
    };
    stage.showProblems([warning]);
    expect(row(4).querySelector('.editor-mark')?.textContent).toBe('1');
    click(warnings);
    expect(numbers()).toEqual(['4']);
  });

  it('walks its lines with the arrows only once the keyboard put the focus there', async () => {
    await open();
    focusArrivesBy('click');
    row(1).focus();
    expect(pressOnFocus('ArrowDown')).toBe(false);
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
    focusArrivesBy('keyboard');
    row(2).focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(row(3));
  });

  it('lists as unused a rule off at the start that only it switches on', async () => {
    // r5 switches itself on; off at the start, nothing else can.
    await open(withRule('r5', { active: undefined }));
    click(buttonNamed('Filtry'));
    click(buttonNamed('Nieużywane'));
    expect(numbers()).toEqual(['5']);
  });

  it('keeps „Włączone na starcie” and „Wyłączone na starcie” apart', async () => {
    await open();
    click(buttonNamed('Filtry'));
    click(buttonNamed('Wyłączone na starcie'));
    expect(numbers()).toEqual(['2', '3']);
    click(buttonNamed('Włączone na starcie'));
    expect(numbers()).toEqual(['1', '4', '5']);
    expect(buttonNamed('Filtry (1)')).toBeDefined();
  });

  it("reads the map's texts and meta document again when they change", async () => {
    const base = rulesScript();
    const seats = base.seats.map((seat) => (seat.seat === 2 ? { ...seat, name: 't1' as const } : seat));
    const { model } = await open(ScriptSchema.parse({ ...base, seats }));
    // r3 waits for seat 2, named by the text t1.
    search('(witaj)');
    expect(numbers()).toContain('3');
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t1: { pol: 'Bjørn' } } }, [
      'texts',
    ]);
    search('(bjørn)');
    expect(numbers()).toContain('3');
  });

  it('shows the folders of a map without rules above its card, which follows the kind of map', async () => {
    const { model, words } = await open(
      ScriptSchema.parse({ ...rulesScript(), folders: [{ id: 'f1', rules: [] }] }),
    );
    const card = () => document.querySelector('.editor-rules__empty')?.textContent ?? '';
    expect(card()).toContain(words.rules.list.empty.scenario);
    model.setEditor({ ...model.editor, kind: 'skirmish' }, ['texts']);
    expect(card()).toContain(words.rules.list.empty.skirmish);
    click(buttonNamed('Nowy folder'));
    // The new folder's name takes the keyboard, ready to be typed over.
    const field = document.activeElement as HTMLInputElement;
    expect([field.className, field.value, model.main.script.folders[1]?.label]).toEqual([
      'editor-rules__folder-field',
      'Folder 2',
      'Folder 2',
    ]);
  });

  it('„Nowy folder” adds a folder with the keyboard in its name, naming it is a second step, and two undos take both back', async () => {
    const { model, history, stage } = await open();
    const folders = model.main.script.folders;
    const opened = history.state;
    click(buttonNamed('Nowy folder'));
    const field = document.activeElement as HTMLInputElement;
    expect([field.className, field.value, model.main.script.folders.length]).toEqual([
      'editor-rules__folder-field',
      'Folder 3',
      folders.length + 1,
    ]);
    expect(history.stepsTo(opened)).toBe(1);
    field.value = 'Zasadzka';
    key(field, { key: 'Enter' });
    expect([model.main.script.folders.at(-1)?.label, history.nextUndo?.name.key]).toEqual([
      'Zasadzka',
      'rules.steps.folderLabel',
    ]);
    expect(history.stepsTo(opened)).toBe(2);
    history.undo();
    history.undo();
    stage.travelled();
    expect([model.main.script.folders, history.nextUndo]).toEqual([folders, null]);
    const headings = [...document.querySelectorAll('.editor-rules__line--folder .editor-rules__folder-name')];
    expect(headings.map((node) => node.textContent)).toEqual(['Start', 'Koniec']);
  });

  it("counts on the „Grupy” tab the map's groups", async () => {
    const { model } = await open();
    const count = () =>
      [...document.querySelectorAll('.editor-rules .on-tab')]
        .find((tab) => tab.firstElementChild?.textContent === 'Grupy')
        ?.querySelector('.on-tab__count')?.textContent;
    expect(count()).toBe(String(model.main.script.groups.length));
    const groups = model.main.script.groups.slice(1);
    model.setDocument(null, 'script', { ...model.main.script, groups }, ['rules']);
    expect(count()).toBe(String(groups.length));
  });

  it('says on a sub-map without rules what a sub-map starts with, whatever the kind of the map', async () => {
    const { model, words } = await open(rulesScript(), NO_CHOICES, SUB_MAP);
    model.setEditor({ ...model.editor, kind: 'skirmish' }, ['texts']);
    const card = document.querySelector('.editor-rules__empty')?.textContent ?? '';
    expect(card).toContain(words.subMaps.emptyRules);
    expect(card).not.toContain(words.rules.list.empty.skirmish);
  });

  it("removes a sub-map's folder from the sub-map, and leaves the main map's ending folder of that id", async () => {
    const { model } = await open(rulesScript(), NO_CHOICES, SUB_MAP);
    const sub = model.subMaps.get(SUB_MAP);
    if (sub === undefined) throw new Error('the fixture holds a sub-map');
    const folders = [
      { id: 'f1', rules: [] },
      { id: 'f2', rules: [] },
    ] as const;
    model.setDocument(SUB_MAP, 'script', ScriptSchema.parse({ ...sub.script, folders }), ['rules']);
    model.setEditor({ ...model.editor, ending: { choice: 'ownRules', folder: 'f2' } }, ['rules']);
    const main = model.main.script;
    const remove = document.querySelectorAll<HTMLElement>(
      '.editor-rules__line--folder [aria-label^="Usuń folder"]',
    )[1];
    click(remove as Element);
    expect(model.subMaps.get(SUB_MAP)?.script.folders.map((folder) => folder.id)).toEqual(['f1']);
    expect([model.main.script, model.editor.ending.folder]).toEqual([main, 'f2']);
  });

  it('renames a folder in its heading, removes one into its neighbour and says what moving rules renumbers', async () => {
    const { model, history, toasts, stage } = await open();
    const headings = () =>
      [...document.querySelectorAll('.editor-rules__line--folder .editor-rules__folder-name')].map(
        (node) => node.textContent,
      );
    const tool = (folder: number, name: string) =>
      document.querySelectorAll<HTMLElement>(`.editor-rules__line--folder [aria-label^="${name}"]`)[folder];
    click(tool(1, 'Zmień nazwę') as Element);
    const field = document.activeElement as HTMLInputElement;
    field.value = 'Koniec';
    key(field, { key: 'Enter' });
    // The name the list shows already makes no step.
    expect(history.nextUndo?.name.key).toBeUndefined();
    click(tool(1, 'Zmień nazwę') as Element);
    (document.activeElement as HTMLInputElement).value = 'Finał';
    key(document.activeElement as Element, { key: 'Enter' });
    expect([headings(), history.nextUndo?.name.key]).toEqual([['Start', 'Finał'], 'rules.steps.folderLabel']);
    expect(document.activeElement?.closest('.editor-rules__line--folder')).not.toBeNull();
    // Moved to the first folder, rules 4 and 5 keep their numbers: nothing to say.
    click(row(4));
    click(row(5), { shiftKey: true });
    click(buttonNamed('Przenieś do folderu'));
    click(buttonNamed('Start'));
    expect(toasts).toEqual([]);
    click(row(1));
    click(row(2), { shiftKey: true });
    click(buttonNamed('Przenieś do folderu'));
    click(buttonNamed('Finał'));
    expect(toasts.at(-1)).toBe('Przeniesiono 2 reguły do folderu „Finał”: mają teraz numery #4 do #5.');
    click(tool(1, 'Usuń folder') as Element);
    click(buttonNamed('Usuń folder'));
    expect(model.main.script.folders.map((folder) => folder.rules.length)).toEqual([5]);
    expect([toasts.at(-1), history.nextUndo?.name.key]).toEqual([
      'Usunięto folder „Finał”.',
      'rules.steps.removeFolder',
    ]);
    expect(tool(0, 'Reguły mają')?.getAttribute('aria-disabled')).toBe('true');
    // Undo brings the removed folder's heading back with the keyboard on it, and of a rename too.
    const onHeading = () =>
      document.activeElement
        ?.closest('.editor-rules__line--folder')
        ?.querySelector('.editor-rules__folder-name')?.textContent;
    click(row(1));
    history.undo();
    stage.travelled();
    expect([headings(), onHeading()]).toEqual([['Start', 'Finał'], 'Finał']);
    // The two moves and then the rename, the first step.
    history.undo();
    history.undo();
    history.undo();
    stage.travelled();
    expect([headings(), history.nextUndo, onHeading()]).toEqual([['Start', 'Koniec'], null, 'Koniec']);
    // Redone, the removal leads to the folder its rules joined.
    for (let step = 0; step < 4; step++) history.redo();
    stage.travelled();
    expect([headings(), onHeading()]).toEqual([['Start'], 'Start']);
  });

  it('clears the search and the filters to show a rule it adds', async () => {
    const { model } = await open();
    search('bjarni');
    click(document.querySelector('.editor-rules__tools .on-button--primary') as Element);
    expect(numbers()).toHaveLength(6);
    expect(row(6).getAttribute('aria-current')).toBe('true');
    expect(rulesOf(model).at(-1)?.id).toBe('r6');
  });

  it('takes the open rule into the selection with the first Ctrl click and ends it with a plain click', async () => {
    await open();
    click(row(2));
    click(row(4), { ctrlKey: true });
    expect(picks()).toEqual(['r2', 'r4']);
    click(row(1));
    expect(picks()).toEqual([]);
  });

  it('drops from the selection the rules a search hides', async () => {
    await open();
    click(row(1), { ctrlKey: true });
    click(row(2), { ctrlKey: true });
    search('bjarni');
    search('');
    expect(picks()).toEqual(['r2']);
  });

  it('selects every rule shown with Ctrl + A, ends it with Esc and deletes with Delete', async () => {
    const { model } = await open();
    click(document.querySelector('.editor-rules__line--folder .editor-rules__folder') as Element);
    row(4).focus();
    key(row(4), { key: 'a', ctrlKey: true });
    expect(picks()).toEqual(['r4', 'r5']);
    key(row(4), { key: 'Escape' });
    expect(picks()).toEqual([]);
    row(5).focus();
    key(row(5), { key: 'Delete' });
    click(buttonNamed('Usuń regułę'));
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(document.activeElement?.closest('.editor-rules__lines')).not.toBeNull();
  });

  it('keeps the keyboard in the list after Esc ends a selection or leaves the empty search', async () => {
    const { words } = await open();
    click(row(1), { ctrlKey: true });
    click(row(2), { ctrlKey: true });
    const skip = buttonNamed(words.rules.list.bulk.skip);
    skip.focus();
    key(skip, { key: 'Escape' });
    expect([picks(), document.activeElement?.closest('.editor-rules__lines')]).toEqual([
      [],
      expect.anything(),
    ]);
    const field = document.querySelector<HTMLInputElement>('.editor-rules__tools input[type="search"]');
    field?.focus();
    key(field as Element, { key: 'Escape' });
    expect(document.activeElement?.closest('.editor-rules__lines')).not.toBeNull();
  });

  it('removes the folder of a heading Delete is pressed on, whatever rules are selected', async () => {
    const { model } = await open();
    click(row(1), { ctrlKey: true });
    const heading = document.querySelectorAll<HTMLElement>(
      '.editor-rules__line--folder .editor-rules__folder',
    )[1];
    heading?.focus();
    key(heading as Element, { key: 'Delete' });
    click(buttonNamed('Usuń folder'));
    expect([model.main.script.folders.length, rulesOf(model)]).toHaveLength(2);
    expect(model.main.script.folders.map((folder) => folder.rules.length)).toEqual([5]);
  });

  it('moves the selection to a folder as one step that counts it, the moved rules in view', async () => {
    const { model, history, words } = await open();
    // A view one row tall, so the rules moved to the end of the list leave it.
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(ONE_ROW_VIEW);
    const scroller = document.querySelector<HTMLElement>('.editor-rules__scroll') as HTMLElement;
    click(row(1), { ctrlKey: true });
    click(row(2), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.move));
    click(buttonNamed('Koniec'));
    expect(model.main.script.folders.map((folder) => folder.rules.map((rule) => rule.id))).toEqual([
      ['r3'],
      ['r4', 'r5', 'r1', 'r2'],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.moveRules', params: { count: 2 } });
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });

  it('drags a rule onto a heading and the selection between two rows, a step each, and Esc takes a drag back', async () => {
    const { model, history, toasts } = await open();
    const order = () => model.main.script.folders.map((folder) => folder.rules.map((rule) => rule.id));
    // jsdom lays out nothing: the list's lines stand at their design px from the page's top, headings
    // 34 px and rows 32 px tall.
    const pointer = (type: string, target: EventTarget, clientY: number): void => {
      const buttons = type === 'pointerup' ? 0 : 1;
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientY, buttons }));
    };
    const drag = (from: Element, fromY: number, toY: number, before?: () => void): void => {
      pointer('pointerdown', from, fromY);
      pointer('pointermove', document.body, toY);
      before?.();
      pointer('pointerup', document.body, toY);
      // The release's click belongs to the drag and opens no rule.
      click(from);
    };

    // #1 onto the heading of „Koniec” (130 to 164 px): the end of that folder, its new number said.
    drag(row(1), 40, 140);
    expect(order()).toEqual([
      ['r2', 'r3'],
      ['r4', 'r5', 'r1'],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.moveRule', params: {} });
    expect([toasts.at(-1), document.querySelector('.editor-rules__row[aria-current="true"]')]).toEqual([
      'Przeniesiono 1 regułę do folderu „Koniec”: ma teraz numer #5.',
      null,
    ]);

    // Three selected rules dragged by one of them onto the lower half of #1's row: between r2 and r3.
    click(row(1), { ctrlKey: true });
    click(row(3), { ctrlKey: true });
    click(row(5), { ctrlKey: true });
    drag(row(3), 140, 60, () =>
      expect(document.querySelector('.editor-rules__ghost')?.textContent).toBe('3 reguły'),
    );
    expect(order()).toEqual([['r2', 'r4', 'r1', 'r3'], ['r5']]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.moveRules', params: { count: 3 } });
    history.undo();
    expect(order()).toEqual([
      ['r2', 'r3'],
      ['r4', 'r5', 'r1'],
    ]);

    // Esc during a drag takes it back alone: the selection stays and nothing moves.
    const picked = picks();
    pointer('pointerdown', row(1), 40);
    pointer('pointermove', document.body, 140);
    key(document.body, { key: 'Escape' });
    pointer('pointerup', document.body, 140);
    expect([order(), picks(), history.nextRedo?.name.key]).toEqual([
      [
        ['r2', 'r3'],
        ['r4', 'r5', 'r1'],
      ],
      picked,
      'rules.steps.moveRules',
    ]);
  });

  it('moves the rule the keyboard stands on one place with Alt and an arrow, over a folder heading too', async () => {
    const { model } = await open();
    const order = () => model.main.script.folders.map((folder) => folder.rules.map((rule) => rule.id));
    focusArrivesBy('keyboard');
    row(3).focus();
    key(row(3), { key: 'ArrowDown', altKey: true });
    expect(order()).toEqual([
      ['r1', 'r2'],
      ['r3', 'r4', 'r5'],
    ]);
    // The keyboard stays on the moved rule, so the next press moves it on.
    key(document.activeElement as Element, { key: 'ArrowDown', altKey: true });
    expect(order()).toEqual([
      ['r1', 'r2'],
      ['r4', 'r3', 'r5'],
    ]);
  });

  it('folds and unfolds a heading the keyboard stands on with the left and right arrows', async () => {
    await open();
    focusArrivesBy('keyboard');
    const heading = document.querySelector<HTMLButtonElement>(
      '.editor-rules__line--folder .editor-rules__folder',
    );
    heading?.focus();
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(numbers()).toEqual(['4', '5']);
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(numbers()).toHaveLength(5);
  });
});
