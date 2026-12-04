import { HALF_CELLS_PER_CELL, MIN_OBJECT_LEVEL } from '@open-northland/data';
import { openMapModel } from '@open-northland/editor/model';
import { EMPTY_CHEST } from '@open-northland/editor/rules';
import type { MapContentNames } from '@open-northland/map-format';
import { CONTENT_NAMES, openedFixture } from '../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentPorts, type TestPorts } from './agent-map.js';

/** The content names the catalogue's recipe examples name beside the fixture's own. */
const EXAMPLE_NAMES: MapContentNames = {
  ...CONTENT_NAMES,
  goods: ['wood', 'spear_wooden'],
  jobs: [...CONTENT_NAMES.jobs, 'soldier_spear_wooden'],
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
  return { ...ports, content: { ...ports.content, names: EXAMPLE_NAMES } };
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
