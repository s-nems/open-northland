import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPaper,
  Building,
  MAX_PLAYERS,
  PAPER_SLOTS,
  type Paper,
  Papers,
  playerPaperSlots,
  Stockpile,
  takePaper,
  UnderConstruction,
  Vehicle,
} from '../../../src/components/index.js';
import { ONE } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { adminCommand, playerCommand, Simulation } from '../../../src/index.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { grassCellMap } from '../../fixtures/terrain.js';

/**
 * The player's papers list (the original's special-item table) and the one thing a paper buys: a placement
 * that stands finished at once. Slot order, spending, and the placement gates the paper does and does not
 * bypass are pinned here.
 */

const P0 = 0;
const VIKING = 1;
const HQ = 1;
const SAWMILL = 2;
/** The fixture's smithy: placeable only once the tribe has a carpenter (`jobEnables`). */
const GATED_SMITHY = 4;
const CIVILIST = 6;
const WOOD = 1;
const PLANK = 2;
const SAWMILL_CAPACITY = 20;

const anyHouse: Paper = { kind: 'placeAny', param: 0 };
const sawmillPaper: Paper = { kind: 'placeHouse', param: SAWMILL };

/** The sawmill's second house, on a body of its own, as the viking headquarters' hall stands beside its
 *  ship. */
const SAWMILL_HALL = 'viking sawmill hall';
/** A sawmill record only the base house table defines, which a map may place by name. */
const SAWMILL_RUIN = 'viking sawmill ruin';

/** The test content with {@link SAWMILL_HALL} and {@link SAWMILL_RUIN} as viking sawmill records. */
function contentWithHall(): ContentSet {
  const base = testContent();
  const body = { blocked: [{ dx: 0, dy: 0 }], familyBody: [{ dx: 0, dy: 0 }], reserved: [{ dx: 0, dy: 0 }] };
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) =>
        b.typeId === SAWMILL
          ? {
              ...b,
              recordFootprints: [
                { tribe: VIKING, editName: SAWMILL_HALL, footprint: body },
                { tribe: VIKING, editName: SAWMILL_RUIN, footprint: body, mapOnly: true },
              ],
            }
          : b,
      ),
    }),
  );
}

/** A cart yard, which stands as its handcart once finished, beside the test content's houses. */
const CART_YARD = 77;
const HANDCART = 1;

function contentWithCartYard(): ContentSet {
  const base = testContent();
  const hq = base.buildings.find((b) => b.typeId === HQ);
  if (hq === undefined) throw new Error('the fixture has no headquarters');
  const yard = { ...hq, typeId: CART_YARD, id: 'handcart_yard', kind: 'vehicle', vehicleType: HANDCART };
  return parseContentSet(
    withLooks({ ...base, buildings: [...base.buildings, { ...yard, workers: [], stock: [] }] }),
  );
}

/** The look of `typeId` in the set every nation shares. */
function sharedLook(content: ContentSet, typeId: number): number {
  const shared = content.buildingSets.find((set) => set.nation === undefined)?.id;
  const look = content.buildingLooks.findIndex((row) => row.set === shared && row.typeId === typeId);
  if (look < 0) throw new Error(`no shared look of type ${typeId}`);
  return look;
}

function fresh(content: ContentSet = testContent()): Simulation {
  const sim = new Simulation({ seed: 5, content, map: grassCellMap(16, 16) });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: P0, tribes: [VIKING] });
  // One of the seat's people, whose build reach spans the whole map.
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 2, y: 2, tribe: VIKING, owner: P0 });
  return sim;
}

function buildings(sim: Simulation): Entity[] {
  return [...sim.world.query(Building)].sort((a, b) => a - b);
}

