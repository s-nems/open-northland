// @vitest-environment jsdom

import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const picker = () => document.querySelector<HTMLElement>('.editor-picker');
const field = () => {
  const input = picker()?.querySelector<HTMLInputElement>('.editor-picker__search input');
  if (input === null || input === undefined) throw new Error('no picker search');
  return input;
};
const findIn = (text: string) => {
  const input = field();
  input.value = text;
  input.dispatchEvent(new Event('input'));
};

const entries = () =>
  [...document.querySelectorAll('.editor-picker__entry .editor-picker__line')].map(
    (line) => line.textContent,
  );
const chosen = () =>
  document.querySelector('.editor-picker__entry[aria-pressed="true"] .editor-picker__line')?.textContent;
const addButton = (list: 'conditions' | 'actions') =>
  [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
    (node) => node.dataset.focus === `${list}:add`,
  ) as Element;

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the picker', () => {
  it('adds the chosen entry with Enter as one step, setStance both ways in one row', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(4));
    click(addButton('actions'));
    findIn('setStance');
    expect(chosen()).toBe('ustaw stosunek gracza … wobec gracza …: …, w obie strony');
    key(field(), { key: 'Enter' });
    expect(picker()).toBeNull();
    expect(rulesOf(model)[3]?.actions.map((line) => line.kind)).toEqual([
      'winMatch',
      'setStance',
      'setStance',
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.newAction');
    expect(document.querySelectorAll('.editor-rule__line[data-line^="actions:"]')).toHaveLength(2);
  });

  it('takes the pause out when a time condition comes, and says so', async () => {
    const { model, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(addButton('conditions'));
    findIn('timePassed');
    key(field(), { key: 'Enter' });
    expect(rulesOf(model)[2]?.conditions).toEqual([
      { kind: 'timePassed', seconds: null },
      { kind: 'seatDefeated', seat: 2 },
    ]);
    expect(toasts.at(-1)).toBe('Edytor usunął linię „nie częściej niż co 1 min”, którą sam dopisał.');
  });

  it('leads to the interval a repeating rule has in place of a second one', async () => {
    const base = rulesScript();
    const script = ScriptSchema.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r3'
            ? {
                ...rule,
                conditions: [
                  { kind: 'timePassed', seconds: 300 },
                  { kind: 'seatDefeated', seat: 2 },
                ],
              }
            : rule,
        ),
      })),
    });
    const { model, words } = await openRulesStage(script);
    click(ruleRow(3));
    click(addButton('conditions'));
    findIn('timePassed');
    expect(picker()?.textContent).toContain('Ta reguła powtarza się już co 5 min.');
    click(buttonNamed(words.rules.picker.changeInterval));
    expect(rulesOf(model)[2]?.conditions).toHaveLength(2);
    expect(document.activeElement?.closest('[data-line="conditions:0:line"]')).not.toBeNull();
  });

  it('offers the most used and the other kind when nothing matches', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    findIn('spawn');
    expect(entries()).toEqual([]);
    click(buttonNamed('Szukaj w skutkach (5)'));
    expect(picker()?.getAttribute('aria-label')).toBe(words.rules.picker.actions);
    expect(field().value).toBe('spawn');
    expect(chosen()).toContain('dostaje');
  });

  it('takes no key of an input method choosing its candidate, and leaves Home and End to the search field', async () => {
    const { model } = await openRulesStage();
    click(ruleRow(4));
    click(addButton('actions'));
    findIn('setStance');
    key(field(), { key: 'Enter', isComposing: true });
    expect(picker()).not.toBeNull();
    const first = chosen();
    key(field(), { key: 'ArrowDown', isComposing: true });
    expect(chosen()).toBe(first);
    findIn('wyślij');
    const before = chosen();
    key(field(), { key: 'End' });
    expect(chosen()).toBe(before);
    expect(rulesOf(model)[3]?.actions).toHaveLength(1);
  });
});
