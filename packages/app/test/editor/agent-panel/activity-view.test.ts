import { beforeAll, describe, expect, it } from 'vitest';
import type { AgentCallRow } from '../../../src/editor/agent/activity.js';
import {
  agentActivityView,
  agentLogLines,
  callTime,
  rollbackQuestion,
} from '../../../src/editor/agent-panel/activity-view.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { bcp47Tag } from '../../../src/i18n/index.js';

const TAG = bcp47Tag('pol');
/** 12:04:31 on a day, in the runner's time zone, as the page's clock gives it. */
const AT = new Date(2026, 0, 2, 12, 4, 31).getTime();
let words: EditorMessages['agent']['activity'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent.activity;
});

const CALLS: readonly AgentCallRow[] = [
  { at: AT, tool: 'read_script', write: null },
  { at: AT, tool: 'apply_edits', write: { note: 'Add the quest', outcome: 'applied' } },
  { at: AT, tool: 'apply_edits', write: { note: '', outcome: 'refused' } },
];

describe('agentActivityView', () => {
  it('says nothing and offers no rollback before the agent called', () => {
    expect(agentActivityView({ working: false, steps: null }, words, TAG)).toEqual({
      working: null,
      changed: null,
    });
    expect(agentLogLines([], words, callTime(TAG))).toEqual([]);
  });

  it('shows the newest call first, a write with its note and outcome, a read by name alone', () => {
    expect(agentActivityView({ working: true, steps: null }, words, TAG).working).toBe('Agent pracuje…');
    expect(agentLogLines(CALLS, words, callTime(TAG))).toEqual([
      {
        time: '12:04:31',
        tool: 'apply_edits',
        write: { note: '', outcome: 'refused', said: 'odrzucono' },
      },
      {
        time: '12:04:31',
        tool: 'apply_edits',
        write: { note: 'Add the quest', outcome: 'applied', said: 'wprowadzono' },
      },
      { time: '12:04:31', tool: 'read_script', write: null },
    ]);
  });

  it("counts the agent's steps since the anchor in the language's plural forms", () => {
    const changed = (agent: number): string | null =>
      agentActivityView({ working: false, steps: { agent, player: 3 } }, words, TAG).changed;
    expect([changed(1), changed(2), changed(5)]).toEqual([
      'Agent zmienił mapę w 1 kroku.',
      'Agent zmienił mapę w 2 krokach.',
      'Agent zmienił mapę w 5 krokach.',
    ]);
  });
});

describe('rollbackQuestion', () => {
  it('names every step it undoes, and the player’s own among them only when there are some', () => {
    const alone = rollbackQuestion({ agent: 2, player: 0 }, words.rollback, TAG);
    expect(alone.title).toBe('Wrócić do stanu sprzed czata?');
    expect(alone.counts).toEqual(['Zostaną cofnięte 2 kroki zrobione od chwili, gdy agent zaczął pracę.']);
    const mixed = rollbackQuestion({ agent: 3, player: 2 }, words.rollback, TAG);
    expect(mixed.counts).toEqual([
      'Zostanie cofniętych 5 kroków zrobionych od chwili, gdy agent zaczął pracę.',
      'W tym 2 Twoje: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
    ]);
    expect(mixed.notes).toEqual([words.rollback.chat, words.rollback.restoreHint]);
  });
});
