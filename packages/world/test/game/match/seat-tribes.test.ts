import type { ContentIr } from '@open-northland/content/ir/rows';
import { type GameSession, NO_RULE_OVERRIDES, type SessionSeat } from '@open-northland/lockstep';
import { components, type Entity, exportSaveGame } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { authoredMapFile } from '../../../../content/test/support/world-maps.js';
import { nationOf } from '../../../../sim/test/fixtures/buildings.js';
import { seatFlows } from '../../../src/game/match/seat-flows.js';
import {
  type SeatedPerson,
  type SeatTribeRows,
  seatTribeRemap,
  sessionMapScript,
} from '../../../src/game/match/seat-tribes.js';
import type { AuthoredWorldRows } from '../../../src/game/world/authored-houses.js';
import { buildMapWorldFromInputs } from '../../../src/game/world/map-world-inputs.js';
import { AUTHORED_ENTITIES, AUTHORED_ROWS, scriptEntities } from '../../support/authored-entities.js';
import { loweredScript } from '../../support/lowered-script.js';

/** A seat the lobby moved to another civilization takes its settlers, houses, roster row and script
 *  lines of its authored people along, and so does what the script hands it; another people,
 *  monsters, animals and other seats keep theirs. */

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;
const WERESNAKE = 5;
const WOLVES = 20;
const BARRACKS = 30;
const SHIP = 45;
const BUILDER = 7;
/** Ticks run on each side of the save before the two worlds are compared. */
const RESTORE_TICKS = 40;

const roster = loweredScript({
  players: [
    { player: 0, type: 'human', tribeId: VIKING, colorId: 0 },
    { player: 1, type: 'ai', tribeId: WERESNAKE, colorId: 1 },
    { player: 2, type: 'human', tribeId: FRANK, colorId: 2 },
  ],
});

const seat = (player: number, tribe?: number): SessionSeat => ({
  player,
  mode: 'human',
  color: player,
  ...(tribe === undefined ? {} : { tribe }),
});

/** The authored viking barracks pair, a viking ship, which only the viking set has, and the saracen
 *  barracks. */
const LOOKS = [
  ...(AUTHORED_ROWS.buildingLooks ?? []),
  { set: 'viking', typeId: SHIP, record: { tribeId: VIKING, editName: 'viking ship' }, stageLevels: [0] },
  {
    set: 'saracen',
    typeId: BARRACKS,
    record: { tribeId: SARACEN, editName: 'saracen barracks' },
    stageLevels: [0],
  },
];
const lookOf = (set: string, typeId: number): number =>
  LOOKS.findIndex((look) => look.set === set && look.typeId === typeId);
const VIKING_BARRACKS = lookOf('viking', BARRACKS);
const VIKING_SHIP = lookOf('viking', SHIP);
const SARACEN_BARRACKS = lookOf('saracen', BARRACKS);

/** The two nations and the set each builds from. */
const TRIBES = [
  { typeId: VIKING, id: 'viking', buildingSet: 'viking' },
  { typeId: SARACEN, id: 'saracen', buildingSet: 'saracen' },
];

const rows: AuthoredWorldRows & SeatTribeRows = {
  ...AUTHORED_ROWS,
  buildingBobs: [
    ...(AUTHORED_ROWS.buildingBobs ?? []),
    { editName: 'saracen barracks', level: 0, typeId: BARRACKS, tribeId: SARACEN },
    { editName: 'viking ship', level: 0, typeId: SHIP, tribeId: VIKING },
  ],
  buildings: [...(AUTHORED_ROWS.buildings ?? []), { typeId: SHIP, id: 'ship', kind: 'workplace' }],
  buildingSets: [...(AUTHORED_ROWS.buildingSets ?? []), { id: 'saracen', nation: SARACEN }],
  buildingLooks: LOOKS,
  tribes: TRIBES,
};