describe('the papers list', () => {
  it('fills the first hole a spent paper left, so list order survives spending', () => {
    const sim = fresh();
    const a: Paper = { kind: 'placeHouse', param: 1 };
    const b: Paper = { kind: 'placeHouse', param: 2 };
    const c: Paper = { kind: 'placeHouse', param: 3 };
    for (const p of [a, b, c]) expect(addPaper(sim.world, P0, p)).toBe(true);
    expect(takePaper(sim.world, P0, b)).toBe(true);
    expect(playerPaperSlots(sim.world, P0)).toEqual([a, null, c]);
    const d: Paper = { kind: 'learnPermit', param: 9 };
    addPaper(sim.world, P0, d);
    expect(playerPaperSlots(sim.world, P0)).toEqual([a, d, c]);
    expect(sim.papers(P0)).toEqual([a, d, c]);
  });

  it('spends the first matching slot only, and the carrier goes when the last paper is spent', () => {
    const sim = fresh();
    addPaper(sim.world, P0, anyHouse);
    addPaper(sim.world, P0, anyHouse);
    expect(takePaper(sim.world, P0, anyHouse)).toBe(true);
    expect(sim.papers(P0)).toEqual([anyHouse]);
    expect(takePaper(sim.world, P0, sawmillPaper)).toBe(false); // never held
    expect(takePaper(sim.world, P0, anyHouse)).toBe(true);
    expect(takePaper(sim.world, P0, anyHouse)).toBe(false);
    expect([...sim.world.query(Papers)]).toEqual([]);
  });

  it('holds at most PAPER_SLOTS papers per player and keeps players apart', () => {
    const sim = fresh();
    for (let i = 0; i < PAPER_SLOTS; i++) expect(addPaper(sim.world, P0, anyHouse)).toBe(true);
    expect(addPaper(sim.world, P0, anyHouse)).toBe(false);
    expect(addPaper(sim.world, 1, anyHouse)).toBe(true);
    expect(sim.papers(1)).toEqual([anyHouse]);
  });

  it('the grantPaper setup command hands a paper out; a slot past MAX_PLAYERS holds nothing', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.enqueueSetup({ kind: 'grantPaper', player: MAX_PLAYERS, paper: sawmillPaper });
    sim.step();
    expect(sim.papers(P0)).toEqual([sawmillPaper]);
    expect(sim.papers(MAX_PLAYERS)).toEqual([]);
    expect([...sim.world.query(Papers)]).toHaveLength(1);
  });

  it('a paper ban takes every held paper and drops later grants until it is lifted', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.enqueueSetup({ kind: 'grantPaper', player: 1, paper: anyHouse });
    sim.enqueueSetup({ kind: 'setPapersEnabled', enabled: false });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: anyHouse });
    sim.step();
    expect([...sim.world.query(Papers)]).toEqual([]);
    expect(addPaper(sim.world, P0, anyHouse)).toBe(false);

    sim.enqueueSetup({ kind: 'setPapersEnabled', enabled: true });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.step();
    expect(sim.papers(P0)).toEqual([sawmillPaper]);
  });

  it('a paper ban keeps a held headquarters paper, so a colony seat can still found its base', () => {
    const sim = fresh();
    const hqPaper: Paper = { kind: 'placeHouse', param: HQ };
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: anyHouse });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: hqPaper });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.enqueueSetup({ kind: 'setPapersEnabled', enabled: false });
    // A headquarters paper found later is banned like any other.
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: hqPaper });
    sim.step();
    expect(sim.papers(P0)).toEqual([hqPaper]);

    sim.enqueue(
      playerCommand(P0, {
        kind: 'placeBuilding',
        ...placing(sim.content, HQ, VIKING),
        x: 8,
        y: 8,
        underConstruction: true,
        paper: hqPaper,
      }),
    );
    sim.step();
    expect(buildings(sim)).toHaveLength(1);
    expect(sim.papers(P0)).toEqual([]);
  });
});

