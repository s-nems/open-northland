import {
  MAP_ADDITIONS_FILE,
  MAP_ADDITIONS_VERSION,
  MAX_ROOM_FACTOR,
  MapModules,
  MISSION_BEHAVIOUR,
} from '@open-northland/data';
import { idNumber, lowerScript } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { convertMapFolder } from '../src/convert.js';
import { MapImportError } from '../src/errors.js';
import { mapIdFromFolderName } from '../src/folders.js';
import { treeOf } from './support/folder.js';
import { loweredScript, mapDat, plaintextMap, TABLES } from './support/maps.js';
import { testOpus } from './support/opus.js';

const NAME = 'Forteca Ragnarok';
const BASE_FOLDER = 'SPECJALNA- FORTECA';
/** The ids `plaintextMap` writes its name and description under. */
const NAME_STRING = 0;
const DESCRIPTION_STRING = 1;
const UNKNOWN_STRING = 99;
/** The largest string id a text id names. */
const MAX_TEXT_STRING = 999_999_999;
/** The roster seat `plaintextMap` gives the computer, and one it has none at. */
const AI_SEAT = 1;
const MISSING_SEAT = 5;
const ORE_YIELD = 3;
const GAME = 'northland';
const AUTHOR = 'Jozenkow';

const MODULES = {
  deathDrops: { version: 1, withheldSeats: [AI_SEAT] },
  gearSchedule: {
    version: 1,
    seats: [AI_SEAT],
    steps: [
      {
        atSeconds: 60,
        notice: { title: NAME_STRING, detail: DESCRIPTION_STRING },
        grants: [{ goods: ['wood'] }],
      },
    ],
  },
};
/** A defender the file adds: a named swordsman of the computer's, beyond orders and glowing as a hero. */
const PERSON = {
  seat: AI_SEAT,
  tribe: 'frank',
  job: 'soldier_sword_short',
  hx: 0,
  hy: 0,
  behaviour: MISSION_BEHAVIOUR.NOT_CONTROLLABLE | MISSION_BEHAVIOUR.GLOWS,
  hitpoints: 30_000,
  scalePct: 120,
  equipment: { misc: ['wood'] },
  name: DESCRIPTION_STRING,
};

function additions(over: Record<string, unknown> = {}) {
  return {
    version: MAP_ADDITIONS_VERSION,
    mode: { of: BASE_FOLDER, name: NAME_STRING, detail: DESCRIPTION_STRING },
    game: GAME,
    author: AUTHOR,
    roomDefaults: { oreYield: ORE_YIELD },
    modules: MODULES,
    ...over,
  };
}

function convert(file: unknown, files: Record<string, string | Uint8Array> = plaintextMap(NAME)) {
  return convertMapFolder(treeOf({ ...files, [MAP_ADDITIONS_FILE]: JSON.stringify(file) }), '', {
    tables: TABLES,
    opus: testOpus,
    provenance: 'mod',
  });
}

async function refusal(promise: Promise<unknown>): Promise<MapImportError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof MapImportError) return err;
    throw err;
  }
  throw new Error('expected a MapImportError');
}