describe('seatTribeRemap', () => {
  // Seat 3 is a map-AI seat the script hands to seat 0 whole; seat 4 hands id 9 to seat 0.
  const staged = loweredScript({
    ...roster,
    missions: [
      {
        goals: [{ key: 'goal', values: ['True'] }],
        results: [
          { key: 'result', values: ['ChangePlayerPlayerId', '3', '0'] },
          { key: 'result', values: ['ChangeHumanPlayerId', '9', '0'] },
        ],
      },
    ],
  });
  const mapAi = (player: number): SessionSeat => ({ ...seat(player), mode: 'map-ai' });
  const remap = seatTribeRemap(
    seatFlows({ seats: [seat(0, SARACEN), seat(2), mapAi(3), mapAi(4)] }, staged),
    rows,
  );
  const own = { owner: 0 };
  const staging = { owner: 3 };
  const ofSeat: SeatedPerson = { membership: 'seat', hero: false };
  const pinned: SeatedPerson = { membership: 'pinned', hero: false };
  const hero: SeatedPerson = { membership: 'pinned', hero: true };

  it("moves the seat's authored people and leaves another people, monsters, animals and other seats", () => {
    expect(remap.tribe(0, VIKING)).toBe(SARACEN);
    expect(remap.tribe(0, FRANK)).toBe(FRANK);
    expect(remap.tribe(0, WERESNAKE)).toBe(WERESNAKE);
    expect(remap.tribe(0, WOLVES)).toBe(WOLVES);
    expect(remap.tribe(2, FRANK)).toBe(FRANK);
    expect(remap.tribe(undefined, VIKING)).toBe(VIKING);
    expect(remap.human(staging, ofSeat, VIKING)).toBe(SARACEN);
    expect(remap.human(staging, ofSeat, FRANK)).toBe(FRANK);
    expect(remap.human({ owner: 4, missionId: 9 }, ofSeat, VIKING)).toBe(SARACEN);
    expect(remap.human({ owner: 4, missionId: 8 }, ofSeat, VIKING)).toBe(VIKING);
    expect(remap.vehicle(staging, VIKING)).toBe(SARACEN);
  });

  it("moves a person of his seat's people with his seat, and one pinned to a people only by a handover", () => {
    expect(remap.human(own, ofSeat, VIKING)).toBe(SARACEN);
    expect(remap.human(own, pinned, VIKING)).toBe(VIKING);
    expect(remap.human(staging, pinned, VIKING)).toBe(SARACEN);
    expect(remap.human({ owner: 4, missionId: 9 }, pinned, VIKING)).toBe(SARACEN);
    expect(remap.human({ owner: 4, missionId: 9 }, pinned, FRANK)).toBe(FRANK);
  });

  it("keeps a hero in the map's own people", () => {
    expect(remap.human(own, hero, VIKING)).toBe(VIKING);
    expect(remap.human(staging, hero, VIKING)).toBe(VIKING);
  });

  it('seats the roster row of a seat handed whole', () => {
    const seated = sessionMapScript(
      { seats: [seat(0, SARACEN), seat(2), mapAi(3), mapAi(4)] },
      loweredScript({
        ...staged,
        players: [...staged.players, { player: 3, type: 'ai', tribeId: VIKING, colorId: 3 }],
      }),
      rows,
    );
    expect(seated.script?.players.map((p) => [p.player, p.tribeId])).toEqual([
      [0, SARACEN],
      [1, WERESNAKE],
      [2, FRANK],
      [3, SARACEN],
    ]);
  });

  it("keeps the look of a house only its own nation's set has, the seat's own or handed to it", () => {
    expect(remap.building(own, VIKING_BARRACKS)).toBe(SARACEN_BARRACKS);
    expect(remap.building(own, VIKING_SHIP)).toBe(VIKING_SHIP);
    expect(remap.building(staging, VIKING_SHIP)).toBe(VIKING_SHIP);
  });

  it('keeps a handed building type the chosen civilization stands on other footprint cells', () => {
    const cells = (shift: number) => [
      { dx: shift, dy: 0 },
      { dx: shift + 1, dy: 0 },
    ];
    const footprint = (shift: number) => ({
      blocked: cells(shift),
      familyBody: cells(shift),
      reserved: cells(shift),
      workArea: [],
    });
    const withSaracenShift = (shift: number) =>
      seatTribeRemap(seatFlows({ seats: [seat(0, SARACEN), seat(2), mapAi(3), mapAi(4)] }, staged), {
        ...rows,
        buildingLooks: LOOKS.map((look, index) =>
          index === SARACEN_BARRACKS
            ? { ...look, footprint: { ...footprint(shift), blocked: cells(shift).reverse() } }
            : { ...look, footprint: footprint(0) },
        ),
      });
    expect(withSaracenShift(0).building(staging, VIKING_BARRACKS)).toBe(SARACEN_BARRACKS);
    expect(withSaracenShift(1).building(staging, VIKING_BARRACKS)).toBe(VIKING_BARRACKS);
    expect(withSaracenShift(1).building(own, VIKING_BARRACKS)).toBe(SARACEN_BARRACKS);
  });
});

