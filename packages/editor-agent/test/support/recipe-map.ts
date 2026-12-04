import {
  HALF_CELLS_PER_CELL,
  MIN_OBJECT_LEVEL,
  type PeopleTable,
  peopleIndex,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { openMapModel } from '@open-northland/editor/model';
import { EMPTY_CHEST } from '@open-northland/editor/rules';
import type { MapContentNames } from '@open-northland/map-format';
import { CONTENT_NAMES, openedFixture } from '../../../editor/test/fixtures/map.js';
import { PEOPLE_TABLE } from '../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentPorts, type TestPorts } from './agent-map.js';

/** The weapon the catalogue's recipe examples arm troops with, and the class every people of the
 *  fixture fights it as. */
const SPEAR = 'spear_wooden';
const SPEAR_CLASS = 'soldier_spear_wooden';

/** The fixture's people, the spear class among each people's soldiers. */
const EXAMPLE_TABLE: PeopleTable = {
  ...PEOPLE_TABLE,
  jobs: [...PEOPLE_TABLE.jobs, { job: SPEAR_CLASS, profession: SOLDIER_PROFESSION, armed: true }],
  classes: [
    ...PEOPLE_TABLE.classes,
    ...PEOPLE_TABLE.peoples.map(({ tribe }) => ({ tribe, weapon: SPEAR, job: SPEAR_CLASS })),
  ],
  peoples: PEOPLE_TABLE.peoples.map((people) => ({ ...people, offers: [...people.offers, SPEAR_CLASS] })),
};

/** The content names the catalogue's recipe examples name beside the fixture's own. */
const EXAMPLE_NAMES: MapContentNames = {
  ...CONTENT_NAMES,
  goods: ['wood', SPEAR],
  jobs: [...CONTENT_NAMES.jobs, SPEAR_CLASS],
  people: EXAMPLE_TABLE,
  buildings: ['headquarters'],
};

/** The node the chest example names, where the fixture holds an empty chest. */
export const CHEST_NODE = { hx: 4, hy: 2 } as const;

/**
 * The fixture map with English as its main language and Polish beside it, the content names the
 * recipe examples take and an empty chest at {@link CHEST_NODE}.
 */
export function recipePorts(): TestPorts {
  const { map } = openedFixture();
  const meta = { ...map.meta, language: 'eng' as const, subMaps: [] };
  const main = { ...map.main, script: rulesScript() };
  const model = openMapModel({ ...map, meta, main, subMaps: new Map() });
  const { terrain } = model.main;
  const node = CHEST_NODE.hy * terrain.width * HALF_CELLS_PER_CELL + CHEST_NODE.hx;
  terrain.lanes.objectType[node] = 0;
  terrain.lanes.objectLevel[node] = MIN_OBJECT_LEVEL;
  terrain.lanes.objectChest[node] = EMPTY_CHEST;
  const ports = agentPorts(agentMapPort(model));
  return {
    ...ports,
    content: { ...ports.content, names: EXAMPLE_NAMES, people: peopleIndex(EXAMPLE_TABLE) },
  };
}

export function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

export const applyOps = (
  ports: TestPorts,
  ops: readonly unknown[],
  extra: Readonly<Record<string, unknown>> = {},
) => applyEdits(ports, createAgentSession(), { note: 'Recipe', ops, ...extra });
