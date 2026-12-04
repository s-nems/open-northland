import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { planOf } from '@open-northland/editor/players';
import { MAX_LIST_ENTRIES, mapStageRefusals, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript, thingsScript } from '../../../editor/test/fixtures/rules.js';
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
function portsOf(subMaps = false, script: ScriptDocument = rulesScript()): TestPorts {
  const ports = agentPorts(agentMapPort(agentModel(script, { subMaps })));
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

/** The characters of the data pack's hash a map records. */
const PACK_HASH_CHARS = 64;
const GEAR = { seats: [1], steps: [{ atSeconds: 600, grants: [{ goods: ['sword'] }] }] };
/** A page text of one paragraph more than the book shows, which holds as many as a list. */
const PARAGRAPHS = Array.from({ length: MAX_LIST_ENTRIES + 1 }, () => 'x').join('\n\n');

/** {@link thingsScript} with a second rule giving the good its pack lacks, which r4 gives first: the game
 *  refuses the name once, at the first rule holding it. */
function missingGoodTwice(): ScriptDocument {
  const base = thingsScript();
  const again = {
    id: 'r6',
    require: 'all',
    conditions: [{ kind: 'always' }],
    actions: [{ kind: 'addTributeGoods', tribute: 'tr1', good: 'wood', amount: 5 }],
  };
  const folders = base.folders.map((folder) =>
    folder.id === 'f2' ? { ...folder, rules: [...folder.rules, again] } : folder,
  );
  return ScriptDocument.parse({ ...base, folders });
}

/** {@link rulesScript} with a signal written twice after one a batch deletes, which moves the place the
 *  game refuses it at. */
function repeatedSignal(): ScriptDocument {
  const base = rulesScript();
  return ScriptDocument.parse({
    ...base,
    signals: [...base.signals, { id: 'sg2' }, { id: 'sg3' }, { id: 'sg3' }],
  });
}

/** A batch the game's checks of the map as it leaves it must take, or refuse with `code`. */
interface Case {
  readonly name: string;
  readonly script?: () => ScriptDocument;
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
    name: 'the first rule giving a good the pack lacks deleted, the next one holding the refusal',
    script: missingGoodTwice,
    ops: () => [{ op: 'delete', type: 'rule', id: 'r4', uses: 'remove_lines' }],
  },
  {
    name: 'a later rule giving a good the pack lacks moved before the first',
    script: missingGoodTwice,
    ops: () => [{ op: 'move', id: 'r6', before: 'r4' }],
  },
  {
    name: 'a later rule giving a good the pack lacks moved into the first folder',
    script: missingGoodTwice,
    ops: () => [{ op: 'move', id: 'r6', folder: 'f1' }],
  },
  {
    name: 'a signal deleted before one written twice',
    script: repeatedSignal,
    ops: () => [{ op: 'delete', type: 'signal', id: 'sg2' }],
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

  it('words a refusal once, naming what it is about but the data pack the map was checked against', () => {
    const model = agentModel(rulesScript(), { subMaps: false });
    const ports = agentPorts(agentMapPort(model));
    const pack = 'f'.repeat(PACK_HASH_CHARS);
    const draft = { ...draftOf(model, thingsScript()), meta: { ...model.meta, checkedAgainst: { pack } } };

    const problems = newRefusals(ports, model, null, draft);

    expect(problems.find((each) => each.message.includes('wood'))?.message).toBe(
      'rule r4 (folders.1.rules.0.actions.1.good): the game would refuse the map (kind "good", name "wood"). Use a name of the data pack; search_catalogue gives them.',
    );
  });

  it.each(CASES)(
    'leaves the game nothing new to refuse: $name',
    async ({ script: made, scope, ops, refused }) => {
      const ports = portsOf(scope !== undefined, made?.());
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
    },
  );
});