describe('a map folder with opennorthland.json', () => {
  it('puts the modules into the script and the mode, game, author and room defaults into meta and the index', async () => {
    const map = await convert(additions());
    const of = mapIdFromFolderName(BASE_FOLDER);
    const mode = { of, title: { pol: NAME }, description: { pol: 'Opis' } };

    expect(loweredScript(map).modules).toEqual(MapModules.parse(MODULES));
    const { meta } = map.documents;
    expect(meta.listing).toMatchObject({ mode, roomDefaults: { oreYield: ORE_YIELD } });
    expect([meta.origin, meta.author]).toMatchObject([{ kind: 'original', game: GAME }, { name: AUTHOR }]);
    expect(map.index).toMatchObject({
      mode: { of, name: mode.title, detail: mode.description },
      game: GAME,
      author: AUTHOR,
      roomDefaults: { oreYield: ORE_YIELD },
    });
  });

  it('takes the room defaults the meta document holds, up to its largest factor', async () => {
    const map = await convert(additions({ roomDefaults: { oreYield: MAX_ROOM_FACTOR } }));

    expect(map.documents.meta.listing.roomDefaults).toEqual({ oreYield: MAX_ROOM_FACTOR });
  });

  it("keeps a mode without a base map as the name of the map's own rules", async () => {
    const map = await convert(additions({ mode: { name: NAME_STRING } }));

    expect(map.documents.meta.listing.mode).toEqual({ title: { pol: NAME } });
    expect(map.index.mode).toEqual({ name: { pol: NAME } });
  });

  it('places its people after the script’s own, a named one alone in a people group of a new number', async () => {
    const beast = { seat: AI_SEAT, tribe: 'dragon', job: 'soldier_unarmed', hx: 1, hy: 1 };
    const map = await convert(additions({ people: [beast, PERSON, { ...PERSON, name: undefined, hy: 1 }] }));
    const { units, groups } = map.scriptDocument;
    const { name, behaviour: _, tribe: __, job: ___, ...rest } = PERSON;
    // The file's behaviour mask is written as its traits' names, under `behavior`; a soldier of his
    // seat's people names no tribe, and his class is the weapon he holds.
    const placed = {
      ...rest,
      profession: 'soldier',
      equipment: { weapon: 'sword_short', misc: ['wood'] },
      behavior: ['uncontrollable', 'glows'],
    };
    const [monster, named, plain] = units.slice(-3);
    expect(monster).toMatchObject({ kind: 'monster', seat: AI_SEAT, species: 'dragon', hx: 1 });
    expect(named).toMatchObject({ kind: 'person', ...placed });
    expect(named).not.toHaveProperty('tribe');
    expect(plain).toMatchObject({ kind: 'person', ...placed, hy: 1 });
    expect(plain).not.toHaveProperty('group');
    // The source's placements count the file's people, so every one of them is a unit.
    expect(map.scriptReport.sourceUnits).toBe(units.length);
    const group = groups.find((row) => named?.kind === 'person' && row.id === named.group);
    expect(group).toMatchObject({ kind: 'people', name: `t${name}` });
    expect(map.documents.texts.texts[`t${name}`]).toEqual({ pol: 'Opis' });

    const { texts, meta } = map.documents;
    const lowered = lowerScript(map.scriptDocument, TABLES.lowering, {
      texts: texts.texts,
      subMaps: meta.subMaps.map((subMap) => subMap.id),
    });
    const number = group === undefined ? undefined : idNumber(group.id);
    expect(lowered.entities.humans.at(-2)).toMatchObject({ missionId: number, hitpoints: 30_000 });
    expect(lowered.script.humanNames).toContainEqual({ humanId: number, stringId: name });
  });

  it('fails the map on a file it cannot take', async () => {
    const unknownString = {
      ...MODULES,
      gearSchedule: {
        ...MODULES.gearSchedule,
        steps: [{ ...MODULES.gearSchedule.steps[0], notice: { title: UNKNOWN_STRING } }],
      },
    };
    const scriptless = { 'map.dat': mapDat(), 'text/pol/strings.ini': `[text]\nstring "${NAME}"\n` };
    const bad: [Promise<unknown>, string][] = [
      [convert(additions({ version: MAP_ADDITIONS_VERSION + 1 })), 'version'],
      [convert(additions({ mode: { of: BASE_FOLDER, name: UNKNOWN_STRING } })), `string ${UNKNOWN_STRING}`],
      [convert(additions({ modules: unknownString })), `string ${UNKNOWN_STRING}`],
      [
        convert(additions({ modules: { deathDrops: { version: 1, withheldSeats: [MISSING_SEAT] } } })),
        `seat ${MISSING_SEAT}`,
      ],
      [convert({ version: MAP_ADDITIONS_VERSION, modules: MODULES }, scriptless), 'script'],
      [convert(additions({ people: [{ ...PERSON, hx: 4000 }] })), 'people.0 at (4000, 0) lies off the map'],
      [convert(additions({ people: [{ ...PERSON, seat: MISSING_SEAT }] })), `seat ${MISSING_SEAT}`],
      [convert(additions({ people: [{ ...PERSON, job: 'pirate' }] })), 'people.0.job'],
      [
        convert(additions({ people: [{ ...PERSON, tribe: 'dragon', job: 'collector' }] })),
        'people.0: dragon has no collector',
      ],
      [
        convert(additions({ people: [{ ...PERSON, tribe: 'dragon', job: 'soldier_unarmed' }] })),
        'people.0.equipment',
      ],
      [convert(additions({ people: [{ ...PERSON, equipment: { armor: 'mail' } }] })), 'equipment.armor'],
      [convert(additions({ people: [{ ...PERSON, name: UNKNOWN_STRING }] })), `string ${UNKNOWN_STRING}`],
      [convert(additions({ mode: { of: '--', name: NAME_STRING } })), 'mode.of'],
      [convert(additions({ roomDefaults: { oreYield: MAX_ROOM_FACTOR + 1 } })), 'roomDefaults.oreYield'],
      [convert(additions({ people: [{ ...PERSON, name: MAX_TEXT_STRING + 1 }] })), 'people.0.name'],
      [
        convert(
          additions({
            objects: [{ hx: 0, hy: 0, from: null, to: { type: 'wall_01', level: 100, owner: 0 } }],
          }),
        ),
        'landscape objects',
      ],
    ];
    // Every conversion runs at once, so each gets its handler now, before any of them settles.
    const refused = bad.map(([promise, why]) => [refusal(promise), why] as const);
    for (const [pending, why] of refused) {
      const err = await pending;
      expect(err.kind).toBe('decode-failed');
      expect(err.message).toContain(MAP_ADDITIONS_FILE);
      expect(err.message).toContain(why);
    }
  });

  it('names a bounded part of what it refuses, however long the file', async () => {
    const LONG_KEY = 100_000;
    const MOST_ISSUES = 8;
    const MOST_ISSUE_CHARS = 200;
    const long = await refusal(convert({ ...additions(), roomDefaults: { ['k'.repeat(LONG_KEY)]: 1 } }));
    expect(long.message.length).toBeLessThan(MOST_ISSUE_CHARS * 2);
    const people = Array.from({ length: MOST_ISSUES + 2 }, () => ({ ...PERSON, seat: -1 }));
    const many = await refusal(convert(additions({ people })));
    expect(many.message.split('; ')).toHaveLength(MOST_ISSUES + 1);
    expect(many.message).toMatch(/; 2 more$/);
  });

  it('converts a folder without the file as before', async () => {
    const map = await convertMapFolder(treeOf(plaintextMap(NAME)), '', {
      opus: testOpus,
      tables: TABLES,
      provenance: 'mod',
    });
    expect(loweredScript(map).modules).toBeUndefined();
    expect(map.documents.meta.listing.mode).toBeUndefined();
    expect(map.index.mode).toBeUndefined();
  });
});
