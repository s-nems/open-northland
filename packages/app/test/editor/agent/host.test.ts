// @vitest-environment jsdom
import type { NodeBox, SubMapId } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { commitScriptEdit, ruleStep } from '@open-northland/editor/rules';
import { groundTable } from '@open-northland/map-format';
import { answerEditorAgent, attachEditorAgentHost } from '@open-northland/world-view/platform/editor-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { PEOPLE } from '../../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import { type AgentActivity, createAgentActivity } from '../../../src/editor/agent/activity.js';
import { BUSY_POLL_MS, BUSY_WAIT_MS, type BusySource, editorBusy } from '../../../src/editor/agent/busy.js';
import { createEditorAgentHosts, type LoadedContent } from '../../../src/editor/agent/host.js';
import type { AgentViewSource } from '../../../src/editor/agent/view.js';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { openEditorDialog } from '../../../src/editor/controls/dialog.js';
import type { EditorHeld } from '../../../src/editor/shell/index.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { FIXTURE_EDITOR_CHECKS, fixtureProblems } from '../support/map-check.js';

const opened: { problems: MapProblems; detach(): void }[] = [];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  vi.useRealTimers();
  for (const { problems, detach } of opened.splice(0)) {
    detach();
    problems.dispose();
  }
  document.body.replaceChildren();
});

const VISIBLE: NodeBox = { minHx: 4, maxHx: 30, minHy: 2, maxHy: 18 };

/** A view the player looks at, which tests change between calls; none shows while one is `building`. */
interface FixtureView {
  scope: SubMapId | null;
  content: object;
  selected: readonly string[];
  held: EditorHeld | null;
  building: boolean;
}

const FIXTURE_LOADED: LoadedContent = {
  english: editorMessages,
  content: {
    names: CONTENT_NAMES,
    people: PEOPLE,
    checks: FIXTURE_EDITOR_CHECKS,
    ground: groundTable(GROUND_VIEW),
    trade: { holds: () => true, takesBody: () => true, people: PEOPLE },
  },
  placing: { footprint: () => null, houseOf: () => undefined, sails: () => false },
};

/** The editor's rules fixture, with its sub-map when `subMaps`, served to the page as an open map would
 *  be, through a view of the main map. */
function attachedMap(
  options: {
    readonly busy?: readonly BusySource[];
    readonly subMaps?: boolean;
    readonly onOff?: (listener: () => void) => () => void;
    readonly activity?: AgentActivity;
  } = {},
) {
  const { map } = openedFixture();
  const model = openMapModel(
    options.subMaps === true
      ? map
      : {
          ...map,
          meta: { ...map.meta, subMaps: [] },
          main: { ...map.main, script: rulesScript() },
          subMaps: new Map(),
        },
  );
  const history = createHistory();
  const problems = fixtureProblems(model, history);
  const shown: FixtureView = { scope: null, content: {}, selected: [], held: null, building: false };
  const loads: object[] = [];
  /** How many times the host let go the worlds built for scopes its view does not show. */
  const worldsLetGo = { count: 0 };
  const view = (): AgentViewSource<object> | null =>
    shown.building
      ? null
      : {
          scope: shown.scope,
          content: shown.content,
          visible: () => VISIBLE,
          selected: () => shown.selected,
          held: () => shown.held,
          newestWorld: () => {
            throw new Error('the fixture builds no world');
          },
        };
  const host = createEditorAgentHosts(options.onOff, options.activity ?? createAgentActivity()).open({
    model,
    history,
    problems,
    busy: options.busy ?? [],
    view,
    settled: async () => undefined,
    scopes: {
      current: async () => null,
      release: () => undefined,
      dispose: () => {
        worldsLetGo.count += 1;
      },
    },
    load: async (content) => {
      loads.push(content);
      return FIXTURE_LOADED;
    },
  });
  const release = attachEditorAgentHost(Promise.resolve(host));
  opened.push({
    problems,
    detach: () => {
      release();
      host.close();
    },
  });
  return { model, history, shown, loads, worldsLetGo };
}

