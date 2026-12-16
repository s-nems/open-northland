import type { SubMapId } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import type { EditorAgentReply } from '@open-northland/platform/desktop-bridge';
import { answerEditorAgent } from '@open-northland/world-view/platform/editor-agent';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT_NAMES, openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import type { OpenEditorAgentHost } from '../../../src/editor/agent/host.js';
import { type AgentModules, serveSessionAgent } from '../../../src/editor/agent/serve.js';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { settlingHistory } from '../../../src/editor/view/bridge.js';
import { fixtureProblems } from '../support/map-check.js';

const ANSWER: EditorAgentReply = { text: 'answered', isError: false };
const checks: MapProblems[] = [];

afterEach(() => {
  for (const problems of checks.splice(0)) problems.dispose();
});

/** An editor session's agent over the editor's fixture map, with modules that record what the session
 *  asked of them: the hosts opened and closed, and the scopes whose worlds were let go. */
function servedFixture() {
  const model = openMapModel(openedFixture().map);
  const history = settlingHistory(createHistory(), () => undefined);
  const problems = fixtureProblems(model, history);
  checks.push(problems);
  const told = { opened: 0, closed: 0, released: [] as (SubMapId | null)[] };
  const host: OpenEditorAgentHost = {
    call: async () => ANSWER,
    close() {
      told.closed += 1;
    },
  };
  const modules: AgentModules = {
    open() {
      told.opened += 1;
      return host;
    },
    busy: () => [],
    scopes: () => ({
      current: async () => null,
      release: (scope) => told.released.push(scope),
      dispose: () => undefined,
    }),
  };
  const agent = serveSessionAgent(
    {
      model,
      history,
      saver: { typing: false },
      names: CONTENT_NAMES,
      ground: GROUND_VIEW,
      view: () => null,
      settled: async () => undefined,
    },
    async () => modules,
  );
  return { agent, problems, told };
}

describe('serveSessionAgent', () => {
  it('opens no host when the session ends before a view showed the map', async () => {
    const { agent, told } = servedFixture();
    const waiting = answerEditorAgent('read_script', {});
    agent.stop();
    expect((await waiting).text).toMatch(/^noMap {2}/);
    expect(told.opened).toBe(0);
  });

  it('answers from the first view on, lets go the world of the scope a view shows, and closes at the end', async () => {
    const { agent, problems, told } = servedFixture();
    const waiting = answerEditorAgent('read_script', {});
    agent.shown(null, problems);
    expect(await waiting).toEqual(ANSWER);
    agent.shown(SUB_MAP, problems);
    expect([told.opened, told.released]).toEqual([1, [SUB_MAP]]);
    agent.stop();
    expect(told.closed).toBe(1);
    expect((await answerEditorAgent('read_script', {})).text).toMatch(/^noMap {2}/);
  });
});
