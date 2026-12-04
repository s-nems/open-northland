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

/** The plural form `form` of a counted text, with its count. */
const counted = (form: string, count: number): string => form.replace('{count}', String(count));

/** A write of `tool` ending as `outcome`, with its note. */
const write = (tool: string, note: string, outcome: AgentCallOutcome): AgentCallRow => ({
  at: AT,
  tool,
  outcome,
  note,
});
/** A read of `tool`, answered unless said. */
const read = (tool: string, outcome: AgentCallOutcome = 'read'): AgentCallRow => ({
  at: AT,
  tool,
  outcome,
  note: '',
});

describe('agentActivityView', () => {
  it('says nothing and offers no rollback before the agent called', () => {
    expect(agentActivityView({ working: false, steps: null }, words, TAG)).toEqual({
      working: null,
      changed: null,
    });
    expect(agentLogEntries([], words, callTime(TAG), TAG)).toEqual([]);
  });

  it("counts the agent's steps since the anchor in the language's plural forms", () => {
    expect(agentActivityView({ working: true, steps: null }, words, TAG).working).toBe(words.working);
    const changed = (agent: number): string | null =>
      agentActivityView({ working: false, steps: { agent, player: 3 } }, words, TAG).changed;
    expect([changed(1), changed(2), changed(5)]).toEqual([
      counted(words.changed.one, 1),
      counted(words.changed.few, 2),
      counted(words.changed.many, 5),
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
    const { kinds } = words;
    expect(entries.map(({ kind, tag, tool, note }) => [kind, tag, tool, note])).toEqual([
      ['check', kinds.check, 'apply_edits', 'Gather wood'],
      ['unchanged', kinds.unchanged, 'apply_edits', 'Rename'],
      ['failed', kinds.failed, 'apply_edits', ''],
      ['refused', kinds.refused, 'apply_edits', 'Move the hall'],
      ['read', kinds.read, 'read_script', ''],
      ['change', kinds.change, 'apply_edits', 'Add the quest'],
      ['read', counted(words.reads.few, 3), 'get_map_overview, read_script', ''],
    ]);
    expect(entries[0]?.time).toBe('12:04:31');
  });

  it('shows a refused or failed read on its own, between the runs of reads answered', () => {
    const calls = [read('read_script'), read('find_spots', 'refused'), read('read_terrain', 'failed')];
    const entries = agentLogEntries(calls, words, callTime(TAG), TAG);
    expect(entries.map(({ kind, tag, tool }) => [kind, tag, tool])).toEqual([
      ['failed', words.kinds.failed, 'read_terrain'],
      ['refused', words.kinds.refused, 'find_spots'],
      ['read', words.kinds.read, 'read_script'],
    ]);
  });

  it('counts a long run of reads in the plural form its number takes', () => {
    const reads = Array.from({ length: 5 }, () => read('read_script'));
    expect(agentLogEntries(reads, words, callTime(TAG), TAG).map(({ tag }) => tag)).toEqual([
      counted(words.reads.many, 5),
    ]);
  });
});

describe('rollbackQuestion', () => {
  it('names every step it undoes, and the player’s own among them only when there are some', () => {
    const { rollback } = words;
    const alone = rollbackQuestion({ agent: 2, player: 0 }, rollback, TAG);
    expect(alone.title).toBe(rollback.title);
    expect(alone.counts).toEqual([counted(rollback.undoes.few, 2)]);
    const mixed = rollbackQuestion({ agent: 3, player: 2 }, rollback, TAG);
    expect(mixed.counts).toEqual([counted(rollback.undoes.many, 5), counted(rollback.yours.few, 2)]);
    expect(mixed.notes).toEqual([words.rollback.since, words.rollback.restoreHint]);
  });
});
