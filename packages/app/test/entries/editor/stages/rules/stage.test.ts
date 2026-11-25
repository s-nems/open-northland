// @vitest-environment jsdom
import type { ProblemRow } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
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

/** The Rules stage over the fixture's rules script: folder „Start” r1 to r3, folder „Koniec” r4, r5. */
async function open(): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(rulesScript());
  const history = createHistory();
  const stage = createRulesStage({
    words,
    model,
    history,
    content: CONTENT,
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
    expect(row(1).getAttribute('data-tip')).toContain('Na początku gry');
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
    click(buttonNamed('Wyczyść filtry'));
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
});
