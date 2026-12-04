import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { groundTable } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, openedFixture } from '../../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import { BUSY_WAIT_MS, type BusySource, createEditorAgentHosts } from '../../../src/editor/agent/host.js';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { answerEditorAgent, attachEditorAgentHost } from '../../../src/view/platform/editor-agent.js';
import { FIXTURE_EDITOR_CHECKS, fixtureProblems } from '../support/map-check.js';

const opened: { problems: MapProblems; detach(): void }[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const { problems, detach } of opened.splice(0)) {
    detach();
    problems.dispose();
  }
});

/** The editor's rules fixture without its sub-map, served to the page as an open map would be. */
function attachedMap(busy: BusySource = () => null) {
  const { map } = openedFixture();
  const model = openMapModel({
    ...map,
    meta: { ...map.meta, subMaps: [] },
    main: { ...map.main, script: rulesScript() },
    subMaps: new Map(),
  });
  const history = createHistory();
  const problems = fixtureProblems(model, history);
  const host = createEditorAgentHosts().open({
    model,
    history,
    problems,
    busy: [busy],
    load: async () => ({
      english: editorMessages,
      content: {
        names: CONTENT_NAMES,
        checks: FIXTURE_EDITOR_CHECKS,
        ground: groundTable(GROUND_VIEW),
        trade: { holds: () => true, takesBody: () => true },
      },
    }),
  });
  const release = attachEditorAgentHost(host);
  opened.push({
    problems,
    detach: () => {
      release();
      host.close();
    },
  });
  return { model, history };
}

const PROBE_RULE = {
  note: 'Add a probe rule',
  ops: [
    {
      op: 'create',
      type: 'rule',
      value: { label: 'Probe', conditions: [{ kind: 'always' }], actions: [{ kind: 'winMatch', seat: 0 }] },
    },
  ],
};

const ruleCount = (model: ReturnType<typeof attachedMap>['model']): number =>
  model.main.script.folders.reduce((sum, folder) => sum + folder.rules.length, 0);

describe('the editor agent host of the page', () => {
  it('answers that no map is open while none is attached', async () => {
    expect(await answerEditorAgent('get_map_overview', {})).toEqual({
      text: 'noMap  No map is open in the editor. Ask the player to open a map in the map editor, then call again.',
      isError: true,
    });
    attachedMap();
    expect((await answerEditorAgent('read_script', {})).isError).toBe(false);
    opened.splice(0).forEach(({ problems, detach }) => {
      detach();
      problems.dispose();
    });
    expect((await answerEditorAgent('read_script', {})).text).toMatch(/^noMap {2}No map is open/);
  });

  it('reads the open map in English and lands a write in its history as one named step', async () => {
    const { model, history } = attachedMap();
    const read = await answerEditorAgent('read_script', { ids: ['r1'] });
    expect(read.isError).toBe(false);
    expect(read.text).toMatch(/^map "Dolina" \| scope main \| rev 0\n/);
    const before = model.main.script;
    const rules = ruleCount(model);
    const written = await answerEditorAgent('apply_edits', PROBE_RULE);
    expect(written.isError, written.text).toBe(false);
    expect(ruleCount(model)).toBe(rules + 1);
    expect(history.nextUndo?.name).toEqual({
      key: 'rules.steps.agent',
      params: { note: 'Add a probe rule' },
    });
    history.undo();
    expect(model.main.script).toBe(before);
    expect(history.nextUndo).toBeNull();
  });

  it('holds a write while the player is busy, then writes once nothing is open', async () => {
    let looks = 0;
    const { model } = attachedMap(() => {
      looks += 1;
      return looks <= 3 ? 'an edit' : null;
    });
    const rules = ruleCount(model);
    expect((await answerEditorAgent('apply_edits', PROBE_RULE)).isError).toBe(false);
    expect(ruleCount(model)).toBe(rules + 1);
    expect(looks).toBeGreaterThan(3);
  });

  it('answers a read at once and refuses a write the player stays busy through', async () => {
    const { model } = attachedMap(() => 'an edit');
    expect((await answerEditorAgent('read_script', {})).isError).toBe(false);
    vi.useFakeTimers();
    const rules = ruleCount(model);
    const written = answerEditorAgent('apply_edits', PROBE_RULE);
    await vi.advanceTimersByTimeAsync(BUSY_WAIT_MS);
    const reply = await written;
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/busy {2}The player has an edit open/);
    expect(ruleCount(model)).toBe(rules);
  });
});
