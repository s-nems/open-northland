import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { createAgentSession } from '@open-northland/editor-agent/session';
import { callTool } from '@open-northland/editor-agent/tools';
import { groundTable } from '@open-northland/map-format';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT_NAMES, openedFixture } from '../../../../editor/test/fixtures/map.js';
import { PEOPLE } from '../../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import { agentMapPort, agentPortsOf } from '../../../src/editor/agent/ports.js';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { editorText } from '../../../src/i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../src/i18n/index.js';
import { FIXTURE_EDITOR_CHECKS, fixtureProblems } from '../support/map-check.js';

const opened: MapProblems[] = [];

afterEach(() => {
  for (const problems of opened.splice(0)) problems.dispose();
});

/** The editor's rules fixture alone, without its sub-map, served to the agent in the editor's English. */
function englishAgent() {
  const { map } = openedFixture();
  const model = openMapModel({
    ...map,
    meta: { ...map.meta, subMaps: [] },
    main: { ...map.main, script: rulesScript() },
    subMaps: new Map(),
  });
  const history = createHistory();
  const problems = fixtureProblems(model, history);
  opened.push(problems);
  const mapPort = agentMapPort(model, history, problems);
  const ports = agentPortsOf({
    english: editorMessages,
    content: {
      names: CONTENT_NAMES,
      people: PEOPLE,
      checks: FIXTURE_EDITOR_CHECKS,
      ground: groundTable(GROUND_VIEW),
      trade: { holds: () => true, takesBody: () => true, people: PEOPLE },
    },
    map: () => mapPort,
    host: { busy: () => null, view: () => null },
  });
  const session = createAgentSession();
  return {
    ports,
    model,
    history,
    call: (name: string, args: unknown) => callTool(ports, session, name, args),
  };
}

/** The characters of the data pack's hash a map records. */
const PACK_HASH_CHARS = 64;

/** A check's sentence that names a seat by its number and its name. */
const SEAT_CHECK = 'check.problems.players.closedWithUnits';

describe('the agent ports in the editor English', () => {
  it('give the rules the English vocabulary', () => {
    expect(englishAgent().ports.words.vocabulary).toBe(editorMessages.rules.vocabulary);
  });

  it('tell a refusal of the game by what it names, leaving out the data pack the map was checked against', () => {
    const params = { kind: 'good', name: 'wood', pack: 'f'.repeat(PACK_HASH_CHARS) };
    expect(englishAgent().ports.words.text({ key: 'contentNames.missing', params })).toBe(
      'The game refuses to play the map here (kind: good, name: wood).',
    );
  });

  it("name a seat by its typed name in the map's main language, else by its lobby colour", () => {
    const { ports, model } = englishAgent();
    const sentence = (seatName: string): string =>
      editorText(
        editorMessages,
        { key: SEAT_CHECK, params: { seat: 0, units: 2, seatName, count: 1 } },
        bcp47Tag('eng'),
      );
    const [seat] = model.main.script.seats;
    if (seat === undefined) throw new Error('the fixture has a seat');
    const untyped = ports.words.text({ key: SEAT_CHECK, params: { seat: 0, units: 2 } });
    expect([untyped, untyped.includes(seat.color)]).toEqual([sentence(seat.color), true]);
    const typed = model.main.texts.texts.t1?.[model.meta.language];
    if (typed === undefined) throw new Error('the fixture has text t1 in its main language');
    const seats = model.main.script.seats.map((row) =>
      row === seat ? { ...row, name: 't1' as const } : row,
    );
    model.setDocument(null, 'script', { ...model.main.script, seats }, ['seats']);
    expect(ports.words.text({ key: SEAT_CHECK, params: { seat: 0, units: 2 } })).toBe(sentence(typed));
  });

  it("name an applied batch's undo step in English, by its note", async () => {
    const { ports, call, history } = englishAgent();
    const note = 'Add the beach reward';
    const applied = await call('apply_edits', {
      note,
      ops: [{ op: 'create', type: 'folder', value: { label: 'Beach quest' } }],
    });
    expect(applied.isError, applied.text).toBe(false);
    const step = history.nextUndo;
    expect(step === null ? null : ports.words.text(step.name)).toBe(
      formatMessage(editorMessages.rules.steps.agent, { note }),
    );
  });
});
