// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../../support/rules-stage.js';

const dialog = () => document.querySelector<HTMLDialogElement>('dialog');
const primary = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
const amount = () => document.querySelector<HTMLInputElement>('dialog .editor-shift__amount');
const refusal = () => document.querySelector<HTMLElement>('dialog .editor-addon__note');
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

describe('„Przesuń czasy” over a bulk selection', () => {
  it('shifts the times of the selected rules as one undo step, leaving the pause of a repeating rule', async () => {
    const { model, history, words, toasts } = await openRulesStage();
    const bulk = words.rules.list.bulk;
    // r3 repeats with its pause last; r5 waits for 10:00.
    click(ruleRow(3), { ctrlKey: true });
    click(ruleRow(5), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    expect(dialog()?.textContent).toContain('W zaznaczonych regułach jest 1 warunek czasu');
    expect([amount()?.value, document.activeElement]).toEqual(['1:00', amount()]);
    type('2:30');
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ op: 'TimeGone', seconds: 750 });
    expect(rulesOf(model)[2]?.conditions[1]).toEqual({ op: 'TimeGone', seconds: 60 });
    expect(toasts.at(-1)).toBe('Przesunięto 1 warunek czasu.');
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.shiftTimes', params: { count: 2 } });
    history.undo();
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ op: 'TimeGone', seconds: 600 });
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
      bulk.shiftOutOfRange,
      true,
    ]);
    type('pół godziny');
    expect(refusal()?.textContent).toBe(words.rules.slots.typed.notTime);
    type('999999999999');
    expect(refusal()?.textContent).toBe('Najwięcej 596523:14:07.');
    type('10:00');
    expect([refusal()?.hidden, primary()?.disabled]).toEqual([true, false]);
    click(primary() as HTMLButtonElement);
    expect(rulesOf(model)[4]?.conditions[0]).toEqual({ op: 'TimeGone', seconds: 0 });
  });

  it('names the repeating rules whose interval it moves, and says when the selection waits for no time', async () => {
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
                  { op: 'TimeGone', seconds: 600 },
                  { op: 'PlayerDied', player: 2 },
                ],
              }
            : rule,
        ),
      })),
    });
    const { words, toasts } = await openRulesStage(script);
    const bulk = words.rules.list.bulk;
    click(ruleRow(3), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    expect(dialog()?.querySelector('[aria-live]')?.textContent).toBe(
      'Te reguły powtarzają się co przesunięty czas, więc będą działać w innym tempie: #3.',
    );
    click(buttonNamed(bulk.shiftCancel));
    click(ruleRow(1));
    click(ruleRow(1), { ctrlKey: true });
    click(ruleRow(2), { ctrlKey: true });
    click(buttonNamed(bulk.more));
    click(buttonNamed(bulk.shiftTimes));
    expect([dialog(), toasts.at(-1)]).toEqual([null, bulk.noTimes]);
  });
});
