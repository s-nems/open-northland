import {
  BUILDING_JOINERY,
  BUILDING_WATCHTOWER,
  GOOD_BOW_LONG,
  GOOD_MEAD,
  GOOD_SHOES,
  GOOD_SPEAR_IRON,
  GOOD_TOOL_WOODEN,
  VEHICLE_CATAPULT,
} from '@open-northland/content/catalog/ids/index';
import {
  JOB_BUILDER,
  JOB_CIVILIST,
  JOB_COLLECTOR,
  JOB_HERO,
  JOB_SCOUT,
  JOB_SOLDIER,
} from '@open-northland/content/catalog/jobs';
import type { EntitySnapshot } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { vehicleLabel } from '@open-northland/world/game/technology';
import { describe, expect, it } from 'vitest';
import {
  type ResidentsProjectionContext,
  residentRows,
} from '../../../../src/hud/tool-panel/residents/projection.js';
import type { ResidentRow } from '../../../../src/hud/tool-panel/residents/rows.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { sandboxScene } from '../../../../src/scenes/sandbox/index.js';
import { buildingEntity, snapshotOf } from '../../../support/sandbox.js';

const RIVAL_PLAYER = 1;
const NO_GEAR = { boots: null, tool: null, weapon: null, armor: null, misc: [null, null, null, null] };
const held = (goodType: number): { goodType: number; degreeOfUse: number } => ({ goodType, degreeOfUse: 0 });
/** A soldier's gear holding the weapon good `weapon`, which plays him as its class. */
const armed = (weapon: number, gear: Readonly<Record<string, unknown>> = {}) => ({
  Equipment: { ...NO_GEAR, weapon: held(weapon), ...gear },
});

function person(
  id: number,
  jobType: number | null,
  components: Readonly<Record<string, unknown>> = {},
  player = HUMAN_PLAYER,
): EntitySnapshot {
  return {
    id,
    components: {
      Settler: { tribe: PRIMARY_TRIBE, jobType },
      Person: { person: true },
      Owner: { player },
      Equipment: NO_GEAR,
      ...components,
    },
  };
}

/** The sandbox content, whose joinery employs the collector, plus the hero row its job table lacks. */
function context(): ResidentsProjectionContext {
  const content = createSceneSim(sandboxScene).content;
  return {
    localPlayer: HUMAN_PLAYER,
    content: {
      ...content,
      jobs: [
        ...content.jobs,
        { typeId: JOB_HERO, id: 'hero_unarmed', allowedAtomics: [], forbiddenAtomics: [] },
      ],
    },
    meadGood: GOOD_MEAD,
  };
}

function rowsById(entities: readonly EntitySnapshot[]): Map<number, ResidentRow> {
  return new Map(residentRows(snapshotOf(entities), context()).map((row) => [row.id, row]));
}

