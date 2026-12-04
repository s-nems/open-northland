import type { ComputerSeat, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { testContext } from '../../../../editor/test/support/rule-vocabulary.js';
import { keptPlanReaders, planReader } from '../../../src/editor/reading/plan-names.js';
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

describe('a plan reader', () => {
  it('reads what a condition tests, a combination by what it joins in place of condition numbers', async () => {
    const words = await loadEditorMessages('pol');
    const read = planReader(script, plan, testContext(words.rules.vocabulary));
    const timer = read.condition(TIMER);
    expect(timer).toContain('od startu mapy minęło');
    const combined = read.condition(COMBINED);
    expect(combined).toContain('„Atak”');
    expect(combined).toContain(String(timer));
    expect(combined).not.toMatch(/warunek \d/);
    expect(read.condition(UNHELD)).toBeUndefined();
  });

  it('reads a task on its line without when it runs, led by its name, and whole in its sentence', async () => {
    const words = await loadEditorMessages('pol');
    const named: ComputerSeat = {
      ...plan,
      tasks: [
        { kind: 'disband', condition: TIMER },
        { kind: 'disband', label: 'Koniec', condition: TIMER },
      ],
    };
    const read = planReader(script, named, testContext(words.rules.vocabulary));
    const unnamed = read.task(0);
    const deed = 'ten gracz puszcza wolno wszystkich swoich ludzi, raz';
    expect(unnamed?.line).toBe(deed);
    expect(unnamed?.sentence).toBe(`gdy warunek 3: ${deed}`);
    expect(read.task(1)?.line).toBe(`Koniec: ${deed}`);
    expect(read.task(2)).toBeUndefined();
  });

  it('is kept for a plan while its script names the same signals', async () => {
    const words = await loadEditorMessages('pol');
    const readers = keptPlanReaders(testContext(words.rules.vocabulary));
    const first = readers(script, plan);
    expect(readers({ ...script }, plan)).toBe(first);
    const renamed: Pick<ScriptDocument, 'signals'> = { signals: [{ id: SIGNAL, label: 'Obrona' }] };
    expect(readers(renamed, plan).condition(COMBINED)).toContain('„Obrona”');
  });
});