/** Closes every map the tests attached, as their sessions end. */
function closeMaps(): void {
  for (const { problems, detach } of opened.splice(0)) {
    detach();
    problems.dispose();
  }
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

/** The overview's line on what the player looks at. */
async function playerLine(args: Record<string, unknown> = {}): Promise<string | undefined> {
  const { text } = await answerEditorAgent('get_map_overview', args);
  return text.split('\n').find((line) => line.startsWith('Player:'));
}

/** A write while `busy` holds through the whole wait: it is refused and lands nothing. */
async function refusedWhileBusy(model: ReturnType<typeof attachedMap>['model']): Promise<string> {
  vi.useFakeTimers();
  const rules = ruleCount(model);
  const written = answerEditorAgent('apply_edits', PROBE_RULE);
  await vi.advanceTimersByTimeAsync(BUSY_WAIT_MS);
  const reply = await written;
  expect(reply.isError).toBe(true);
  expect(ruleCount(model)).toBe(rules);
  return reply.text;
}

describe('the editor agent host of the page', () => {
  it('answers that no map is open while none is attached', async () => {
    expect(await answerEditorAgent('get_map_overview', {})).toEqual({
      text: 'noMap  No map is open in the editor. Ask the player to open a map in the map editor, then call again.',
      isError: true,
    });
    attachedMap();
    expect((await answerEditorAgent('read_script', {})).isError).toBe(false);
    closeMaps();
    expect((await answerEditorAgent('read_script', {})).text).toMatch(/^noMap {2}No map is open/);
  });

  it('answers that no map is open to a call the host took just before its map closed', async () => {
    const { shown } = attachedMap();
    // The session ends with its view: no view shows, and none ever did for this host.
    shown.building = true;
    const reply = answerEditorAgent('read_script', {});
    closeMaps();
    expect((await reply).text).toMatch(/^noMap {2}No map is open/);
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

  it('tells the agent the scope, the nodes and the selection the player looks at', async () => {
    const { shown } = attachedMap({ subMaps: true });
    shown.selected = ['r1'];
    expect(await playerLine({ scope: 'main' })).toBe(
      'Player: looking at scope main, nodes 4,2 to 30,18; selected main:r1.',
    );
    shown.scope = SUB_MAP;
    shown.selected = ['u1', 'u2'];
    expect(await playerLine({ scope: 'main' })).toBe(
      'Player: looking at scope s1, nodes 4,2 to 30,18; selected s1:u1, s1:u2.',
    );
  });

  it('builds the ports anew for the content a view loaded anew, in the same session', async () => {
    const { shown, loads, model } = attachedMap();
    const first = shown.content;
    await answerEditorAgent('read_script', {});
    await answerEditorAgent('read_script', {});
    expect(loads).toEqual([first]);
    shown.content = {};
    await answerEditorAgent('apply_edits', PROBE_RULE);
    expect(loads).toEqual([first, shown.content]);
    // The layer's own write is not reported back as the player's after the ports were built anew.
    const read = await answerEditorAgent('read_script', {});
    expect(read.text.split('\n')[0]).toBe(`map "Dolina" | scope main | rev ${model.generation}`);
  });

  it('forgets what the agent saw once the player switches the server off', async () => {
    let switchedOff = (): void => undefined;
    const { model, history } = attachedMap({
      onOff: (listener) => {
        switchedOff = listener;
        return () => undefined;
      },
    });
    const relabel = (label: string): void => {
      const base = model.main.script;
      const folders = base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) => ({ ...rule, label })),
      }));
      commitScriptEdit(model, history, {
        base,
        script: { ...base, folders },
        step: ruleStep('agent', {}),
        parts: ['rules'],
      });
    };
    const header = async (): Promise<string | undefined> =>
      (await answerEditorAgent('read_script', {})).text.split('\n')[0];
    await header();
    relabel('Renamed');
    expect(await header()).toMatch(/player edits? since your last call/);
    relabel('Renamed again');
    switchedOff();
    expect(await header()).not.toMatch(/player edit/);
  });

  it('holds a write while the player is busy, then writes once nothing is open', async () => {
    let looks = 0;
    const { model } = attachedMap({
      busy: [
        () => {
          looks += 1;
          return looks <= 3 ? 'an edit' : null;
        },
      ],
    });
    const rules = ruleCount(model);
    expect((await answerEditorAgent('apply_edits', PROBE_RULE)).isError).toBe(false);
    expect(ruleCount(model)).toBe(rules + 1);
    expect(looks).toBeGreaterThan(3);
  });

  it('answers a read at once and refuses a write the player stays busy through', async () => {
    const { model } = attachedMap({ busy: [() => 'an edit'] });
    expect((await answerEditorAgent('read_script', {})).isError).toBe(false);
    expect(await refusedWhileBusy(model)).toMatch(/busy {2}The player has an edit open/);
  });

  it('waits on an open dialog, whose input a write would drop, then answers busy', async () => {
    const history = { grouped: false };
    const saver = { typing: false };
    const { model } = attachedMap({ busy: editorBusy(history, saver) });
    const dialog = openEditorDialog({ title: 'Grupa', width: 400, scale: 1, closed: () => undefined });
    expect(await refusedWhileBusy(model)).toMatch(/busy {2}The player has a dialog open/);
    dialog.close();
    saver.typing = true;
    expect(await refusedWhileBusy(model)).toMatch(/busy {2}The player has typing in a field open/);
    saver.typing = false;
    history.grouped = true;
    expect(await refusedWhileBusy(model)).toMatch(/busy {2}The player has an edit open/);
  });

  it('holds a write while a view is built and writes once one shows, a read answering meanwhile', async () => {
    const { model, shown } = attachedMap();
    await answerEditorAgent('read_script', {});
    shown.building = true;
    expect((await answerEditorAgent('read_script', {})).isError).toBe(false);
    expect(await refusedWhileBusy(model)).toMatch(
      /busy {2}The map view is loading; it ends by itself\. Call again in a moment\./,
    );
    const rules = ruleCount(model);
    const written = answerEditorAgent('apply_edits', PROBE_RULE);
    await vi.advanceTimersByTimeAsync(BUSY_WAIT_MS / 2);
    shown.building = false;
    await vi.advanceTimersByTimeAsync(BUSY_POLL_MS);
    expect((await written).isError).toBe(false);
    expect(ruleCount(model)).toBe(rules + 1);
  });

  it('answers a dry run at once while the player is busy, since it writes nothing', async () => {
    attachedMap({ busy: [() => 'an edit'] });
    vi.useFakeTimers();
    let answered = false;
    const checked = answerEditorAgent('apply_edits', { ...PROBE_RULE, dry_run: true });
    void checked.then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(BUSY_POLL_MS);
    expect(answered).toBe(true);
    expect((await checked).isError).toBe(false);
  });

  it('waits on a stroke, a drag or a held editor in the view', async () => {
    const { model, shown } = attachedMap();
    shown.held = 'pointer';
    expect(await refusedWhileBusy(model)).toMatch(/busy {2}The player has a stroke or a drag open/);
    shown.held = 'hold';
    expect(await refusedWhileBusy(model)).toMatch(
      /busy {2}The player has a window that holds the editor open/,
    );
  });
});

