// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  searchRules,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

const opened = () => document.querySelector<HTMLElement>('.editor-rule');
const name = () => document.querySelector<HTMLInputElement>('.editor-rule__name');
const lines = (list: 'conditions' | 'actions') =>
  [...document.querySelectorAll<HTMLElement>('.editor-rule__line')].filter((line) =>
    line.dataset.line?.startsWith(`${list}:`),
  );
const control = (key_: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-focus]')].find((node) => node.dataset.focus === key_);

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the opened rule', () => {
  it('opens the clicked rule with its sentence, its conditions and its actions, a shortcut pair as one', async () => {
    await openRulesStage();
    expect(opened()?.hidden).toBe(true);
    click(ruleRow(3));
    expect(opened()?.hidden).toBe(false);
    expect(document.querySelector('.editor-rule__sentence')?.textContent).toBe(
      ruleRow(3).getAttribute('aria-description'),
    );
    expect(lines('conditions')).toHaveLength(2);
    expect(lines('conditions')[1]?.hasAttribute('data-pause')).toBe(true);
    expect(lines('actions')).toHaveLength(2);
  });

  it('renames the rule as one undo step, and leaves the field with Esc unchanged', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(2));
    const field = name();
    if (field === null) throw new Error('no name field');
    field.value = 'Fala';
    field.dispatchEvent(new Event('change'));
    expect(rulesOf(model)[1]?.label).toBe('Fala');
    expect(history.nextUndo?.name.key).toBe('rules.steps.label');
    name()?.focus();
    const again = name();
    if (again === null) throw new Error('no name field');
    again.value = 'Inna';
    key(again, { key: 'Escape' });
    expect(again.value).toBe('Fala');
    expect(document.activeElement).not.toBe(again);
  });

  it('switching to „Powtarzaj” writes the pause last and says so; „Raz” takes it out again', async () => {
    const { model, toasts, words } = await openRulesStage();
    click(ruleRow(1));
    click(buttonNamed(words.rules.opened.repeat));
    expect(rulesOf(model)[0]?.conditions).toEqual([{ op: 'True' }, { op: 'TimeGone', seconds: 60 }]);
    expect(lines('conditions').at(-1)?.hasAttribute('data-pause')).toBe(true);
    expect(toasts.at(-1)).toBe(
      'Reguła się powtarza, więc edytor dopisał ostatni warunek: „nie częściej niż co 1 min”.',
    );
    click(buttonNamed(words.rules.opened.once));
    expect(rulesOf(model)[0]?.conditions).toEqual([{ op: 'True' }]);
    expect(toasts.at(-1)).toBe('Edytor usunął linię „nie częściej niż co 1 min”, którą sam dopisał.');
  });

  it('removes the pause on request, warns of the unpaced repeats and gives the pause back from the warning', async () => {
    const { model, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('conditions:1:remove') as Element);
    expect(rulesOf(model)[2]?.conditions).toEqual([{ op: 'PlayerDied', player: 2 }]);
    expect(toasts.at(-1)).toContain('Bez odstępu reguła zadziała przy każdym sprawdzeniu, co 3 s');
    const warning = buttonNamed('Powtarza się co 3 s, dopóki warunki są spełnione.');
    click(warning);
    expect(document.activeElement).toBe(control('pause'));
    click(control('pause') as Element);
    expect(rulesOf(model)[2]?.conditions.at(-1)).toEqual({ op: 'TimeGone', seconds: 60 });
  });

  it('moves an action as one step, the keyboard staying on it', async () => {
    const { model, history } = await openRulesStage();
    click(ruleRow(1));
    click(control('actions:2:up') as Element);
    expect(rulesOf(model)[0]?.actions.map((line) => line.op)).toEqual([
      'PlayCutscene',
      'ActivateMission',
      'ExploreArea',
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveAction');
    expect(document.activeElement).toBe(control('actions:1:up'));
  });

  it('is one tab stop per list, walked with the arrows once the keyboard put the focus there', async () => {
    await openRulesStage();
    click(ruleRow(1));
    const tabStops = [...document.querySelectorAll('.editor-rule__lines')].map(
      (list) => list.querySelectorAll('[tabindex="0"]').length,
    );
    expect(tabStops).toEqual([1, 1]);
    focusArrivesBy('keyboard');
    control('actions:0:remove')?.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(control('actions:1:remove'));
    expect(pressOnFocus('ArrowUp')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(document.activeElement).toBe(control('actions:0:down'));
  });

  it('names the empty slots it needs filled, each a link to its slot', async () => {
    const { words } = await openRulesStage();
    click(ruleRow(5));
    // r5's last action sends everyone in no group to a point it lacks.
    const warnings = document.querySelector('.editor-rule__warnings')?.textContent;
    expect(warnings).toContain(`${words.rules.opened.fill}punkt.`);
    click(buttonNamed('punkt'));
    expect(document.activeElement).toBe(control('actions:2:slot:point'));
  });

  it('links the rules that switch it on or off, and opens one', async () => {
    await openRulesStage();
    click(ruleRow(2));
    const links = [...document.querySelectorAll('.editor-rule__links')].map((node) => node.textContent);
    expect(links).toEqual([
      'Włączają ją: #1 „Odprawa”.',
      'Wyłączają ją: #3.',
      'Używa: grupa „Bjarni”, obszar „Wioska”.',
    ]);
    click(buttonNamed('#1 „Odprawa”'));
    expect(ruleRow(1).getAttribute('aria-current')).toBe('true');
    expect(name()?.value).toBe('Odprawa');
  });

  it('duplicates the rule after it and opens the copy', async () => {
    const { model, words } = await openRulesStage();
    click(ruleRow(1));
    click(buttonNamed(words.rules.opened.duplicate));
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r6', 'r2', 'r3', 'r4', 'r5']);
    expect(ruleRow(2).getAttribute('aria-current')).toBe('true');
  });

  it('shows the script names under the lines while „Oryginalne nazwy” is on', async () => {
    const { stage } = await openRulesStage();
    click(ruleRow(1));
    expect(opened()?.dataset.originals).toBe('false');
    click(stage.head?.querySelector('[role="switch"]') as Element);
    expect(opened()?.dataset.originals).toBe('true');
  });

  it('puts the keyboard in the name of a rule „Dodaj regułę” adds', async () => {
    await openRulesStage();
    click(buttonNamed('Dodaj regułę'));
    expect(document.activeElement).toBe(name());
  });

  it('opens a rule asked for by id, letting go of a search that hides it', async () => {
    const { stage } = await openRulesStage();
    searchRules('bjarni');
    stage.select('r4');
    expect(ruleRow(4).getAttribute('aria-current')).toBe('true');
    expect(opened()?.hidden).toBe(false);
    stage.select('a1');
    expect(ruleRow(4).getAttribute('aria-current')).toBe('true');
  });
});
