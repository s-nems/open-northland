import type { Rule, ScriptDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import type { ContentChoices } from '../../src/entries/editor/stages/rules/addons/choices.js';
import type { ContentNames } from '../../src/entries/editor/stages/rules/content-names.js';
import { createRulesStage, type RulesStage } from '../../src/entries/editor/stages/rules/stage.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/editor/index.js';

/** Content names as stored, which the Rules stage's tests read back. */
export const STORED_NAMES: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};
/** Content that offers the add-on forms nothing. */
export const NO_CHOICES: ContentChoices = {
  tribes: [],
  fighters: [],
  buildings: [],
  ships: [],
  carts: [],
  equipment: [],
  weapons: [],
  species: [],
  jobs: [],
  ages: [],
  vehicles: [],
  goods: [],
  houses: [],
  landscapes: [],
  sounds: [],
};
/** Design px the rule list's view is tall: every line of the fixture fits. */
export const VIEW_HEIGHT = 600;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

/**
 * What jsdom lacks for the Rules stage: a size for the rule list's view, no resize observer, a modal
 * dialog that opens and closes, and scrolling into view. Call in `beforeEach`; `vi.restoreAllMocks()`
 * and `vi.unstubAllGlobals()` undo it.
 */
export function stubRulesLayout(): void {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.scrollIntoView = () => {};
}

export interface OpenedStage {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: RulesStage;
  /** Every toast the stage showed, in order. */
  readonly toasts: string[];
  /** Every stage the Rules stage asked to open. */
  readonly opens: string[];
}

/** The Rules stage in Polish over the fixture's rules script, folder „Start” r1 to r3 and folder
 *  „Koniec” r4, r5, or over `script`. */
export async function openRulesStage(script: ScriptDocument = rulesScript()): Promise<OpenedStage> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script);
  const history = createHistory();
  const toasts: string[] = [];
  const opens: string[] = [];
  const stage = createRulesStage({
    words,
    model,
    history,
    content: STORED_NAMES,
    choices: NO_CHOICES,
    maps: [],
    frame: () => document.body,
    scale: () => 1,
    toast: (text) => toasts.push(text),
    openStage: (next) => opens.push(next),
  });
  document.body.append(stage.element);
  stage.showProblems(null);
  return { words, model, history, stage, toasts, opens };
}

export const ruleRows = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-rules__row')];
/** The row of the rule numbered `number` in run order. */
export function ruleRow(number: number): HTMLButtonElement {
  const found = ruleRows().find(
    (each) => each.querySelector('.editor-rules__number')?.textContent === String(number),
  );
  if (found === undefined) throw new Error(`no row ${number}`);
  return found;
}
/** The button whose text is `name`. */
export function buttonNamed(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}
export const click = (node: Element, keys: MouseEventInit = {}) =>
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
export const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
/** Type `text` into the rule list's search. */
export function searchRules(text: string): void {
  const input = document.querySelector<HTMLInputElement>('.editor-rules__search input');
  if (input === null) throw new Error('no search field');
  input.value = text;
  input.dispatchEvent(new Event('input'));
}
export const rulesOf = (model: MapModel): Rule[] =>
  model.main.script.folders.flatMap((folder) => folder.rules);