describe('a session with a changed seat', () => {
  const session = (seats: readonly SessionSeat[]): GameSession => ({
    world: { kind: 'map', mapId: 'fixture' },
    seed: 7,
    seats,
    localSeat: 0,
    rules: NO_RULE_OVERRIDES,
    speed: 1,
  });

  it("raises the seat's scripted creatures as its chosen civilization", () => {
    const createCreatures = {
      kind: 'createCreatures',
      priority: 0,
      condition: 0,
      job: BUILDER,
      x: 0,
      y: 0,
      missionId: 0,
      count: 1,
      once: true,
    };
    const script = loweredScript({
      ...roster,
      ai: [
        {
          player: 0,
          allDisabled: false,
          computerDisabled: false,
          disabledComputerModules: [],
          tasks: [{ ...createCreatures, tribe: VIKING }],
        },
        {
          player: 1,
          allDisabled: false,
          computerDisabled: false,
          disabledComputerModules: [],
          tasks: [{ ...createCreatures, tribe: WERESNAKE }],
        },
      ],
    });
    const seated = sessionMapScript(session([seat(0, SARACEN), seat(1, VIKING)]), script, rows);
    expect(
      seated.world.ai?.map((row) => row.tasks.map((task) => ('tribe' in task ? task.tribe : null))),
    ).toEqual([[SARACEN], [WERESNAKE]]);
  });

  it('raises the creatures of a seat handed in an area as the chosen civilization inside the area only', () => {
    const area = { x: 40, y: 40, range: 3 };
    const task = (x: number, y: number) => ({
      kind: 'createCreatures',
      priority: 0,
      condition: 0,
      tribe: VIKING,
      job: BUILDER,
      x,
      y,
      missionId: 0,
      count: 1,
      once: true,
    });
    const script = loweredScript({
      ...roster,
      players: [...roster.players, { player: 3, type: 'ai', tribeId: VIKING, colorId: 3 }],
      missions: [
        {
          goals: [{ key: 'goal', values: ['True'] }],
          results: [
            {
              key: 'result',
              values: ['ChangePlayerIdInArea', '3', '0', `${area.x}`, `${area.y}`, `${area.range}`],
            },
          ],
        },
      ],
      ai: [
        {
          player: 3,
          allDisabled: false,
          computerDisabled: false,
          disabledComputerModules: [],
          tasks: [task(area.x, area.y + area.range), task(area.x, area.y + area.range + 1)],
        },
      ],
    });
    const seated = sessionMapScript(
      session([seat(0, SARACEN), seat(2), { ...seat(3), mode: 'map-ai' }]),
      script,
      rows,
    );
    expect(seated.world.ai?.[0]?.tasks.map((t) => ('tribe' in t ? t.tribe : null))).toEqual([
      SARACEN,
      VIKING,
    ]);
  });

  it("builds the seat's authored settlers and houses as the chosen civilization, and restores them", () => {
    const { Building, Owner, Settler } = components;
    const inputs = {
      map: authoredMapFile(),
      ir: rows as ContentIr,
      script: roster,
      entities: scriptEntities(AUTHORED_ENTITIES),
      content: null,
      session: session([seat(0, SARACEN), seat(2)]),
      missions: null,
    };
    const { sim } = buildMapWorldFromInputs({ ...inputs, save: null });
    const seatZero = (entities: Iterable<Entity>) =>
      [...entities].filter((e) => sim.world.has(e, Owner) && sim.world.get(e, Owner).player === 0);
    expect(
      seatZero(sim.world.query(Building)).map((e) => nationOf(sim.content, sim.world.get(e, Building))),
    ).toEqual([SARACEN]);
    expect(seatZero(sim.world.query(Settler)).map((e) => sim.world.get(e, Settler).tribe)).toEqual([SARACEN]);

    sim.run(RESTORE_TICKS);
    const restored = buildMapWorldFromInputs({ ...inputs, save: exportSaveGame(sim) }).sim;
    sim.run(RESTORE_TICKS);
    restored.run(RESTORE_TICKS);
    expect(restored.hashState()).toBe(sim.hashState());
  });
});
