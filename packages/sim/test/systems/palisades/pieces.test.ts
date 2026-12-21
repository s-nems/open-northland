import { parseContentSet, type WallJoint } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  CurrentAtomic,
  GateControl,
  Health,
  Owner,
  Palisade,
  PalisadeBlocking,
  Position,
  Stockpile,
  setPlayerPlacementTribes,
  UnderConstruction,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  fx,
  ONE,
  playerCommand,
  positionOfNode,
  type ScriptLandscapeType,
  Simulation,
} from '../../../src/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const VIKING = 1;
const HUMAN = 0;
const RIVAL = 1;
const STONE = 1;
const IRON = 2;
const IDLE = 0;
const BUILDER = 7;
const BUILD_HOUSE_ATOMIC = 39;
const BUILD_WALL_ATOMIC = 42;
const STORE = 1;
const GRASS = 0;
const ROW = 6;
const PIECE_STONE = 4;
const GATE_STONE = 2;
const GATE_IRON = 2;
const PIECE_HITPOINTS = 400;
const STORE_STONE = 20;
const STORE_IRON = 20;
/** Four trips of some 30 nodes there and back, with room to spare. */
const RAISE_TICKS = 6000;

/** A piece three nodes long on a row, whose ends lie a node and a half either side of its anchor: two
 *  joined pieces stand three nodes apart and share the node between them. */
const HALF_PIECE_Q = 6;
const JOINTS: readonly WallJoint[] = [
  { q: -HALF_PIECE_Q, r: 0, line: 'h', toward: -1 },
  { q: HALF_PIECE_Q, r: 0, line: 'h', toward: 1 },
];
const PIECE_STEP = 3;
const PIECE: ScriptLandscapeType = {
  typeId: 900,
  walk: [
    { dx: -2, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
    { dx: 2, dy: 0 },
  ],
  build: [],
  groups: [],
  wall: {
    maxHitpoints: PIECE_HITPOINTS,
    repairPerStrike: 4,
    construction: [{ goodType: STONE, amount: PIECE_STONE }],
    joints: JOINTS,
  },
};
const GATE: ScriptLandscapeType = {
  ...PIECE,
  typeId: 901,
  wall: {
    ...PIECE.wall,
    construction: [
      { goodType: STONE, amount: GATE_STONE },
      { goodType: IRON, amount: GATE_IRON },
    ],
    joints: JOINTS,
    gate: { open: false, counterpartGfxIndex: 902 },
  },
} as ScriptLandscapeType;
const OPEN_GATE: ScriptLandscapeType = {
  ...PIECE,
  typeId: 902,
  walk: [
    { dx: -2, dy: 0 },
    { dx: 2, dy: 0 },
  ],
  wall: { ...PIECE.wall, joints: JOINTS, gate: { open: true, counterpartGfxIndex: 901 } },
} as ScriptLandscapeType;

function content() {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: IRON, id: 'iron' },
      ],
      jobs: [
        { typeId: IDLE, id: 'idle' },
        { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC, BUILD_WALL_ATOMIC] },
      ],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
      buildings: [
        {
          typeId: STORE,
          id: 'headquarters',
          kind: 'storage',
          stock: [
            { goodType: STONE, capacity: STORE_STONE },
            { goodType: IRON, capacity: STORE_IRON },
          ],
        },
      ],
    }),
  );
}

function world(): Simulation {
  const sim = new Simulation({
    seed: 3,
    content: content(),
    map: { ...grassNodeMap(64, 14), landscapes: { types: [PIECE, GATE, OPEN_GATE], placements: [] } },
  });
  for (const seat of [HUMAN, RIVAL]) setPlayerPlacementTribes(sim.world, sim.content, seat, [VIKING]);
  return sim;
}

function order(sim: Simulation, type: ScriptLandscapeType, x: number, owner = HUMAN, y = ROW): void {
  sim.enqueue(playerCommand(owner, { kind: 'placePalisade', gfxIndex: type.typeId, x, y, tribe: VIKING }));
  sim.step();
}

const pieces = (sim: Simulation): Entity[] => [...sim.world.query(Palisade)];

function storeAt(sim: Simulation, hx: number): void {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  sim.world.add(e, Building, { ...standingHouse(sim.content, STORE, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, {
    amounts: new Map([
      [STONE, STORE_STONE],
      [IRON, STORE_IRON],
    ]),
  });
  sim.world.add(e, Owner, { player: HUMAN });
}

function builderAt(sim: Simulation, hx: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: BUILDER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

describe('wall pieces', () => {
  it('stand over the piece they join and over no other wall', () => {
    const sim = world();
    order(sim, PIECE, 20);
    // One step along: the two share the node between them.
    order(sim, PIECE, 20 + PIECE_STEP);
    expect(pieces(sim)).toHaveLength(2);
    // On the first piece's anchor, and a node off the joint: both lie on a wall they do not join.
    order(sim, PIECE, 20);
    order(sim, PIECE, 20 + PIECE_STEP + PIECE_STEP - 1);
    expect(pieces(sim)).toHaveLength(2);
    // A rival's piece joins nothing of the seat's.
    order(sim, PIECE, 20 - PIECE_STEP, RIVAL);
    expect(pieces(sim)).toHaveLength(2);
  });

  it('take a gate ordered shut as a piece, and none ordered open', () => {
    const sim = world();
    order(sim, PIECE, 20);
    order(sim, GATE, 20 + PIECE_STEP);
    order(sim, OPEN_GATE, 20 - PIECE_STEP);
    expect(pieces(sim).map((e) => sim.world.get(e, Palisade).gfxIndex)).toEqual([PIECE.typeId, GATE.typeId]);
  });

  it('rise once their builder has carried in every unit of the bill', () => {
    const sim = world();
    storeAt(sim, 6);
    builderAt(sim, 10);
    order(sim, PIECE, 20);
    const [site] = pieces(sim);
    if (site === undefined) throw new Error('expected a piece site');
    for (let tick = 0; tick < RAISE_TICKS && sim.world.has(site, UnderConstruction); tick++) sim.step();
    expect(sim.world.has(site, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(site, Health).hitpoints).toBe(PIECE_HITPOINTS);
    const [store] = [...sim.world.query(Building)];
    if (store === undefined) throw new Error('expected the store');
    expect(sim.world.get(store, Stockpile).amounts.get(STONE)).toBe(STORE_STONE - PIECE_STONE);
  });

  it('are raised by a crew swinging the house clip, from a bill of two goods, a gate opening by itself', () => {
    const sim = world();
    storeAt(sim, 6);
    const crew = [builderAt(sim, 10), builderAt(sim, 12)];
    order(sim, GATE, 20);
    const [site] = pieces(sim);
    if (site === undefined) throw new Error('expected a gate site');
    const hammered = new Set<Entity>();
    for (let tick = 0; tick < RAISE_TICKS && sim.world.has(site, UnderConstruction); tick++) {
      sim.step();
      for (const builder of crew) {
        if (sim.world.tryGet(builder, CurrentAtomic)?.atomicId === BUILD_HOUSE_ATOMIC) hammered.add(builder);
      }
    }
    expect(sim.world.has(site, PalisadeBlocking)).toBe(true);
    expect([...hammered].sort()).toEqual(crew);
    expect(sim.world.get(site, GateControl).mode).toBe('automatic');
  });
});
