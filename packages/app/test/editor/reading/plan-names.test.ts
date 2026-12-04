import type { ComputerSeat, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { testContext } from '../../../../editor/test/support/rule-vocabulary.js';
import { conditionReading, taskReading } from '../../../src/editor/reading/plan-names.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const SIGNAL = 'sg3';
const TIMER = 'c2';
const COMBINED = 'c5';
const UNHELD = 'c9';

/** Seat 1's plan: a signal condition, a timer, and a combination of both. */
const plan: ComputerSeat = {
  seat: 1,
  conditions: [
    { kind: 'signalRaised', signal: SIGNAL },
    { id: TIMER, kind: 'timeSinceStart', seconds: 60 },
    { id: COMBINED, kind: 'combined', require: 'all', conditions: [SIGNAL, TIMER] },
  ],
  tasks: [],
};
const script: Pick<ScriptDocument, 'signals'> = { signals: [{ id: SIGNAL, label: 'Atak' }] };

describe('conditionReading', () => {
  it('reads what a condition tests, a combination by what it joins in place of condition numbers', async () => {
    const words = await loadEditorMessages('pol');
    const context = testContext(words.rules.vocabulary);
    const timer = conditionReading(script, plan, TIMER, context);
    expect(timer).toContain('od startu mapy minęło');
    const combined = conditionReading(script, plan, COMBINED, context);
    expect(combined).toContain('„Atak”');
    expect(combined).toContain(String(timer));
    expect(combined).not.toMatch(/warunek \d/);
    expect(conditionReading(script, plan, UNHELD, context)).toBeUndefined();
  });
});

describe('taskReading', () => {
  it('reads a task on its line without when it runs, led by its name, and whole in its sentence', async () => {
    const words = await loadEditorMessages('pol');
    const context = testContext(words.rules.vocabulary);
    const named: ComputerSeat = {
      ...plan,
      tasks: [
        { kind: 'disband', condition: TIMER },
        { kind: 'disband', label: 'Koniec', condition: TIMER },
      ],
    };
    const unnamed = taskReading(script, named, 0, context);
    const deed = 'ten gracz puszcza wolno wszystkich swoich ludzi, raz';
    expect(unnamed?.line).toBe(deed);
    expect(unnamed?.sentence).toBe(`gdy warunek 3: ${deed}`);
    expect(taskReading(script, named, 1, context)?.line).toBe(`Koniec: ${deed}`);
    expect(taskReading(script, named, 2, context)).toBeUndefined();
  });
});
