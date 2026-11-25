// @vitest-environment jsdom

import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import type { ContentChoices } from '../../../../../src/entries/editor/stages/rules/addons/choices.js';
import type { ContentNames } from '../../../../../src/entries/editor/stages/rules/content-names.js';
import { createRulesStage, type RulesStage } from '../../../../../src/entries/editor/stages/rules/stage.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../../support/keyboard-focus.js';

const CONTENT: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};
const CHOICES: ContentChoices = { tribes: [], fighters: [], buildings: [], ships: [], carts: [] };
/** Design px the list's view is tall: every line of the fixture fits. */
const VIEW_HEIGHT = 600;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: RulesStage;
}

/** The Rules stage over the fixture's rules script, folder „Start” r1 to r3 and folder „Koniec” r4, r5,
 *  or over `script`. */
async function open(script: ScriptDocument = rulesScript()): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script);
  const history = createHistory();
  const stage = createRulesStage({
    words,
    model,
    history,
    content: CONTENT,
    choices: CHOICES,
    toast: () => {},
    openStage: () => {},
    frame: () => document.body,
    scale: () => 1,
  });
  document.body.append(stage.element);
  stage.showProblems(null);
  return { words, model, history, stage };
}

const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-rules__row')];
const numbers = () => rows().map((row) => row.querySelector('.editor-rules__number')?.textContent);
const row = (number: number) => {
  const found = rows().find(
    (each) => each.querySelector('.editor-rules__number')?.textContent === String(number),
  );
  if (found === undefined) throw new Error(`no row ${number}`);
  return found;
};
const buttonNamed = (name: string) => {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
};
const click = (node: Element, keys: MouseEventInit = {}) =>
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
const search = (text: string) => {
  const input = document.querySelector<HTMLInputElement>('.editor-rules__search input');
  if (input === null) throw new Error('no search field');
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const summary = () => document.querySelector('.editor-rules__summary')?.textContent;
const rulesOf = (model: MapModel) => model.main.script.folders.flatMap((folder) => folder.rules);
const picks = () =>
  rows()
    .filter((each) => each.hasAttribute('data-picked'))
    .map((each) => each.dataset.rule);
const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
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

describe('the Rules stage', () => {
  it('says so on a map whose rules the editor does not read yet', async () => {
    const words = await loadEditorMessages('pol');
    const stage = createRulesStage({
      words,
      model: null,
      history: createHistory(),
      content: CONTENT,
      choices: CHOICES,
      toast: () => {},
      openStage: () => {},
      frame: () => document.body,
      scale: () => 1,
    });
    expect(stage.element.textContent).toContain(words.rules.list.unavailable);
    expect(stage.element.querySelector('.editor-rules__row')).toBeNull();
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
    expect(row(1).getAttribute('aria-description')).toContain('Na początku gry');
    expect(summary()).toBe('5 reguł, 2 foldery, w kolejności sprawdzania');
  });

  it('narrows the list by the words of the search, and opens exactly the rule #n names', async () => {
    await open();
    // Group „Bjarni” is named by r2's condition and r3's action.
    search('bjarni');
    expect(numbers()).toEqual(['2', '3']);
    expect(summary()).toBe('Pasuje 2 z 5');
    search('#4');
    expect(numbers()).toEqual(['4']);
    expect(row(4).getAttribute('aria-current')).toBe('true');
    click(buttonNamed('Wyczyść'));
    expect(numbers()).toHaveLength(5);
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

  it('folds a folder by its heading, and every folder at once', async () => {
    await open();
    click(document.querySelector('.editor-rules__line--folder .editor-rules__folder') as Element);
    expect(numbers()).toEqual(['4', '5']);
    click(buttonNamed('Rozwiń'));
    expect(numbers()).toHaveLength(5);
    click(buttonNamed('Zwiń'));
    expect(numbers()).toEqual([]);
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
    expect(rulesOf(model)[0]?.actions[2]).toEqual({ op: 'ActivateMission', rule: null });
    expect(numbers()).toEqual(['1', '2', '3', '4']);
  });

  it("marks a rule's warnings from the map's problems, which „Z uwagami” waits for", async () => {
    const { stage, words } = await open();
    click(buttonNamed('Filtry'));
    const warnings = buttonNamed(words.rules.list.filters.toggles.warnings.label);
    expect(warnings.getAttribute('aria-disabled')).toBe('true');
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
    expect(warnings.hasAttribute('aria-disabled')).toBe(false);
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
    await open(withRule('r5', { active: false }));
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
    expect(row(3).getAttribute('aria-description')).toContain('gracz 2 (Witaj)');
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t1: { pol: 'Bjørn' } } }, [
      'texts',
    ]);
    expect(row(3).getAttribute('aria-description')).toContain('gracz 2 (Bjørn)');
  });

  it('shows the folders of a map without rules above its card, which follows the kind of map', async () => {
    const { model, words } = await open(
      ScriptSchema.parse({ ...rulesScript(), folders: [{ id: 'f1', rules: [] }] }),
    );
    const card = () => document.querySelector('.editor-rules__empty')?.textContent ?? '';
    expect(card()).toContain(words.rules.list.empty.scenario);
    model.setMeta({ ...model.meta, kind: 'skirmish' }, ['texts']);
    expect(card()).toContain(words.rules.list.empty.skirmish);
    click(buttonNamed('Nowy folder'));
    const headings = [...document.querySelectorAll('.editor-rules__line--folder .editor-rules__folder-name')];
    expect(headings.map((node) => node.textContent)).toEqual(['Folder 1', 'Folder 2']);
    expect(model.main.script.folders[1]?.label).toBe('Folder 2');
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

  it('moves the selection to a folder as one step that counts it', async () => {
    const { model, history, words } = await open();
    click(row(1), { ctrlKey: true });
    click(row(2), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.move));
    click(buttonNamed('Koniec'));
    expect(model.main.script.folders.map((folder) => folder.rules.map((rule) => rule.id))).toEqual([
      ['r3'],
      ['r4', 'r5', 'r1', 'r2'],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.moveRules', params: { count: 2 } });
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