describe('residents projection', () => {
  it('lists the seat own people only: no building, creature or rival settler', () => {
    const rows = rowsById([
      buildingEntity(1, BUILDING_JOINERY),
      person(2, JOB_COLLECTOR),
      person(3, JOB_COLLECTOR, {}, RIVAL_PLAYER),
      { id: 4, components: { Settler: { tribe: 9, jobType: null }, Owner: { player: HUMAN_PLAYER } } },
    ]);
    expect([...rows.keys()]).toEqual([2]);
  });

  it('marks the unposted tradesman and leaves the posted, the jobless and the open-air trades alone', () => {
    const rows = rowsById([
      buildingEntity(1, BUILDING_JOINERY),
      person(2, JOB_COLLECTOR, { JobAssignment: { workplace: 1 } }),
      person(3, JOB_COLLECTOR),
      person(4, JOB_CIVILIST),
      person(5, null),
      person(6, JOB_BUILDER),
      person(7, JOB_SCOUT),
      person(8, JOB_COLLECTOR, { WorkFlag: { flag: 40 } }),
    ]);
    expect(rows.get(2)?.lacks).not.toContain('post');
    expect(rows.get(2)?.workplace).not.toBe('');
    expect(rows.get(3)?.lacks).toContain('post');
    expect(rows.get(3)?.workplace).toBe('');
    for (const id of [4, 5, 6, 7, 8]) expect(rows.get(id)?.lacks).not.toContain('post');
    expect(rows.get(4)?.kind).toBe('civilian');
    expect(rows.get(5)?.kind).toBe('civilian');
  });

  it('sorts people into the original groups', () => {
    const rows = rowsById([
      person(1, JOB_COLLECTOR),
      person(2, JOB_CIVILIST, { Female: { female: true } }),
      person(3, JOB_CIVILIST, { Female: { female: true }, Age: { ticks: 0, stage: 'child' } }),
      person(4, JOB_SOLDIER),
      person(5, JOB_HERO),
    ]);
    expect([1, 2, 3, 4, 5].map((id) => rows.get(id)?.kind)).toEqual([
      'worker',
      'woman',
      'child',
      'soldier',
      'hero',
    ]);
    expect(rows.get(3)?.ageYears).toBe(0);
    expect(rows.get(1)?.ageYears).toBeNull();
  });

  it('marks a soldier held by its tower or the vehicle it rides, and names the vehicle as its post', () => {
    const towerId = 1;
    const catapultId = 2;
    const rows = rowsById([
      buildingEntity(towerId, BUILDING_WATCHTOWER),
      {
        id: catapultId,
        components: { Vehicle: { vehicleType: VEHICLE_CATAPULT }, Owner: { player: HUMAN_PLAYER } },
      },
      person(3, JOB_SOLDIER, { ...armed(GOOD_BOW_LONG), JobAssignment: { workplace: towerId } }),
      person(4, JOB_SOLDIER, {
        ...armed(GOOD_SPEAR_IRON),
        Rider: { vehicle: catapultId, boarding: false, leaving: null },
      }),
      person(5, JOB_SOLDIER, armed(GOOD_SPEAR_IRON)),
    ]);
    const catapult = vehicleLabel(context().content, VEHICLE_CATAPULT);
    expect(catapult).toBeDefined();
    expect([3, 4, 5].map((id) => rows.get(id)?.posted)).toEqual([true, true, false]);
    expect(rows.get(3)?.workplace).not.toBe('');
    expect(rows.get(4)?.workplace).toBe(catapult);
    expect(rows.get(5)?.workplace).toBe('');
  });

  it('reads the lacks off the worn gear, the home and the family', () => {
    const geared = { ...NO_GEAR, boots: held(GOOD_SHOES), tool: held(GOOD_TOOL_WOODEN) };
    const rows = rowsById([
      buildingEntity(1, BUILDING_JOINERY),
      person(2, JOB_COLLECTOR, {
        Equipment: { ...geared, misc: [held(GOOD_MEAD), null, null, null] },
        Residence: { home: 1 },
        Marriage: { spouse: 3, child: null },
        JobAssignment: { workplace: 1 },
      }),
      person(3, JOB_CIVILIST, { Female: { female: true }, Marriage: { spouse: 2, child: 4 } }),
      person(4, JOB_CIVILIST, { Female: { female: true }, Age: { ticks: 0, stage: 'child' } }),
      person(5, JOB_CIVILIST, { Female: { female: true } }),
      person(6, JOB_SOLDIER),
      person(7, JOB_HERO),
      person(8, JOB_SCOUT),
      person(9, null),
      person(10, JOB_COLLECTOR),
      person(11, JOB_CIVILIST, { Female: { female: true }, Marriage: { spouse: 12, child: 12 } }),
      person(12, JOB_COLLECTOR, { Marriage: { spouse: 11, child: null } }),
      person(13, JOB_COLLECTOR, { Wedding: { partner: 5, kissing: false } }),
      person(14, JOB_COLLECTOR, { Marriage: { spouse: 99, child: null } }),
    ]);
    expect(rows.get(2)?.lacks).toEqual([]);
    expect(rows.get(3)?.lacks).toEqual(['home']); // a woman wears nothing, so she lacks no worn good
    expect(rows.get(4)?.lacks).toEqual([]); // a child is housed and dressed through its parents
    expect(rows.get(5)?.lacks).toEqual(['home', 'partner', 'children']);
    expect(rows.get(6)?.lacks).toEqual(['shoes', 'weapon', 'mead']);
    expect(rows.get(7)?.lacks).toEqual([]); // a hero keeps the fixed gear of its class
    expect(rows.get(8)?.lacks).not.toContain('tool');
    expect(rows.get(10)?.lacks).toContain('tool');
    expect(rows.get(11)?.lacks).toContain('children'); // her child grew up: the id lingers, the lack returns
    expect(rows.get(11)?.lacks).not.toContain('partner');
    expect(rows.get(13)?.lacks).not.toContain('partner'); // on the way to the wedding
    expect(rows.get(14)?.lacks).toContain('partner'); // widowed, no growing child
    expect(rows.get(9)?.lacks).not.toContain('mead'); // the assistant plans no jobless settler
  });
});
