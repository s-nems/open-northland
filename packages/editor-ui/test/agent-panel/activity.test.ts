// @vitest-environment jsdom
import { type Change, createHistory, type History } from '@open-northland/editor/history';
import { bcp47Tag } from '@open-northland/i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAgentActivity } from '../../src/agent/activity.js';
import { mountAgentActivity } from '../../src/agent-panel/activity.js';
import { createPopover } from '../../src/controls/popover.js';
import type { ToastActions } from '../../src/controls/toast.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';

let words: EditorMessages['agent']['activity'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent.activity;
});
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => document.body.replaceChildren());

/** A step of one number on the fake map, applied as the editor applies one before recording it. */
function record(history: History, applied: number[], value: number): { before: object; after: object } {
  const before = history.state;
  const change: Change = {
    stage: 'rules',
    subMap: null,
    name: { key: 'rules.steps.agent', params: {} },
    apply: () => applied.push(value),
    revert: () => applied.splice(applied.lastIndexOf(value), 1),
    bytes: 1,
  };
  change.apply();
  history.record(change);
  return { before, after: history.state };
}

/** The part in a popover under its button, over an activity that follows one map; `time` formats the
 *  log's times. */
function mounted(time?: (at: number) => string) {
  const frame = document.body.appendChild(document.createElement('div'));
  const anchor = frame.appendChild(document.createElement('button'));
  const popover = createPopover(frame, anchor, 'editor-agent__panel', 'AI');
  const activity = createAgentActivity();
  const history = createHistory();
  const applied: number[] = [];
  const mapListeners = new Set<() => void>();
  activity.attach({
    history,
    listen: (listener) => {
      mapListeners.add(listener);
      return () => mapListeners.delete(listener);
    },
  });
  /** A change of the map, as a player's stroke makes one per input event. */
  const mapChanged = (): void => {
    for (const listener of mapListeners) listener();
  };
  const toasts: { text: string; actions?: ToastActions }[] = [];
  const part = mountAgentActivity({
    words,
    activity,
    popover,
    anchor,
    toast: (text, actions) => toasts.push(actions === undefined ? { text } : { text, actions }),
    scale: () => 1,
    localeTag: bcp47Tag('pol'),
    ...(time === undefined ? {} : { time }),
  });
  popover.body.append(part.status, part.element);
  anchor.addEventListener('click', () => popover.toggle());
  /** One call of the agent that records the step `value`. */
  const agentWrite = (note: string, value: number): void => {
    const ended = activity.begin('apply_edits', { note }, true);
    activity.wrote(history, record(history, applied, value));
    ended({ isError: false });
  };
  const query = (selector: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`no ${selector}`);
    return found;
  };
  return { anchor, popover, activity, history, applied, toasts, agentWrite, query, mapChanged };
}

describe('the AI popover’s activity', () => {
  it('asks on „Anuluj” before it undoes, then offers „Przywróć” in a toast that redoes it all', () => {
    const { anchor, history, applied, toasts, agentWrite, query } = mounted();
    agentWrite('Add the quest', 1);
    record(history, applied, 2);
    anchor.click();
    query('.editor-agent__back').click();
    const dialog = query('dialog');
    expect(dialog.textContent).toContain('Zostaną cofnięte 2 kroki');
    expect(dialog.textContent).toContain('W tym 1 Twój');
    expect(document.activeElement?.textContent).toBe('Anuluj');
    const confirm = [...dialog.querySelectorAll('button')].find(
      (each) => each.textContent === 'Cofnij zmiany',
    );
    confirm?.click();
    expect(applied).toEqual([]);
    const [toast] = toasts;
    expect(toast?.text).toBe('Cofnięto 2 kroki: mapa jest taka jak przed zmianami agenta.');
    const restore = toast?.actions;
    if (restore === undefined || !('run' in restore)) throw new Error('no single action');
    expect(restore.label).toBe('Przywróć');
    restore.run();
    expect(applied).toEqual([1, 2]);
    expect(toasts.at(-1)?.text).toBe('Przywrócono 2 kroki.');
  });
});
