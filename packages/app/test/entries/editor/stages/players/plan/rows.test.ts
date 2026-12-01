import type { ComputerSeat } from '@open-northland/data/map-format';
import { conditionNames, sentenceText } from '@open-northland/editor/rules';
import { describe, expect, it, vi } from 'vitest';
import { testContext } from '../../../../../../../editor/test/support/rule-vocabulary.js';
import {
  conditionViews,
  type PlanReading,
  taskViews,
} from '../../../../../../src/entries/editor/stages/players/plan/rows.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

/** Seat 2's plan: a sticky range condition at slot 3, a condition waiting for a signal the map lacks,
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
    { kind: 'onExternal', signal: 'sg6', raised: false },
    { slot: 7, kind: 'onConditions', sticky: false, mode: 'all', slots: [3] },
  ],
  tasks: [
    { kind: 'defend', weight: 10, condition: 3, area: 'a1', min: 1, max: 3 },
    { kind: 'attack', weight: 30, condition: 3, area: 'a1', min: 1, max: 3, rally: 'p1', stance: 'attack' },
  ],
  unparsed: [],
};

/** The button a mark is followed from; the line's own in the editor. */
const FROM = {} as HTMLButtonElement;
const links = () => ({ condition: vi.fn(), user: vi.fn(), users: vi.fn() });

async function reading(): Promise<PlanReading> {
  const words = await loadEditorMessages('pol');
  const context = testContext(words.rules.vocabulary);
  return {
    context,
    names: {
      condition: conditionNames(plan, context, new Map()),
      signal: () => undefined,
      stance: (s) => s,
    },
    signals: new Map(),
    words: words.players.plan,
    seldomSeconds: 50,
    tag: 'pl',
  };
}

describe("the plan's lines", () => {
  it('mark a condition several rows use with their count and a list, and one a single row uses with the way straight to it', async () => {
    const several = links();
    const [range] = conditionViews(plan, await reading(), several);
    const uses = range?.marks.find((mark) => mark.key === 'uses');
    expect(uses).toMatchObject({ text: '3 użycia', tone: 'plain' });
    uses?.go?.(FROM);
    expect(several.users).toHaveBeenCalledWith(0);
    expect(several.user).not.toHaveBeenCalled();

    const one = links();
    const alone = { ...plan, conditions: plan.conditions.slice(0, 1), tasks: plan.tasks.slice(1) };
    const mark = conditionViews(alone, await reading(), one)[0]?.marks.find((each) => each.key === 'uses');
    expect(mark).toMatchObject({ text: '1 użycie', tip: 'Używa go zadanie 1. Przejdź tam.' });
    mark?.go?.(FROM);
    expect(one.user).toHaveBeenCalledWith(0, { list: 'actions', index: 0 });
    expect(one.users).not.toHaveBeenCalled();
  });

  it('say quietly that nothing uses a condition, how seldom a range is checked and that no rule sends a signal', async () => {
    const [range, signal, combined] = conditionViews(plan, await reading(), links());
    expect(range?.marks.map(({ key, tone, tip }) => [key, tone, tip])).toEqual([
      ['seldom', 'quiet', 'Gra sprawdza ten warunek co 50 s. Zasięg nie obejmuje swojego brzegu.'],
      ['uses', 'plain', expect.any(String)],
    ]);
    expect(signal?.marks.map(({ key, tone, text, go }) => [key, tone, text, go])).toEqual([
      ['noSignal', 'warning', '', undefined],
      ['uses', 'quiet', 'nieużywany', undefined],
    ]);
    // A combination leads to each condition it joins and offers one more.
    expect([combined?.leads, combined?.unshown]).toEqual([['slots.0'], ['slots.1']]);
  });

  it('show each option as an icon, lit while it is on, and leave the options out of the sentence', async () => {
    const [range, signal] = conditionViews(plan, await reading(), links());
    expect(range?.toggles.map(({ field, on, label }) => [field, on, label])).toEqual([
      ['enemiesOnly', false, 'wrogowie'],
      ['soldiersOnly', false, 'żołnierze'],
      ['sticky', true, 'na stałe'],
    ]);
    expect(sentenceText(range?.sentence ?? [], '?')).toBe(
      'warunek 4: inny gracz ma kogoś w obszarze 120, 88 (zasięg 3 hexy)',
    );
    expect(signal?.toggles.map(({ field, on }) => [field, on])).toEqual([['raised', false]]);
    // A new person comes once unless the row repeats: the option is the flag turned round.
    const created = {
      kind: 'createCreatures',
      weight: 100,
      condition: 3,
      tribe: 'viking',
      job: 'soldier',
      point: 'p1',
      count: 2,
    } as const;
    const tasks = [
      { ...created, once: true },
      { ...created, once: false },
    ];
    const [once, repeated] = taskViews({ ...plan, tasks }, await reading());
    expect(
      [once?.toggles, repeated?.toggles].map((toggles) => toggles?.map(({ field, on }) => [field, on])),
    ).toEqual([
      [
        ['once', false],
        ['inactive', false],
      ],
      [
        ['once', true],
        ['inactive', false],
      ],
    ]);
    expect(sentenceText(once?.sentence ?? [], '?')).toBe(sentenceText(repeated?.sentence ?? [], '?'));
  });

  it('mark an inactive task with its option lit, and give it no share of the soldiers', async () => {
    const [defend, attack] = plan.tasks;
    if (defend === undefined || attack === undefined) throw new Error('the plan has two tasks');
    const tasks = [{ ...defend, inactive: true as const }, attack];
    const [off, on] = taskViews({ ...plan, tasks }, await reading());
    expect(off?.toggles.map(({ field, on: lit }) => [field, lit])).toEqual([['inactive', true]]);
    expect(off?.marks).toEqual([]);
    expect(on?.marks[0]).toMatchObject({ text: '100% żołnierzy' });
  });

  it("lead from a task to the condition it waits for, and mark a soldiers' task with its share", async () => {
    const [defend, attack] = taskViews(plan, await reading());
    expect([defend?.leads, attack?.leads]).toEqual([['condition'], ['condition']]);
    expect(defend?.marks).toEqual([
      {
        key: 'share',
        text: '25% żołnierzy',
        tip: 'Udział w wolnych żołnierzach, gdy wszystkie zadania obrony i ataku są czynne.',
        tone: 'quiet',
      },
    ]);
  });
});
