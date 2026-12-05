// @vitest-environment jsdom

import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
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

describe('the picker', () => {
  it('opens on the most used entries, each its sentence alone, the chosen one filled in beside', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('actions'));
    expect(entries()[0]).toBe('włącz regułę …');
    expect(document.querySelector('.editor-picker__about .editor-picker__example')?.textContent).toBe(
      'np. włącz regułę #1 „Fala 1”',
    );
    // The name in the map file, then the name in the original game's scripts, each in its own row.
    const names = [...document.querySelectorAll('.editor-picker__about dl > *')].map(
      (part) => part.textContent,
    );
    expect(names.slice(-4)).toEqual([
      'Nazwa w pliku mapy',
      'switchOnRule',
      'Nazwa w skryptach oryginalnej gry',
      'result ActivateMission',
    ]);
  });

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

  it('moves the choice with the arrows and types from the entries into the search', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    const first = chosen();
    const row = document.querySelector<HTMLElement>('.editor-picker__entry[aria-pressed="true"]');
    row?.focus();
    key(row as Element, { key: 'ArrowDown' });
    expect(chosen()).not.toBe(first);
    key(document.activeElement as Element, { key: 'z' });
    expect(document.activeElement).toBe(field());
  });

  it('chooses a clicked entry where it stands, the keyboard staying on it', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    const [, second] = document.querySelectorAll<HTMLElement>('.editor-picker__entry');
    const item = second?.parentElement;
    second?.focus();
    click(second as Element);
    expect(second?.getAttribute('aria-pressed')).toBe('true');
    expect(second?.parentElement).toBe(item);
    expect(document.activeElement).toBe(second);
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

  it('narrows what is typed to a shelf picked afterwards, each shelf counting its finds', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('actions'));
    findIn('daj');
    const shelf = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('.editor-picker__shelf')].find((node) =>
        node.textContent?.startsWith(name),
      );
    const people = shelf('Ludzie i zwierzęta');
    expect(people?.querySelector('small')?.textContent).toBe('0');
    click(shelf('Towary, trybuty i odkrycia') as Element);
    expect(field().value).toBe('daj');
    expect(entries().length).toBe(
      Number(shelf('Towary, trybuty i odkrycia')?.querySelector('small')?.textContent),
    );
  });

  it('lists a family once on a shelf, finds each of its kinds by name and names them beside', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    const shelf = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('.editor-picker__shelf')].find((node) =>
        node.textContent?.startsWith(name),
      ) as Element;
    click(shelf('Wszystkie'));
    const listed = entries().length;
    findIn('soldierCountInArea');
    expect(entries()).toHaveLength(1);
    const about = document.querySelector('.editor-picker__about')?.textContent ?? '';
    expect(about).toContain('Linię zamienisz na pokrewny rodzaj w jej opcjach zdania (co liczyć)');
    const related = document.querySelector('.editor-picker__family');
    expect(related?.getAttribute('aria-label')).toBe('Pokrewne rodzaje');
    expect(related?.children).toHaveLength(4);
    findIn('');
    expect(entries()).toHaveLength(listed);
  });

  it('gives the entries the room of a description that has nothing to describe', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    expect(document.querySelector<HTMLElement>('.editor-picker__columns')?.dataset.about).toBe('true');
    findIn('zzzz');
    expect(document.querySelector<HTMLElement>('.editor-picker__columns')?.dataset.about).toBe('false');
  });

  it('keeps Tab going round its controls', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    const stops = [...(picker()?.querySelectorAll<HTMLElement>('button, input') ?? [])].filter(
      (node) => node.tabIndex >= 0,
    );
    stops.at(-1)?.focus();
    key(document.activeElement as Element, { key: 'Tab' });
    expect(document.activeElement).toBe(stops[0]);
    key(document.activeElement as Element, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(stops.at(-1));
  });

  it('empties the typed search with the first Esc and closes with the next', async () => {
    await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    findIn('zzzz');
    key(field(), { key: 'Escape' });
    expect([field().value, entries().length > 0]).toEqual(['', true]);
    expect(document.querySelector('dialog.editor-dialog')).not.toBeNull();
    key(field(), { key: 'Escape' });
    expect(document.querySelector('dialog.editor-dialog')).toBeNull();
  });

  it('closes with the stage', async () => {
    const { stage } = await openRulesStage();
    click(ruleRow(4));
    click(addButton('conditions'));
    stage.dispose();
    expect(document.querySelector('dialog.editor-dialog')).toBeNull();
  });
});
