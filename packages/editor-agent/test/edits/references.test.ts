import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { planOf } from '@open-northland/editor/players';
import { MAX_LIST_ENTRIES, mapStageRefusals } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import type { Draft } from '../../src/edits/handler.js';
import { applyEdits } from '../../src/edits/index.js';
import { newRefusals } from '../../src/edits/references.js';
import { planEtag, settingEtag } from '../../src/players/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const draftOf = (model: MapModel, script = model.main.script): Draft => ({
  script,
  texts: model.main.texts,
  briefing: model.main.briefing,
  editor: model.editor,
  meta: model.meta,
  main: true,
  parts: new Set(),
  touched: [],
  notes: [],
});

/** The fixture's ports with a good the gear schedule hands out; the fixture's pack lists none. */
function portsOf(subMaps = false): TestPorts {
  const ports = agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps })));
  return { ...ports, content: { ...ports.content, names: { ...ports.content.names, goods: ['sword'] } } };
}

function modelOf(ports: TestPorts): MapModel {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open.model;
}

/** The game's refusals of the open map that block what a batch writes, by reason: the stages the
 *  assets and the seats played leave out, and fields the editor's new plan rows leave empty. */
function refusalsOf(ports: TestPorts): string[] {
  const model = modelOf(ports);
  const scope = (held: MapModel['main']) => ({ ...held, terrain: decodedTerrainOf(held.terrain) });
  const documents = {
    meta: model.meta,
    main: scope(model.main),
    subMaps: new Map([...model.subMaps].map(([id, held]) => [id, scope(held)])),
  };
  const blocked = new Set(['identity', 'references', 'contentNames', 'fit']);
  return mapStageRefusals(documents, null, ports.content.names)
    .filter(({ stage }) => blocked.has(stage))
    .flatMap(({ refusals }) => refusals.map((refusal) => refusal.reason))
    .filter((reason) => reason !== 'references.emptyField')
    .sort();
}

const GEAR = { seats: [1], steps: [{ atSeconds: 600, grants: [{ goods: ['sword'] }] }] };
/** A page text of one paragraph more than the book shows, which holds as many as a list. */
const PARAGRAPHS = Array.from({ length: MAX_LIST_ENTRIES + 1 }, () => 'x').join('\n\n');

/** A batch the game's checks of the map as it leaves it must take, or refuse with `code`. */
interface Case {
  readonly name: string;
  readonly scope?: string;
  readonly ops: (ports: TestPorts) => readonly object[];
  readonly refused?: string;
}

const module = (id: string, value: object) => ({
  op: 'replace',
  type: 'module',
  id,
  if_match: settingEtag(undefined),
  value,
});

const CASES: readonly Case[] = [
  {
    name: 'death drops withholding a seat twice',
    ops: () => [module('deathDrops', { withheldSeats: [1, 1] })],
    refused: 'identity.repeatedSeat',
  },
  {
    name: 'a gear schedule for a seat twice',
    ops: () => [module('gearSchedule', { ...GEAR, seats: [1, 1] })],
    refused: 'identity.repeatedSeat',
  },
  { name: 'a gear schedule', ops: () => [module('gearSchedule', GEAR)] },
  {
    name: 'a plan switching one part off twice',
    ops: (ports) => {
      const plan = planOf(modelOf(ports).main.script, 1);
      if (plan === undefined) throw new Error('test: seat 1 has no plan');
      const { seat: _, ...value } = plan;
      return [
        {
          op: 'replace',
          type: 'plan',
          id: '1',
          if_match: planEtag(plan),
          value: { ...value, switchedOff: ['military', 'military'] },
        },
      ];
    },
    refused: 'identity.repeatedValue',
  },
  {
    name: 'a sub-map starting itself',
    scope: 's1',
    ops: () => [
      { op: 'create', type: 'folder', as: '$f', value: { label: 'F' } },
      {
        op: 'create',
        type: 'rule',
        value: {
          folder: '$f',
          conditions: [{ kind: 'always' }],
          actions: [{ kind: 'travelToMap', map: 's1' }],
        },
      },
    ],
    refused: 'references.subMapStartsItself',
  },
  {
    name: 'the main map starting a sub-map',
    scope: 'main',
    ops: () => [
      {
        op: 'create',
        type: 'rule',
        value: { conditions: [{ kind: 'always' }], actions: [{ kind: 'travelToMap', map: 's1' }] },
      },
    ],
  },
  {
    name: 'a page past the paragraphs of the book',
    ops: () => [
      {
        op: 'create',
        type: 'page',
        value: { label: 'Long', layout: [{ kind: 'body', text: { pol: PARAGRAPHS } }] },
      },
    ],
    refused: 'fit.pageTextTooLong',
  },
  {
    name: 'a page',
    ops: () => [
      {
        op: 'create',
        type: 'page',
        value: { label: 'Short', layout: [{ kind: 'body', text: { pol: 'Raz\n\nDwa' } }] },
      },
    ],
  },
  {
    name: 'a rule renamed and a text deleted with the lines naming it',
    ops: () => [
      { op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } },
      { op: 'delete', type: 'rule', id: 'r5', uses: 'remove_lines' },
    ],
  },
];

describe('the refusals a batch would earn the map', () => {
  it('names a reference the draft leaves dangling that the stored scope did not hold, and nothing else', () => {
    const model = agentModel(undefined, { subMaps: false });
    const ports = agentPorts(agentMapPort(model));
    const { script } = model.main;
    expect(newRefusals(ports, model, null, draftOf(model))).toEqual([]);
    const broken = { ...script, places: [] };

    const problems = newRefusals(ports, model, null, draftOf(model, broken));

    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]?.code).toBe('danglingReference');
    expect(problems[0]?.message).toMatch(
      /^rule r\d+ \(folders\.\d+\.rules\.\d+\.\w+\.\d+\.\w+\) names "[pa]\d+", which the scope does not hold once the batch is applied/u,
    );
  });

  it.each(CASES)('leaves the game nothing new to refuse: $name', async ({ scope, ops, refused }) => {
    const ports = portsOf(scope !== undefined);
    const before = refusalsOf(ports);
    const script = modelOf(ports).main.script;

    const reply = await applyEdits(ports, createAgentSession(), {
      note: 'Sweep',
      ...(scope === undefined ? {} : { scope }),
      ops: ops(ports),
    });

    if (refused === undefined) expect(reply.isError, reply.text).toBe(false);
    else {
      expect(reply.text).toContain(`\n${refused}  `);
      expect(modelOf(ports).main.script).toBe(script);
    }
    expect(refusalsOf(ports)).toEqual(before);
  });
});
