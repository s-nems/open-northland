// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const dialog = () => document.querySelector<HTMLDialogElement>('dialog');
const primary = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
const amount = () => document.querySelector<HTMLInputElement>('dialog .editor-shift__amount');
const refusal = () => document.querySelector<HTMLElement>('dialog .editor-fieldnote');
/** Type `text` into the amount. */
function type(text: string): void {
  const field = amount();
  if (field === null) throw new Error('no amount');
  field.value = text;
  field.dispatchEvent(new Event('input'));
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const listed = () =>
  [...(document.querySelectorAll<HTMLElement>('dialog .editor-dialog__list li') ?? [])].map(
    (item) => item.textContent,
  );
const picks = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-rules__row[data-picked]')].map(
    (row) => row.dataset.rule,
  );

describe('„Przesuń czasy” over a bulk selection', () => {
  it('lists what it moves, shifts it as one undo step, and an undo selects the rules again', async () => {
    const { model, history, stage, words, toasts } = await openRulesStage();
    const bulk = words.rules.list.bulk;
    // r3 repeats with its pause last; r5 waits for 10:00.
    click(ruleRow(3), { ctrlKey: true });
    click(ruleRow(5), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    expect(dialog()?.textContent).toContain('Przesunie się 1 warunek czasu:');
    expect(listed()).toEqual(['#5: 10:00 → 11:00']);
    expect(dialog()?.querySelector('[aria-live]')?.textContent).toBe(
      'Odstęp powtarzania reguły #3 zostaje, jaki był.',
    );
    expect([amount()?.value, document.activeElement]).toEqual(['1:00', amount()]);
    type('2:30');
    expect(listed()).toEqual(['#5: 10:00 → 12:30']);
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ kind: 'timePassed', seconds: 750 });
    expect(rulesOf(model)[2]?.conditions[1]).toEqual({ kind: 'timePassed', seconds: 60 });
    // Both the toast and the step count the conditions moved.
    expect(toasts.at(-1)).toBe('Przesunięto 1 warunek czasu o 2:30 później.');
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.shiftTimes', params: { count: 1 } });
    click(ruleRow(1));
    history.undo();
    stage.travelled();
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ kind: 'timePassed', seconds: 600 });
    expect(picks()).toEqual(['r3', 'r5']);
    expect(ruleRow(1).getAttribute('aria-current')).toBe('true');
  });

  it('refuses beside the amount what it cannot read or what takes a time out of bounds, then takes it back', async () => {
    const { model, words } = await openRulesStage();
    const bulk = words.rules.list.bulk;
    click(ruleRow(5), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    click(buttonNamed(bulk.shiftEarlier));
    type('10:01');
    expect([refusal()?.hidden, refusal()?.textContent, primary()?.disabled]).toEqual([
      false,
      '#5 czeka na 10:00: wcześniej da się przesunąć najwyżej o 10:00.',
      true,
    ]);
    expect(listed()).toEqual(['#5: 10:00']);
    type('pół godziny');
    expect(refusal()?.textContent).toBe(words.rules.slots.typed.notTime);
    type('999999999999');
    expect(refusal()?.textContent).toBe('Najwięcej 596523:14:07.');
    type('10:00');
    expect([refusal()?.hidden, primary()?.disabled]).toEqual([true, false]);
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ kind: 'timePassed', seconds: 0 });
  });

  it("names a random time's fewest seconds where they bound a shift earlier", async () => {
    const base = rulesScript();
    const script = ScriptDocument.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r5'
            ? { ...rule, conditions: [{ kind: 'randomTimePassed', seconds: 120, minSeconds: 60 }] }
            : rule,
        ),
      })),
    });
    const { words } = await openRulesStage(script);
    const bulk = words.rules.list.bulk;
    click(ruleRow(5), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    click(buttonNamed(bulk.shiftEarlier));
    expect(refusal()?.textContent).toBe(
      '#5 czeka co najmniej 1:00: wcześniej da się przesunąć najwyżej o 0:59.',
    );
  });

  it('names the repeating rules whose interval it moves, and is unavailable while no time is selected', async () => {
    const base = rulesScript();
    const script = ScriptDocument.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r3'
            ? {
                ...rule,
                conditions: [
                  { kind: 'timePassed', seconds: 600 },
                  { kind: 'seatDefeated', seat: 2 },
                ],
              }
            : rule,
        ),
      })),
    });
    const { words } = await openRulesStage(script);
    const bulk = words.rules.list.bulk;
    click(ruleRow(3), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    expect(dialog()?.querySelector('[aria-live]')?.textContent).toBe(
      'Reguła #3 powtarza się co ten czas, więc zmieni się, jak często działa.',
    );
    click(buttonNamed(bulk.shiftCancel));
    click(ruleRow(1));
    click(ruleRow(1), { ctrlKey: true });
    click(ruleRow(2), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    const entry = buttonNamed(bulk.shiftTimes);
    expect([entry.getAttribute('aria-disabled'), entry.dataset.tip]).toEqual(['true', bulk.noTimes]);
    click(entry);
    expect(dialog()).toBeNull();
  });
});