/** A rule label written by the player, outside the agent's host, as one undo step. */
function playerRelabel(
  model: ReturnType<typeof attachedMap>['model'],
  history: ReturnType<typeof attachedMap>['history'],
  label: string,
): void {
  const base = model.main.script;
  const folders = base.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) => ({ ...rule, label })),
  }));
  commitScriptEdit(model, history, {
    base,
    script: { ...base, folders },
    step: ruleStep('agent', {}),
    parts: ['rules'],
  });
}

const probeRule = (note: string, label: string) => ({
  note,
  ops: [{ ...PROBE_RULE.ops[0], value: { ...PROBE_RULE.ops[0]?.value, label } }],
});

describe('what the host tells the page about the agent', () => {
  it('logs each call by name, a write with its note and outcome, never its arguments', async () => {
    const activity = createAgentActivity(() => 0);
    attachedMap({ activity });
    await answerEditorAgent('read_script', { ids: ['r1'] });
    await answerEditorAgent('apply_edits', PROBE_RULE);
    await answerEditorAgent('apply_edits', {
      note: 'Break it',
      ops: [{ op: 'delete', type: 'rule', id: 'r999' }],
    });
    closeMaps();
    // The page's own refusal, with no map open, is logged too.
    await answerEditorAgent('read_script', {});
    expect(activity.calls).toEqual([
      { at: 0, tool: 'read_script', outcome: 'read', note: '' },
      { at: 0, tool: 'apply_edits', outcome: 'applied', note: 'Add a probe rule' },
      { at: 0, tool: 'apply_edits', outcome: 'refused', note: 'Break it' },
      { at: 0, tool: 'read_script', outcome: 'refused', note: '' },
    ]);
    expect(activity.working).toBe(false);
  });

  it('rolls the chat back over a player step between, and the next answer names the undone steps', async () => {
    const activity = createAgentActivity();
    const { model, history } = attachedMap({ activity });
    playerRelabel(model, history, 'Before the chat');
    const before = model.main.script;
    await answerEditorAgent('apply_edits', probeRule('Add the first rule', 'First'));
    await answerEditorAgent('apply_edits', probeRule('Add the second rule', 'Second'));
    playerRelabel(model, history, 'Player');
    expect(activity.steps()).toEqual({ agent: 2, player: 1 });
    const rolled = activity.rollBack();
    expect(rolled?.steps).toEqual({ agent: 2, player: 1 });
    expect(model.main.script).toBe(before);
    expect(activity.steps()).toBeNull();
    const header = (await answerEditorAgent('read_script', {})).text.split('\n')[0];
    expect(header).toMatch(
      /^map "Dolina" \| scope main \| rev \d+ \| the player undid your steps "Add the second rule", "Add the first rule"$/,
    );
    expect(rolled?.restore()).toBe(true);
    expect(ruleCount(model)).toBe(before.folders.reduce((sum, folder) => sum + folder.rules.length, 0) + 2);
    expect(activity.steps()).toEqual({ agent: 2, player: 1 });
  });

  it('forgets the log, the anchor and the worlds off the view once the player switches the server off', async () => {
    let switchedOff = (): void => undefined;
    const activity = createAgentActivity();
    const { worldsLetGo } = attachedMap({
      activity,
      onOff: (listener) => {
        switchedOff = listener;
        return () => undefined;
      },
    });
    await answerEditorAgent('apply_edits', PROBE_RULE);
    expect([activity.calls.length, activity.steps()]).toEqual([1, { agent: 1, player: 0 }]);
    switchedOff();
    expect([activity.calls, activity.steps(), worldsLetGo.count]).toEqual([[], null, 1]);
    // A closed map's worlds go with it, and a later switch-off asks nothing of them.
    closeMaps();
    switchedOff();
    expect(worldsLetGo.count).toBe(2);
  });

  it('keeps a write in flight as the switch goes off out of the fresh log and its anchor', async () => {
    let switchedOff = (): void => undefined;
    let holding = true;
    const activity = createAgentActivity();
    const { model } = attachedMap({
      activity,
      busy: [() => (holding ? 'an edit' : null)],
      onOff: (listener) => {
        switchedOff = listener;
        return () => undefined;
      },
    });
    vi.useFakeTimers();
    const rules = ruleCount(model);
    const written = answerEditorAgent('apply_edits', PROBE_RULE);
    await vi.advanceTimersByTimeAsync(BUSY_POLL_MS);
    switchedOff();
    holding = false;
    await vi.advanceTimersByTimeAsync(BUSY_POLL_MS);
    expect((await written).isError).toBe(false);
    expect(ruleCount(model)).toBe(rules + 1);
    expect([activity.calls, activity.steps(), activity.working]).toEqual([[], null, false]);
  });

  it('lets the anchor go when the map closes', async () => {
    const activity = createAgentActivity();
    attachedMap({ activity });
    await answerEditorAgent('apply_edits', PROBE_RULE);
    expect(activity.steps()).toEqual({ agent: 1, player: 0 });
    closeMaps();
    expect([activity.steps(), activity.rollBack(), activity.calls.length]).toEqual([null, null, 1]);
  });
});
