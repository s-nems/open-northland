import { beforeAll, describe, expect, it } from 'vitest';
import type { AgentCallOutcome, AgentCallRow } from '../../../src/editor/agent/activity.js';
import {
  agentActivityView,
  agentLogEntries,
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

/** A write of `tool` ending as `outcome`, with its note. */
const write = (tool: string, note: string, outcome: AgentCallOutcome): AgentCallRow => ({
  at: AT,
  tool,
  write: { note, outcome },
});
const read = (tool: string): AgentCallRow => ({ at: AT, tool, write: null });

describe('agentActivityView', () => {
  it('says nothing and offers no rollback before the agent called', () => {
    expect(agentActivityView({ working: false, steps: null }, words, TAG)).toEqual({
      working: null,
      changed: null,
    });
    expect(agentLogEntries([], words, callTime(TAG), TAG)).toEqual([]);
  });

  it("counts the agent's steps since the anchor in the language's plural forms", () => {
    expect(agentActivityView({ working: true, steps: null }, words, TAG).working).toBe('Agent pracuje…');
    const changed = (agent: number): string | null =>
      agentActivityView({ working: false, steps: { agent, player: 3 } }, words, TAG).changed;
    expect([changed(1), changed(2), changed(5)]).toEqual([
      'Agent zmienił mapę w 1 kroku.',
      'Agent zmienił mapę w 2 krokach.',
      'Agent zmienił mapę w 5 krokach.',
    ]);
  });
});

describe('agentLogEntries', () => {
  it('shows the newest first, folds reads in a row into one entry and tags each write by its end', () => {
    const calls = [
      read('get_map_overview'),
      read('read_script'),
      read('get_map_overview'),
      write('apply_edits', 'Add the quest', 'applied'),
      read('read_script'),
      write('apply_edits', 'Move the hall', 'refused'),
      write('apply_edits', '', 'failed'),
      write('apply_edits', 'Rename', 'unchanged'),
      write('apply_edits', 'Gather wood', 'checked'),
    ];
    const entries = agentLogEntries(calls, words, callTime(TAG), TAG);
    expect(entries.map(({ kind, tag, tool, note }) => [kind, tag, tool, note])).toEqual([
      ['check', 'sprawdzenie', 'apply_edits', 'Gather wood'],
      ['unchanged', 'bez zmian', 'apply_edits', 'Rename'],
      ['failed', 'błąd', 'apply_edits', ''],
      ['refused', 'odrzucone', 'apply_edits', 'Move the hall'],
      ['read', 'odczyt', 'read_script', ''],
      ['change', 'zmiana', 'apply_edits', 'Add the quest'],
      ['read', '3 odczyty', 'get_map_overview, read_script', ''],
    ]);
    expect(entries[0]?.time).toBe('12:04:31');
  });

  it('counts a long run of reads in the plural form its number takes', () => {
    const reads = Array.from({ length: 5 }, () => read('read_script'));
    expect(agentLogEntries(reads, words, callTime(TAG), TAG).map(({ tag }) => tag)).toEqual(['5 odczytów']);
  });
});

describe('rollbackQuestion', () => {
  it('names every step it undoes, and the player’s own among them only when there are some', () => {
    const alone = rollbackQuestion({ agent: 2, player: 0 }, words.rollback, TAG);
    expect(alone.title).toBe('Cofnąć zmiany agenta?');
    expect(alone.counts).toEqual(['Zostaną cofnięte 2 kroki zrobione od pierwszej zmiany agenta.']);
    const mixed = rollbackQuestion({ agent: 3, player: 2 }, words.rollback, TAG);
    expect(mixed.counts).toEqual([
      'Zostanie cofniętych 5 kroków zrobionych od pierwszej zmiany agenta.',
      'W tym 2 Twoje: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
    ]);
    expect(mixed.notes).toEqual([words.rollback.since, words.rollback.restoreHint]);
  });
});
