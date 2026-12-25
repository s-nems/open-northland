import { NO_PEOPLE_NAME } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { authoredMap } from '../../../../content/test/support/world-maps.js';
import { type AuthoredWorldRows, resolveAuthoredPlacements } from '../../../src/game/world/index.js';
import {
  AUTHORED_ENTITIES,
  AUTHORED_ROWS,
  BARRACKS,
  UNKNOWN_HOUSE,
  WILD_ANIMAL_PLAYER,
} from '../../support/authored-entities.js';

/** The pure authored-entity join: a decoded map's `map.cif` StaticObjects → sim placements. */

describe('resolveAuthoredPlacements', () => {
  it('keeps the first resolved house at an anchor without importing a duplicate owner or stock, and its condition, own pool and hold on its tier', () => {
    const first = { ...BARRACKS, player: 1, hx: 8, hy: 4, missionId: 70 };
    const { placements, skipped } = resolveAuthoredPlacements(
      {
        buildings: [
          { ...first, ...UNKNOWN_HOUSE },
          { ...first, goods: [{ name: 'wheat', count: 3 }] },
          { ...first, player: 2, missionId: 71, goods: [{ name: 'wheat', count: 99 }] },
          {
            ...first,
            player: 2,
            hx: 2,
            hy: 2,
            conditionPct: 40,
            hitpoints: 9000,
            noUpgrade: true,
            noStockLimit: true,
          },
        ],
        humans: [],
        animals: [],
      },
      AUTHORED_ROWS,
      authoredMap(),
    );
    expect(skipped).toBe(2);
    expect(placements).toEqual([
      {
        kind: 'building',
        look: 0,
        stage: 0,
        typeId: 30,
        tribe: 1,
        x: 8,
        y: 4,
        owner: 1,
        missionId: 70,
        goods: [{ good: 4, amount: 3 }],
      },
      {
        kind: 'building',
        look: 0,
        stage: 0,
        typeId: 30,
        tribe: 1,
        x: 2,
        y: 2,
        owner: 2,
        missionId: 70,
        conditionPct: 40,
        hitpoints: 9000,
        noUpgrade: true,
        noStockLimit: true,
      },
    ]);
  });

  it('resolves a building by its look and a person by name, passes half-cells verbatim, and stamps the 0-based players as owners', () => {
    const { placements, skipped, droppedGoods, skippedAnimals } = resolveAuthoredPlacements(
      AUTHORED_ENTITIES,
      AUTHORED_ROWS,
      authoredMap(),
    );
    expect(droppedGoods).toBe(1); // mystery_good
    expect(skippedAnimals).toBe(1); // the fixture deer: no animals lane in these rows
    expect(placements).toEqual([
      {
        kind: 'building',
        look: 0,
        stage: 0,
        typeId: 30,
        tribe: 1,
        x: 8,
        y: 4,
        owner: 0,
        goods: [
          { good: 4, amount: 15 },
          { good: 9, amount: 3 },
        ],
      },
      { kind: 'building', look: 1, stage: 0, typeId: 31, tribe: 1, x: 0, y: 0 }, // no owner: player out of range
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0 },
    ]);
    expect(skipped).toBe(3);
  });

  it('keeps the family links in source order and drops one naming a half-cell off the map', () => {
    const woman = { hx: 3, hy: 5 };
    const familyLinks = [
      { kind: 'marry' as const, woman, man: { hx: 7, hy: 5 } },
      { kind: 'marry' as const, woman, man: { hx: 40, hy: 5 } }, // the 12x12 lattice ends at 11
      { kind: 'childOfWoman' as const, child: { hx: 4, hy: 5 }, woman },
    ];
    const { familyLinks: kept, skipped } = resolveAuthoredPlacements(
      { buildings: [], humans: [], animals: [], familyLinks },
      AUTHORED_ROWS,
      authoredMap(),
    );
    expect(kept).toEqual([familyLinks[0], familyLinks[2]]);
    expect(skipped).toBe(1);
  });

  it('names the first human carrying a `setname` id, once, and leaves the rest of the group unnamed', () => {
    const entities = {
      buildings: [],
      humans: [
        { tribe: 'viking', role: 'builder', player: 0, hx: 3, hy: 5, missionId: 100 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 5, missionId: 100 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 7, hy: 5, missionId: 101 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 9, hy: 5 },
      ],
      animals: [],
    };
    const names = [
      { humanId: 100, stringId: 10 },
      { humanId: 100, stringId: 11 },
      { humanId: 101, stringId: 12 },
      { humanId: 102, stringId: 13 },
    ];
    const { placements } = resolveAuthoredPlacements(entities, AUTHORED_ROWS, authoredMap(), {
      humanNames: names,
    });
    expect(placements.map((p) => (p.kind === 'human' ? (p.nameStringId ?? null) : -1))).toEqual([
      10,
      null,
      12,
      null,
    ]);
  });

  it('dresses every human carrying a `setpalette` id in all its recipes, in file order', () => {
    const entities = {
      buildings: [],
      humans: [
        { tribe: 'viking', role: 'builder', player: 0, hx: 3, hy: 5, missionId: 100 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 5, missionId: 100 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 7, hy: 5, missionId: 101 },
        { tribe: 'viking', role: 'builder', player: 0, hx: 9, hy: 5 },
      ],
      animals: [],
    };
    const humanPalettes = [
      { humanId: 100, recipe: 'golden weapons' },
      { humanId: 102, recipe: 'ghost' },
      { humanId: 100, recipe: 'red hero shirt' },
    ];
    const { placements } = resolveAuthoredPlacements(entities, AUTHORED_ROWS, authoredMap(), {
      humanPalettes,
    });
    expect(placements.map((p) => (p.kind === 'human' ? (p.paletteRecipes ?? null) : -1))).toEqual([
      ['golden weapons', 'red hero shirt'],
      ['golden weapons', 'red hero shirt'],
      null,
      null,
    ]);
  });

  it('resolves the freehand role spellings the decoded maps really author via the normalized key', () => {
    // `Child_Male`-style casing, `coin maker`-style spacing and `hero_axe_???` suffixes all mean the
    // `jobtypes.ini` slug; an exact-string join dropped them (observed across content/maps/*.json).
    const freehandRows: AuthoredWorldRows = {
      ...AUTHORED_ROWS,
      jobs: [
        { typeId: 7, id: 'builder', name: 'builder' },
        { typeId: 14, id: 'coin_maker', name: 'coin_maker' },
        { typeId: 46, id: 'hero_axe', name: 'hero_axe' },
      ],
    };
    const freehandHumans = {
      buildings: [],
      humans: [
        { tribe: 'viking', role: 'BUILDER', player: 0, hx: 3, hy: 5 },
        { tribe: 'viking', role: 'coin maker', player: 0, hx: 5, hy: 5 },
        { tribe: 'viking', role: 'hero_axe_???', player: 0, hx: 7, hy: 5 },
      ],
      animals: [],
    };
    const { placements, skipped } = resolveAuthoredPlacements(freehandHumans, freehandRows, authoredMap());
    expect(placements.map((p) => (p.kind === 'human' ? p.jobType : -1))).toEqual([7, 14, 46]);
    expect(skipped).toBe(0);
  });

  it('joins setanimal species to animal tribes (id OR name, animals row required), one placement each', () => {
    const rows: AuthoredWorldRows = {
      ...AUTHORED_ROWS,
      tribes: [
        { typeId: 1, id: 'viking' }, // civilization - no animals row, never a species key
        { typeId: 10, id: 'cattle', name: 'cattle' },
        { typeId: 16, id: 'hares', name: 'hares' },
        { typeId: 18, id: 'evil_hares', name: 'evil hares' },
        { typeId: 12, id: 'deer', name: 'deer' }, // tribe row without an animals row
        { typeId: 35, id: 'butterflys', name: 'butterflys' }, // decorative swarm (hitpoints 0)
      ],
      animals: [
        { tribeType: 10, hitpointsAdult: 500 },
        { tribeType: 16, hitpointsAdult: 200 },
        { tribeType: 18, hitpointsAdult: 200 },
        { tribeType: 35, hitpointsAdult: 0 }, // the real butterflies: a swarm the sim never spawns
      ],
    };
    const entities = {
      buildings: [],
      humans: [{ tribe: 'viking', role: 'builder', player: 0, hx: 3, hy: 5 }],
      animals: [
        { species: 'hares', player: WILD_ANIMAL_PLAYER, hx: 1, hy: 1, behaviour: 9 }, // its flags word rides along
        { species: 'evil hares', player: WILD_ANIMAL_PLAYER, hx: 2, hy: 1, holdsPlace: true as const }, // joins via the display NAME (id is evil_hares)
        { species: 'cattle ', player: WILD_ANIMAL_PLAYER, hx: 3, hy: 1, behaviour: 0 }, // the trailing-space variant maps really author
        { species: 'deer', player: WILD_ANIMAL_PLAYER, hx: 4, hy: 1 }, // no animals row → the sim would drop it: skip + count
        { species: 'gryphons', player: WILD_ANIMAL_PLAYER, hx: 5, hy: 1 }, // unknown species → skip + count
        { species: 'hares', player: WILD_ANIMAL_PLAYER, hx: 99, hy: 1 }, // out of bounds → skip + count
        { species: 'butterflys', player: WILD_ANIMAL_PLAYER, hx: 6, hy: 1 }, // hitpoints-0 swarm → drawn, not simulated: no count
      ],
    };
    const { placements, skippedAnimals } = resolveAuthoredPlacements(entities, rows, authoredMap());
    expect(placements).toEqual([
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0 },
      { kind: 'animal', tribe: 16, x: 1, y: 1, flags: 9 },
      { kind: 'animal', tribe: 18, x: 2, y: 1, holdsPlace: true },
      { kind: 'animal', tribe: 10, x: 3, y: 1 },
    ]);
    expect(skippedAnimals).toBe(3);
  });

  it("resolves a gatherer's authored setproducedgood, dropping an unknown pick without its settler", () => {
    const gatherers = {
      buildings: [],
      humans: [
        { tribe: 'viking', role: 'builder', player: 0, hx: 3, hy: 5, producedGood: 'wheat' },
        // An unresolvable pick costs the pick, not the settler: it spawns gathering everything.
        { tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 5, producedGood: 'mystery_good' },
        { tribe: 'viking', role: 'builder', player: 0, hx: 7, hy: 5 },
      ],
      animals: [],
    };
    const { placements, skipped, droppedGoods, droppedPicks } = resolveAuthoredPlacements(
      gatherers,
      AUTHORED_ROWS,
      authoredMap(),
    );
    expect(placements.map((p) => (p.kind === 'human' ? p.gatherGood : -1))).toEqual([
      4,
      undefined,
      undefined,
    ]);
    expect(droppedPicks).toBe(1); // mystery_good - counted apart from a building's addgoods stock
    expect(droppedGoods).toBe(0);
    expect(skipped).toBe(0);
  });

  it("resolves an editor map's goods by slot and counts a good no row names, keeping its settler", () => {
    const equipped = {
      buildings: [],
      humans: [
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 5,
          equipment: { tool: 'stone', misc: ['mystery_good', 'wheat'] },
        },
        { tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 5, equipment: { boots: 'mystery_good' } },
        { tribe: 'viking', role: 'builder', player: 0, hx: 7, hy: 5 },
      ],
      animals: [],
    };
    const { placements, droppedGoods } = resolveAuthoredPlacements(equipped, AUTHORED_ROWS, authoredMap());
    expect(placements.map((p) => (p.kind === 'human' ? p.equipment : null))).toEqual([
      { tool: { goodType: 9 }, misc: [{ goodType: 4 }] },
      undefined,
      undefined,
    ]);
    expect(droppedGoods).toBe(2);
  });

  it('attaches by each attachtohouse role, a later row of a role in place of the one before', () => {
    const rows: AuthoredWorldRows = {
      ...AUTHORED_ROWS,
      buildings: [
        { typeId: 30, id: 'barracks', kind: 'workplace' },
        { typeId: 31, id: 'home', kind: 'home' },
      ],
    };
    const entities = {
      buildings: [
        { ...BARRACKS, player: 0, hx: 8, hy: 4 }, // workplace kind
        { ...BARRACKS, houseType: 'home', player: 0, hx: 2, hy: 2 }, // home kind
      ],
      humans: [
        // The corpus pair: role 1 names the home, role 2 the workplace.
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 5,
          attach: [
            { hx: 2, hy: 2, role: 1 },
            { hx: 8, hy: 4, role: 2 },
          ],
        },
        // The role decides, whatever the building: the sim refuses a building that cannot take it.
        // Its produced good goes with the post.
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 4,
          hy: 5,
          producedGood: 'wheat',
          attach: [{ hx: 2, hy: 2, role: 2 }],
        },
        // A stray role attaches nothing.
        { tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 5, attach: [{ hx: 8, hy: 4, role: 32 }] },
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 6,
          hy: 5,
          attach: [
            { hx: 2, hy: 2, role: 1 },
            { hx: 8, hy: 4, role: 1 },
          ],
        },
      ],
      animals: [],
    };
    const { placements, droppedAttachments } = resolveAuthoredPlacements(entities, rows, authoredMap());
    expect(placements.filter((p) => p.kind === 'human')).toEqual([
      {
        kind: 'human',
        jobType: 7,
        tribe: 1,
        x: 3,
        y: 5,
        owner: 0,
        home: { x: 2, y: 2 },
        workplace: { x: 8, y: 4 },
      },
      {
        kind: 'human',
        jobType: 7,
        tribe: 1,
        x: 4,
        y: 5,
        owner: 0,
        gatherGood: 4,
        workplace: { x: 2, y: 2, product: 4 },
      },
      { kind: 'human', jobType: 7, tribe: 1, x: 5, y: 5, owner: 0 },
      { kind: 'human', jobType: 7, tribe: 1, x: 6, y: 5, owner: 0, home: { x: 8, y: 4 } },
    ]);
    expect(droppedAttachments).toBe(0);
    // Every building precedes every human, which is what lets an attachment find a standing building as
    // its settler spawns. Reordering the resolver's loops would leave the whole corpus unattached.
    const kinds = placements.map((p) => p.kind);
    expect(kinds.lastIndexOf('building')).toBeLessThan(kinds.indexOf('human'));
  });

  it('reads a catalog name the map wrote in another case', () => {
    // Tribe and good names are `.ini` ids, and maps vary only their case (`Byzantine`, `Leather`,
    // the upper-case `logicdefines.inc` macro tails); the join folds case for both.
    const entities = {
      buildings: [{ ...BARRACKS, player: 0, hx: 8, hy: 4, goods: [{ name: 'WHEAT', count: 5 }] }],
      humans: [{ tribe: 'Viking', role: 'builder', player: 0, hx: 3, hy: 5 }],
      animals: [],
    };
    const { placements, droppedGoods } = resolveAuthoredPlacements(entities, AUTHORED_ROWS, authoredMap());
    expect(droppedGoods).toBe(0);
    expect(placements).toEqual([
      {
        kind: 'building',
        look: 0,
        stage: 0,
        typeId: 30,
        tribe: 1,
        x: 8,
        y: 4,
        owner: 0,
        goods: [{ good: 4, amount: 5 }],
      },
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0 },
    ]);
  });

  it('places a building only by the ids its look is written with, never by another case or a house name', () => {
    const at = (house: object, hx: number) => ({ ...BARRACKS, ...house, player: 0, hx, hy: 4 });
    const { placements, skipped } = resolveAuthoredPlacements(
      {
        buildings: [
          at({}, 2),
          at({ houseType: 'Barracks' }, 4),
          at({ houseType: 'viking barracks' }, 6),
          at({ set: 'Viking' }, 8),
          at({ variant: 'stone' }, 10),
          at({ stage: 1 }, 1),
        ],
        humans: [],
        animals: [],
      },
      AUTHORED_ROWS,
      authoredMap(),
    );
    expect(skipped).toBe(5);
    expect(placements).toEqual([
      { kind: 'building', look: 0, stage: 0, typeId: 30, tribe: 1, x: 2, y: 4, owner: 0 },
    ]);
  });

  it("stands a building at its look's stage, as the tribe of the look's house record", () => {
    const FRANK = 2;
    const WONDER = 60;
    const rows: AuthoredWorldRows = {
      buildings: [{ typeId: WONDER, id: 'wonder' }],
      buildingSets: [{ id: 'frank', nation: FRANK }],
      buildingLooks: [
        {
          set: 'frank',
          typeId: WONDER,
          variant: 'lighthouse',
          // A look another people's house record draws stands as that record's tribe.
          record: { tribeId: 1, editName: 'pharos' },
          stageLevels: [0, 3, 7],
        },
      ],
    };
    const wonder = { houseType: 'wonder', set: 'frank', variant: 'lighthouse', player: 0, hy: 4 };
    const { placements } = resolveAuthoredPlacements(
      {
        buildings: [0, 1, 2].map((stage) => ({ ...wonder, stage, hx: 2 + 2 * stage })),
        humans: [],
        animals: [],
      },
      rows,
      authoredMap(),
    );
    expect(
      placements.map((p) => (p.kind === 'building' ? [p.typeId, p.tribe, p.look, p.stage, p.x] : p.kind)),
    ).toEqual([
      [WONDER, 1, 0, 0, 2],
      [WONDER, 1, 0, 1, 4],
      [WONDER, 1, 0, 2, 6],
    ]);
  });

  it('carries the mission ids, the behaviour mask and the pin to a people through to the placements', () => {
    const entities = {
      buildings: [{ ...BARRACKS, player: 0, hx: 8, hy: 4, missionId: 1000 }],
      humans: [
        { tribe: 'viking', role: 'builder', player: 0, hx: 3, hy: 5, missionId: 200, behaviourFlags: 8 },
        // No id, no mask and no pin: a placement no mission addresses, of his seat's people.
        { tribe: 'viking', role: 'builder', player: 0, hx: 4, hy: 5 },
        { tribe: 'viking', role: 'builder', pinned: true as const, player: 0, hx: 5, hy: 5 },
      ],
      animals: [],
    };
    const { placements } = resolveAuthoredPlacements(entities, AUTHORED_ROWS, authoredMap());
    expect(placements).toEqual([
      { kind: 'building', look: 0, stage: 0, typeId: 30, tribe: 1, x: 8, y: 4, owner: 0, missionId: 1000 },
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0, missionId: 200, behaviourFlags: 8 },
      { kind: 'human', jobType: 7, tribe: 1, x: 4, y: 5, owner: 0 },
      { kind: 'human', jobType: 7, tribe: 1, pinned: true, x: 5, y: 5, owner: 0 },
    ]);
  });

  it('places a man of no people as an idle man of tribe 0, and still drops other unknown names', () => {
    const entities = {
      buildings: [],
      humans: [
        {
          tribe: NO_PEOPLE_NAME,
          role: NO_PEOPLE_NAME,
          player: 0,
          hx: 3,
          hy: 5,
          missionId: 7,
          behaviourFlags: 8315,
        },
        // Blank names are the importer's to read; the world build joins only stored names.
        { tribe: ' ', role: ' ', player: 0, hx: 2, hy: 5 },
        { tribe: NO_PEOPLE_NAME, role: 'carpenter', player: 0, hx: 6, hy: 5 },
        { tribe: 'civilian', role: '148', player: 0, hx: 4, hy: 5 },
        { tribe: 'viking', role: 'carpenter', player: 0, hx: 5, hy: 5 },
      ],
      animals: [],
    };
    const { placements, skipped } = resolveAuthoredPlacements(entities, AUTHORED_ROWS, authoredMap());
    expect(placements).toEqual([
      { kind: 'human', jobType: 0, tribe: 0, x: 3, y: 5, owner: 0, missionId: 7, behaviourFlags: 8315 },
    ]);
    expect(skipped).toBe(4);
  });

  it('drops an attachment whose anchor carries no placed building', () => {
    const entities = {
      // Unresolvable name → skipped, so nothing stands on (2,2) for the attachment to find.
      buildings: [{ ...UNKNOWN_HOUSE, player: 0, hx: 2, hy: 2 }],
      humans: [
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 5,
          attach: [
            { hx: 2, hy: 2, role: 1 }, // the skipped building
            { hx: 7, hy: 7, role: 2 }, // bare ground
          ],
        },
      ],
      animals: [],
    };
    const { placements, droppedAttachments } = resolveAuthoredPlacements(
      entities,
      AUTHORED_ROWS,
      authoredMap(),
    );
    // The settler still spawns; only its attachments are lost.
    expect(placements).toEqual([{ kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0 }]);
    expect(droppedAttachments).toBe(2);
  });

  it('places setvehicle rows for occupied seats with their cargo, and routes a crew seat by the placed anchor', () => {
    const rows: AuthoredWorldRows = {
      ...AUTHORED_ROWS,
      // The shipped table lists the ox-less cart (6) before the ox cart (2) under one name; the join
      // takes the lower id, the way the original's name lookup walks its type array.
      vehicles: [
        { typeId: 6, id: 'cart_no_ox', name: 'oxcart' },
        { typeId: 2, id: 'oxcart', name: 'oxcart' },
        { typeId: 1, id: 'handcart', name: 'handcart' },
      ],
    };
    const entities = {
      buildings: [],
      humans: [
        // Seated on the placed cart, outside; the second boards it.
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 5,
          boardVehicleAt: { hx: 8, hy: 4, inside: false },
        },
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 6,
          boardVehicleAt: { hx: 8, hy: 4, inside: true },
        },
        // Naming the dropped row's anchor: the seat is lost, the settler stays.
        {
          tribe: 'viking',
          role: 'builder',
          player: 0,
          hx: 3,
          hy: 7,
          boardVehicleAt: { hx: 2, hy: 2, inside: false },
        },
      ],
      animals: [],
      vehicles: [
        {
          tribe: 'viking',
          type: 'oxcart',
          player: 0,
          hx: 8,
          hy: 4,
          missionId: 92,
          goods: [
            { name: 'wheat', count: 10 },
            { name: 'mystery_good', count: 3 },
          ],
        },
        // An unoccupied seat: the row and its cargo are dropped (no wild bypass for a vehicle).
        { tribe: 'viking', type: 'handcart', player: 20, hx: 2, hy: 2, goods: [{ name: 'wheat', count: 1 }] },
        { tribe: 'viking', type: 'chariot', player: 0, hx: 4, hy: 4 }, // no such type
      ],
    };
    const { placements, skipped, droppedGoods, droppedAttachments } = resolveAuthoredPlacements(
      entities,
      rows,
      authoredMap(),
    );
    expect(placements).toEqual([
      {
        kind: 'vehicle',
        typeId: 2,
        tribe: 1,
        x: 8,
        y: 4,
        owner: 0,
        goods: [{ good: 4, amount: 10 }],
        missionId: 92,
      },
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 5, owner: 0, vehicle: { x: 8, y: 4, inside: false } },
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 6, owner: 0, vehicle: { x: 8, y: 4, inside: true } },
      { kind: 'human', jobType: 7, tribe: 1, x: 3, y: 7, owner: 0 },
    ]);
    expect(skipped).toBe(2);
    expect(droppedGoods).toBe(2);
    expect(droppedAttachments).toBe(1);
  });
});
