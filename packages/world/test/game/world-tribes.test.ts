import type { TerrainEntities } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { AuthoredWorldRows } from '../../src/game/world/index.js';
import { worldTribes } from '../../src/game/world-tribes.js';
import { loweredScript } from '../support/lowered-script.js';

/**
 * The tribe set a world loads art for. Every civilization costs its own building and settler atlas pages,
 * so the sheet takes the seats' tribes plus the tribes of the authored entities rather than every tribe
 * the content describes.
 */

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;
const EGYPT = 7;
const WONDER = 53;

const rows: AuthoredWorldRows = {
  tribes: [
    { typeId: VIKING, id: 'viking' },
    { typeId: FRANK, id: 'frank' },
    { typeId: SARACEN, id: 'saracen' },
    { typeId: 5, id: 'weresnake' },
    { typeId: 6, id: 'werewolf' },
    { typeId: 20, id: 'wolves' },
  ],
  animals: [{ tribeType: 20, hitpointsAdult: 3000 }],
  species: [
    { typeId: 6, id: 'weresnake_bear', tribe: 5 },
    { typeId: 7, id: 'werewolf', tribe: 6 },
  ],
  buildings: [
    { typeId: 6, id: 'home' },
    { typeId: 40, id: 'tower' },
    { typeId: WONDER, id: 'wonder' },
  ],
  buildingSets: [{ id: 'viking', nation: VIKING }, { id: 'egypt', nation: EGYPT }, { id: 'wonders' }],
  buildingLooks: [
    { set: 'viking', typeId: 6, record: { tribeId: VIKING, editName: 'viking home' }, stageLevels: [0] },
    { set: 'egypt', typeId: 40, record: { tribeId: EGYPT, editName: 'Egypt Tower' }, stageLevels: [0] },
    // A wonder's record is a monster's, whose people no house of a set every nation shares brings.
    { set: 'wonders', typeId: WONDER, record: { tribeId: 5, editName: 'wonder pyramid' }, stageLevels: [0] },
  ],
};

const seats = (...tribeIds: number[]) => ({
  players: tribeIds.map((tribeId, player) => ({
    player,
    tribeId,
    colorId: player,
    type: 'human' as const,
  })),
});

function entities(over: Partial<TerrainEntities>): TerrainEntities {
  return { buildings: [], humans: [], animals: [], vehicles: [], guides: [], familyLinks: [], ...over };
}

describe('worldTribes', () => {
  it('collects the seats roster tribes in ascending order behind the base', () => {
    expect(worldTribes(seats(SARACEN, FRANK, SARACEN), undefined, rows)).toEqual([VIKING, FRANK, SARACEN]);
  });

  it("collects the tribes of the authored settlers and the nations of the houses' sets", () => {
    const map = entities({
      humans: [{ tribe: 'frank', role: 'civilian', player: 0, hx: 2, hy: 2 }],
      buildings: [
        { houseType: 'tower', set: 'egypt', stage: 0, player: 0, hx: 4, hy: 4 },
        { houseType: 'wonder', set: 'wonders', stage: 0, player: 0, hx: 8, hy: 8 },
      ],
    });
    expect(worldTribes(null, map, rows)).toEqual([VIKING, FRANK, EGYPT]);
  });

  it('ignores animal species, an unresolvable name and a building of no look, which draw through no civilization', () => {
    const map = entities({
      humans: [
        { tribe: 'wolves', role: 'civilian', player: 0, hx: 2, hy: 2 },
        { tribe: 'not a tribe', role: 'civilian', player: 0, hx: 3, hy: 3 },
      ],
      buildings: [{ houseType: 'tower', set: 'viking', stage: 0, player: 0, hx: 4, hy: 4 }],
    });
    expect(worldTribes(null, map, rows)).toEqual([VIKING]);
  });

  it('loads monster libraries for later mission waves even when no opening unit or seat has their tribe', () => {
    const script = loweredScript({
      players: seats(SARACEN).players,
      missions: [
        {
          active: false,
          results: [
            {
              key: 'result',
              values: ['SetHumanX', '0', 'weresnake', 'soldier_unarmed', '20', '20', '7', '0', '3'],
            },
            { key: 'result', values: ['sethuman', '1', '6', '31', '30', '20', '8', '0'] },
            { key: 'result', values: ['SetHuman', '1', 'wolves', 'civilian', '30', '20', '9', '0'] },
          ],
        },
      ],
    });
    expect(worldTribes(script, entities({}), rows)).toEqual([VIKING, SARACEN, 5, 6]);
  });

  it('loads a monster tribe for a shapeshift into a monster species', () => {
    const script = loweredScript({
      players: seats(SARACEN).players,
      missions: [
        {
          active: false,
          results: [
            {
              opcode: 'TurnHumansIntoAnimals',
              humanId: 1,
              tribe: { ref: 'name', name: 'werewolf' },
              monster: true,
            },
          ],
        },
      ],
    });
    expect(worldTribes(script, entities({}), rows)).toEqual([VIKING, SARACEN, 6]);
  });

  it('loads the tribe of a settler a map places, and of one its AI raises', () => {
    const DRAGON = 42;
    const dragonRows: AuthoredWorldRows = {
      ...rows,
      tribes: [...(rows.tribes ?? []), { typeId: DRAGON, id: 'dragon' }],
      jobs: [{ typeId: 31, id: 'soldier_unarmed' }],
    };
    const placed = entities({
      humans: [{ tribe: 'dragon', role: 'soldier_unarmed', player: 0, hx: 2, hy: 2 }],
    });
    expect(worldTribes(seats(SARACEN), placed, dragonRows)).toEqual([VIKING, SARACEN, DRAGON]);
    const raised = loweredScript({
      players: seats(SARACEN).players,
      ai: [
        {
          player: 0,
          allDisabled: false,
          computerDisabled: false,
          disabledComputerModules: [],
          tasks: [
            {
              kind: 'createCreatures',
              priority: 1,
              condition: 0,
              tribe: DRAGON,
              job: 31,
              x: 4,
              y: 4,
              missionId: 7,
              count: 1,
              once: true,
            },
          ],
        },
      ],
    });
    expect(worldTribes(raised, entities({}), dragonRows)).toEqual([VIKING, SARACEN, DRAGON]);
  });
});
