import type { ComputerSeat } from '@open-northland/data/map-format';
import { conditionNames } from '@open-northland/editor/rules';
import { describe, expect, it, vi } from 'vitest';
import { testContext } from '../../../../../../../editor/test/support/rule-vocabulary.js';
import {
  conditionViews,
  type PlanReading,
  taskViews,
} from '../../../../../../src/entries/editor/stages/players/plan/rows.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

/** Seat 2's plan: a sticky range condition at slot 3, a signal's condition no signal takes at slot 6,
 *  a combination of slot 3, and two tasks waiting for slot 3. */
const plan: ComputerSeat = {
  seat: 2,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: [],
  conditions: [
    {
      slot: 3,
      kind: 'onCreatureInRange',
      sticky: true,
      area: 'a1',
      player: 'any',
      enemiesOnly: false,
      soldiersOnly: false,
    },
    { slot: 6, kind: 'onExternal', raised: false },
    { slot: 7, kind: 'onConditions', sticky: false, mode: 'all', slots: [3] },
  ],
  tasks: [
    { kind: 'defend', priority: 10, condition: 3, area: 'a1', min: 1, max: 3 },
    { kind: 'attack', priority: 30, condition: 3, area: 'a1', min: 1, max: 3, rally: 'p1', stance: 'attack' },
  ],
  unparsed: [],
};

/** The link a remark is followed from; the line's own button in the editor. */
const LINK = {} as HTMLButtonElement;

async function reading(): Promise<PlanReading> {
  const words = await loadEditorMessages('pol');
  const context = testContext(words.rules.vocabulary);
  return {
    context,
    names: {
      condition: conditionNames(plan, context),
      signal: () => undefined,
      stance: (s) => s,
      ticksPerSecond: 12,
    },
    words: words.players.plan,
    seldomSeconds: 50,
    tag: 'pl',
  };
}

describe("the plan's lines", () => {
  it('say who uses a condition, how seldom a range is checked and a signal no rule sends, with links', async () => {
    const links = { condition: vi.fn(), users: vi.fn() };
    const [range, signal, combined] = conditionViews(plan, await reading(), links);
    expect(range?.remarks.map((remark) => remark.text)).toEqual([
      'Używają go 3 wiersze planu.',
      'Gra sprawdza ten warunek co 50 s; zasięg bez brzegu.',
    ]);
    range?.remarks[0]?.go?.(LINK);
    expect(links.users).toHaveBeenCalledWith(0, expect.anything());
    expect(signal?.remarks.map((remark) => remark.go)).toEqual([undefined, undefined]);
    expect(signal?.remarks[1]?.text).toContain('Wybierz sygnał');
    // A flag's chip names the flag's own words; a combination offers one more condition.
    expect(range?.flips.find((flip) => flip.field === 'sticky')).toMatchObject({
      from: 'i zostaje spełniony, gdy raz był',
      to: '',
    });
    expect(combined?.unshown).toEqual(['slots.1']);
  });

  it('read under a task the condition it waits for, a link to it, and its share of the soldiers', async () => {
    const links = { condition: vi.fn(), users: vi.fn() };
    const [defend, attack] = taskViews(plan, await reading(), links);
    expect(defend?.remarks.map((remark) => remark.text)).toEqual([
      expect.stringMatching(/^warunek 4: /),
      'Udział: 25% wolnych żołnierzy, gdy wszystkie zadania obrony i ataku są czynne.',
    ]);
    attack?.remarks[0]?.go?.(LINK);
    expect(links.condition).toHaveBeenCalledWith(3, 1);
  });
});
