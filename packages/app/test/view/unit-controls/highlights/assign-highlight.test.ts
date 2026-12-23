import { canonicalJobType, rebaseSlotJob } from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER, JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import { lastByTypeId } from '@open-northland/data';
import type { WorldSnapshot } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/content/index';
import {
  isBuilding,
  isSettler,
  ownerPlayerOf,
  settlerJobType,
} from '@open-northland/world/game/snapshot/index';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createSceneSim, getScene } from '../../../../src/scenes/index.js';
import {
  type AssignBuildingInfo,
  computeAssignHighlight,
  workerGroupAt,
} from '../../../../src/view/unit-controls/highlights/index.js';

/** The rows a snapshot settler's played job is read through. */
const CONTENT = sandboxContent();

/**
 * The "przydziel miejsce pracy" verdict - the button places each settler's CURRENT trade only, so a
 * building is lit iff it offers that exact trade (canonically) with a free slot. Matched by
 * `canonicalJobType`, so a picker-assigned raw id lines up with the building's rebased slot id.
 */

const COIN_MAKER = 14; // jobtypes.ini coin maker (a picker/raw id)
// A mint whose coin-maker slot is sandbox-rebased (14 -> 1014), the id space the browser/headless slots use.
const MINT_SLOTS = [
  { jobType: rebaseSlotJob(COIN_MAKER), count: 2 },
  { jobType: JOB_CARRIER, count: 1 },
];

/**
 * The snapshot-level projection over real sandbox content - the functions the view actually calls. The
 * key invariant: the highlight verdict (`computeAssignHighlight`, what the player sees lit) and the click
 * resolver (`workerGroupAt`, what a click posts) must agree building-for-building, so a lit building
 * posts the settler in a trade it offers and a refused one still sends the order the sim refuses with a reason.
 * Both read one verdict; this proves they stay in lockstep over a live world.
 */
describe('computeAssignHighlight / workerGroupAt over sandbox content', () => {
  it('highlights own candidate buildings and the lit/refused verdict matches what a click would bind', () => {
    const scene = getScene('sandbox');
    if (scene === undefined) throw new Error('sandbox scene missing');
    const sim = createSceneSim(scene);
    sim.step();
    const snapshot = sim.snapshot();
    const buildingsByType = lastByTypeId(sim.content.buildings);

    // A camp collector: the sandbox posts every craft and transport slot at build, so a collector's trade
    // is the one with openings left - the warehouses' gatherer slots, which a fixture never staffs.
    const settler = snapshot.entities.find(
      (e) =>
        isSettler(e) &&
        ownerPlayerOf(e) === HUMAN_PLAYER &&
        settlerJobType(e) === canonicalJobType(JOB_COLLECTOR),
    );
    if (settler === undefined) throw new Error('no owned collector in the sandbox');

    const items = computeAssignHighlight(CONTENT, snapshot, [settler.id], buildingsByType);
    expect(items.length).toBeGreaterThan(0); // some own building employs someone

    // Lockstep: every highlighted building takes the click, and a lit one offers the settler a trade.
    for (const item of items) {
      const workers = workerGroupAt(CONTENT, snapshot, item.id, [settler.id], buildingsByType);
      expect(workers).not.toBeNull();
      if (item.tone === 'candidate') expect(workers?.[0]?.jobPriority.length).toBeGreaterThan(0);
    }
    // At least one candidate is lit (the settler's trade has an open slot somewhere) and the resolver
    // posts the settler there under a real job id.
    const lit = items.find((i) => i.tone === 'candidate');
    expect(lit).toBeDefined();
    expect(workerGroupAt(CONTENT, snapshot, lit?.id ?? -1, [settler.id], buildingsByType)).toEqual([
      { entity: settler.id, jobPriority: [expect.any(Number)] },
    ]);

    // Every highlighted building is one the player owns (a candidate), never an enemy/neutral building.
    const byId = new Map(snapshot.entities.map((e) => [e.id, e]));
    for (const item of items) {
      const b = byId.get(item.id);
      expect(b !== undefined && isBuilding(b) && ownerPlayerOf(b) === HUMAN_PLAYER).toBe(true);
    }
  });
});

