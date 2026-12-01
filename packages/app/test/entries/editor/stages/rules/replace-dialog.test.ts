// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buttonNamed,
  click,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../../support/rules-stage.js';

/** The options of the dialog's dropdown at `at`, by their words, and a pick among them. */
const options = (at: number) => [
  ...(document
    .querySelectorAll('dialog [role="listbox"]')
    [at]?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []),
];
const labels = (at: number) => options(at).map((option) => option.textContent);
const pick = (at: number, label: string) => {
  const found = options(at).find((option) => option.textContent === label);
  if (found === undefined) throw new Error(`no option ${label}`);
  click(found);
};
const primary = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a bulk replacement', () => {
  it('offers what the selection names and swaps it in the selected rules alone, for one of its kind', async () => {
    const { model, history, words, toasts } = await openRulesStage();
    click(ruleRow(2), { ctrlKey: true });
    click(ruleRow(3), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.more));
    click(buttonNamed(words.rules.list.bulk.replacePlace));
    expect(labels(0)).toEqual(['punkt „Plaża”', 'obszar „Wioska”', 'grupa „Bjarni”']);
    // The only point has nothing of its kind to take its place.
    expect(primary()?.disabled).toBe(true);
    pick(0, 'obszar „Wioska”');
    expect(labels(1)).toEqual(['obszar 30, 32 (zasięg 8 hexów)']);
    expect(document.querySelector('dialog [aria-live]')?.textContent).toBe(
      'Zmieni się 1 pole w zaznaczonych regułach.',
    );
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[1]?.conditions[0]).toMatchObject({ area: 'a2' });
    expect(toasts.at(-1)).toBe('Zamieniono 1 pole.');
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.replacePlace', params: { count: 2 } });
  });

  it('swaps a seat for another of the roster, and says when the selection names none', async () => {
    const { model, toasts, words } = await openRulesStage();
    click(ruleRow(3), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.more));
    click(buttonNamed(words.rules.list.bulk.changeSeat));
    expect(labels(0)).toEqual(['gracz 2 (żółty)']);
    pick(1, 'gracz 1 (czerwony)');
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[2]?.conditions[0]).toEqual({ kind: 'seatDefeated', seat: 1 });
    click(ruleRow(1));
    click(ruleRow(1), { ctrlKey: true });
    click(ruleRow(4), { ctrlKey: true });
    click(buttonNamed(words.rules.list.bulk.more));
    click(buttonNamed(words.rules.list.bulk.replacePlace));
    expect(toasts.at(-1)).toBe(words.rules.list.bulk.noPlaces);
  });
});
