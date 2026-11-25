import type { MapDocuments } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { vi } from 'vitest';
import { textsFixture } from '../../../editor/test/fixtures/texts.js';
import {
  createTextsStage,
  type RuleOpening,
  type TextsStage,
} from '../../src/entries/editor/stages/texts/stage.js';
import type { UploadConverter } from '../../src/entries/editor/uploads/convert.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/editor/index.js';

/** Design px the table's view is tall: every row of the fixture fits. */
const VIEW_HEIGHT = 900;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

/**
 * What jsdom lacks for the Texts stage: a size for the table's view, no resize observer, a modal dialog
 * that opens and closes, and fonts that never finish loading for the mission book. Call in `beforeEach`;
 * `vi.restoreAllMocks()` and `vi.unstubAllGlobals()` undo all but the fonts.
 */
export function stubTextsLayout(): void {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
}

export interface OpenedTexts {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: TextsStage;
  /** Each rule the stage asked the Rules stage to open, with where and the trail back. */
  readonly opened: readonly { readonly rule: string; readonly from: RuleOpening }[];
  /** Every toast the stage showed, in order. */
  readonly toasts: readonly string[];
}

/** A converter for tests no upload reaches. */
export const NO_UPLOADS: UploadConverter = {
  convert: () => Promise.reject(new Error('no upload in this test')),
  dispose: () => {},
};

/** The Texts stage in Polish over `documents`, by default the texts fixture, appended to the page,
 *  converting uploads with `uploads`. */
export async function openTextsStage(
  documents: MapDocuments = textsFixture().map,
  uploads: UploadConverter = NO_UPLOADS,
): Promise<OpenedTexts> {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(documents);
  const history = createHistory();
  const opened: { rule: string; from: RuleOpening }[] = [];
  const toasts: string[] = [];
  const stage = createTextsStage({
    words,
    model,
    history,
    frame: () => document.body,
    scale: () => 1,
    openRule: (rule, from) => opened.push({ rule, from }),
    toast: (text) => toasts.push(text),
    uploads,
  });
  document.body.append(stage.element);
  return { words, model, history, stage, opened, toasts };
}

export const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
export const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

/** The tab of the stage whose words start with `name`. */
export function tabNamed(name: string): Element {
  const found = [...document.querySelectorAll('.on-tab')].find((tab) => tab.textContent?.startsWith(name));
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
}

export function buttonNamed(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

/** The model tells the stage a change after the step, in a microtask. */
export const settled = () => Promise.resolve();