describe('a building still under construction', () => {
  const MINT = 40;
  const byType = new Map<number, AssignBuildingInfo>([[MINT, { workers: MINT_SLOTS }]]);
  /** A coin-maker and a mint FOUNDATION, both the human player's. */
  const world = (): WorldSnapshot =>
    snapshotOf([
      {
        id: 1,
        components: {
          Settler: { tribe: PRIMARY_TRIBE, jobType: COIN_MAKER },
          Owner: { player: HUMAN_PLAYER },
        },
      },
      {
        id: 2,
        components: {
          Building: { buildingType: MINT },
          UnderConstruction: { labor: 0 },
          Owner: { player: HUMAN_PLAYER },
        },
      },
    ]);

  it('is a candidate, lit for the trade it will employ', () => {
    const snapshot = world();
    expect(computeAssignHighlight(CONTENT, snapshot, [1], byType)).toEqual([{ id: 2, tone: 'candidate' }]);
    expect(workerGroupAt(CONTENT, snapshot, 2, [1], byType)).toEqual([
      { entity: 1, jobPriority: [rebaseSlotJob(COIN_MAKER)] },
    ]);
  });
});

describe('a workplace pick armed for a group', () => {
  const MINT = 40;
  const OTHER_MINT = 41;
  const byType = new Map<number, AssignBuildingInfo>([
    [MINT, { workers: MINT_SLOTS }],
    [OTHER_MINT, { workers: MINT_SLOTS }],
  ]);
  const coinMaker = (id: number, workplace?: number): Ent => ({
    id,
    components: {
      Settler: { tribe: PRIMARY_TRIBE, jobType: rebaseSlotJob(COIN_MAKER) },
      Owner: { player: HUMAN_PLAYER },
      ...(workplace !== undefined ? { JobAssignment: { workplace } } : {}),
    },
  });
  const mint = (id: number, typeId = MINT): Ent => ({
    id,
    components: {
      Building: { buildingType: typeId },
      Owner: { player: HUMAN_PLAYER },
    },
  });

  it('refuses a workplace whose matching slot is full, and still sends the order the sim refuses', () => {
    const snapshot = snapshotOf([coinMaker(1, 10), coinMaker(2, 10), coinMaker(3), mint(10)]);
    expect(computeAssignHighlight(CONTENT, snapshot, [3], byType)).toEqual([{ id: 10, tone: 'refused' }]);
    expect(workerGroupAt(CONTENT, snapshot, 10, [3], byType)).toEqual([
      { entity: 3, jobPriority: [rebaseSlotJob(COIN_MAKER)] },
    ]);
  });

  it('sends only the members it offers a trade when a refused workplace offers one', () => {
    const miller: Ent = {
      id: 4,
      components: { Settler: { tribe: PRIMARY_TRIBE, jobType: 19 }, Owner: { player: HUMAN_PLAYER } },
    };
    const snapshot = snapshotOf([
      coinMaker(1, 10),
      coinMaker(2, 10),
      coinMaker(3, 11),
      miller,
      mint(10),
      mint(11),
    ]);
    expect(computeAssignHighlight(CONTENT, snapshot, [3, 4], byType)).toContainEqual({
      id: 10,
      tone: 'refused',
    });
    // The coin maker's full slot is the refusal to tell, not the unemployed miller's missing trade.
    expect(workerGroupAt(CONTENT, snapshot, 10, [3, 4], byType)).toEqual([
      { entity: 3, jobPriority: [rebaseSlotJob(COIN_MAKER)] },
    ]);
  });

  it('lights a workplace for the unemployed members and posts every member it offers a trade', () => {
    const snapshot = snapshotOf([coinMaker(1, 10), coinMaker(2), mint(10), mint(11, OTHER_MINT)]);
    expect(computeAssignHighlight(CONTENT, snapshot, [1, 2], byType)).toEqual([
      { id: 10, tone: 'candidate' },
      { id: 11, tone: 'candidate' },
    ]);
    expect(workerGroupAt(CONTENT, snapshot, 11, [1, 2], byType)?.map((w) => w.entity)).toEqual([1, 2]);
  });
});