describe('placing with a paper', () => {
  it('a house paper stands its house finished at once and is spent', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    // The seat's placement flow always asks for a site; the paper overrides it.
    sim.enqueue(
      playerCommand(P0, {
        kind: 'placeBuilding',
        ...placing(sim.content, SAWMILL, VIKING),
        x: 8,
        y: 8,
        underConstruction: true,
        paper: sawmillPaper,
      }),
    );
    sim.step();
    const placed = buildings(sim);
    expect(placed).toHaveLength(1);
    const e = placed[0] as Entity;
    expect(sim.world.get(e, Building).built).toBe(ONE);
    expect(sim.world.has(e, UnderConstruction)).toBe(false);
    expect(sim.world.get(e, Stockpile).amounts.get(WOOD)).toBeUndefined(); // no stock beyond the type's own
    expect(sim.papers(P0)).toEqual([]);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('every placing paper authorizes its chosen house past the tech gate', () => {
    const sim = fresh();
    const smithyPaper: Paper = { kind: 'placeHouse', param: GATED_SMITHY };
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: anyHouse });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: smithyPaper });
    const command = { kind: 'placeBuilding', ...placing(sim.content, GATED_SMITHY, VIKING) } as const;
    sim.enqueue(playerCommand(P0, { ...command, x: 8, y: 8, paper: anyHouse }));
    sim.enqueue(playerCommand(P0, { ...command, x: 20, y: 20, paper: smithyPaper }));
    sim.step();
    const placed = buildings(sim);
    expect(placed).toHaveLength(2);
    expect(placed.map((e) => sim.world.get(e, Building).buildingType)).toEqual([GATED_SMITHY, GATED_SMITHY]);
    expect(sim.papers(P0)).toEqual([]);
    expect(sim.events.current().filter((event) => event.kind === 'buildingPlaced')).toHaveLength(2);
  });

  it('a paper the seat does not hold, or that names another house, places nothing and spends nothing', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    const at = { kind: 'placeBuilding', x: 8, y: 8 } as const;
    sim.enqueue(playerCommand(P0, { ...at, ...placing(sim.content, HQ, VIKING), paper: sawmillPaper }));
    sim.enqueue(playerCommand(P0, { ...at, ...placing(sim.content, SAWMILL, VIKING), paper: anyHouse }));
    sim.enqueue(
      playerCommand(P0, {
        ...at,
        ...placing(sim.content, SAWMILL, VIKING),
        paper: { kind: 'buildPermit', param: SAWMILL },
      }),
    );
    sim.step();
    expect(buildings(sim)).toEqual([]);
    expect(sim.papers(P0)).toEqual([sawmillPaper]);
  });

  it('a stocked-house paper fills the slots of the goods it consumes, not what it makes', () => {
    const sim = fresh();
    const stocked: Paper = { kind: 'placeStockedHouse', param: SAWMILL };
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: stocked });
    sim.enqueue(
      playerCommand(P0, {
        kind: 'placeBuilding',
        ...placing(sim.content, SAWMILL, VIKING),
        x: 8,
        y: 8,
        paper: stocked,
      }),
    );
    sim.step();
    const e = buildings(sim)[0] as Entity;
    const amounts = sim.world.get(e, Stockpile).amounts;
    expect(amounts.get(WOOD)).toBe(SAWMILL_CAPACITY);
    expect(amounts.has(PLANK)).toBe(false);
  });

  it('stands the look the seat chose for the named house, and no look only maps place', () => {
    const sim = fresh(contentWithHall());
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: sawmillPaper });
    const place = (x: number, record: string): void =>
      sim.enqueue(
        playerCommand(P0, {
          kind: 'placeBuilding',
          ...placing(sim.content, SAWMILL, VIKING, record),
          x,
          y: 8,
          paper: sawmillPaper,
        }),
      );
    place(4, SAWMILL_HALL);
    // A look only maps place is not offered.
    place(12, SAWMILL_RUIN);
    sim.step();
    expect(buildings(sim).map((e) => sim.world.get(e, Building).look)).toEqual([
      placing(sim.content, SAWMILL, VIKING, SAWMILL_HALL).look,
    ]);
    expect(sim.papers(P0)).toEqual([sawmillPaper, sawmillPaper]);
  });

  it('keeps the paper of a vehicle house whose look names no nation, as no vehicle stands', () => {
    const sim = fresh(contentWithCartYard());
    const yardPaper: Paper = { kind: 'placeHouse', param: CART_YARD };
    sim.enqueueSetup({ kind: 'grantPaper', player: P0, paper: yardPaper });
    const look = sharedLook(sim.content, CART_YARD);
    sim.enqueue(playerCommand(P0, { kind: 'placeBuilding', look, x: 8, y: 8, paper: yardPaper }));
    sim.step();
    expect(sim.world.canonicalQuery(Vehicle)).toEqual([]);
    expect(buildings(sim)).toEqual([]);
    expect(sim.papers(P0)).toEqual([yardPaper]);
  });
});

describe('a trusted placement past the tech gate', () => {
  it('stands a house the tribe has not unlocked, finished', () => {
    const sim = fresh();
    const smithy = {
      kind: 'placeBuilding',
      ...placing(sim.content, GATED_SMITHY, VIKING),
      owner: P0,
    } as const;
    sim.enqueue(adminCommand({ ...smithy, x: 8, y: 8 }));
    sim.enqueue(adminCommand({ ...smithy, x: 20, y: 20, underConstruction: false, ignoreTechnology: true }));
    sim.step();
    expect(buildings(sim)).toHaveLength(1);
    expect(sim.world.get(buildings(sim)[0] as Entity, Building).built).toBe(ONE);
  });
});
