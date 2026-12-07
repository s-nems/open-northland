import {
  ANIMAL_AGE_JOBS,
  CIVILIAN_JOBS,
  type ContentNameAliases,
  type ContentNameSpace,
  HERO_JOBS,
  peopleTable,
  UNARMED_SOLDIER_JOB,
} from '@open-northland/data';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { currentScript, currentTerrain } from '../../src/content/aliases.js';
import type { MapContentNames } from '../../src/content/names.js';
import type { LoweringRows } from '../../src/lower/names.js';
import { lowerScript } from '../../src/lower/script.js';
import { type DecodedTerrain, overlayValue, transitionRef } from '../../src/terrain/decoded.js';
import { mapStageRefusals, validateMap } from '../../src/validate/validate.js';
import { buildingRows } from '../support/building-rows.js';
import {
  COMMITTED_MAP_NAMES,
  COMMITTED_PEOPLE_ROWS,
  COMMITTED_SHARED_SETS,
  committedMap,
} from '../support/committed-map.js';

/** The pack's spelling now of each name the committed map holds. */
const now = (name: string): string => `${name} now`;

const PACK = COMMITTED_MAP_NAMES;
/** The jobs the format names a civilian, a soldier, a hero and an animal's age by: no map names one,
 *  so none is renamed by an alias. */
const FORMAT_JOBS: ReadonlySet<string> = new Set([
  ...CIVILIAN_JOBS.map((row) => row.job),
  ...HERO_JOBS.map((row) => row.job),
  ...Object.values(ANIMAL_AGE_JOBS),
  UNARMED_SOLDIER_JOB,
]);
const jobNow = (job: string): string => (FORMAT_JOBS.has(job) ? job : now(job));
const SPACES: Readonly<Record<ContentNameSpace, readonly string[]>> = {
  tribes: PACK.tribes,
  monsters: PACK.monsters,
  jobs: PACK.jobs.filter((job) => !FORMAT_JOBS.has(job)),
  goods: PACK.goods,
  vehicles: PACK.vehicles,
  buildings: PACK.buildings,
  experienceTracks: PACK.experienceTracks,
  palettes: PACK.palettes,
  landscape: PACK.landscape,
  patterns: PACK.patterns,
  transitions: PACK.transitions,
  materials: PACK.materials,
};

/** Every name of the committed map's pack renamed, each old spelling to its spelling now. */
const ALIASES: ContentNameAliases = Object.fromEntries(
  Object.entries(SPACES).map(([space, names]) => [space, Object.fromEntries(names.map((n) => [n, now(n)]))]),
);

/** The rows the pack's people are read from, before the rename or after it. */
const peopleRows = (renamed: boolean) => {
  const spelled =
    (rename: (name: string) => string) =>
    <Row extends { readonly id: string }>(row: Row): Row =>
      renamed ? { ...row, id: rename(row.id) } : row;
  const { tribes, jobs, goods, vehicles } = COMMITTED_PEOPLE_ROWS;
  return {
    ...COMMITTED_PEOPLE_ROWS,
    // A monster tribe's forms name their species, which the rename spells anew too.
    tribes: tribes.map(spelled(now)).map((tribe) =>
      renamed && 'monster' in tribe
        ? {
            ...tribe,
            monster: {
              forms: tribe.monster.forms.map((form) => ({ ...form, species: now(form.species) })),
            },
          }
        : tribe,
    ),
    jobs: jobs.map(spelled(jobNow)),
    goods: goods.map(spelled(now)),
    vehicles: vehicles.map(spelled(now)),
  };
};

/** The committed map's pack after the rename, which keeps every old name as an alias. */
const RENAMED: MapContentNames = {
  ...PACK,
  tribes: PACK.tribes.map(now),
  species: PACK.species.map(now),
  monsters: PACK.monsters.map(now),
  jobs: PACK.jobs.map(jobNow),
  people: peopleTable(peopleRows(true)),
  goods: PACK.goods.map(now),
  vehicles: PACK.vehicles.map(now),
  buildings: PACK.buildings.map(now),
  experienceTracks: PACK.experienceTracks.map(now),
  palettes: PACK.palettes.map(now),
  buildingLooks: PACK.buildingLooks.map((look) => ({ ...look, houseType: now(look.houseType) })),
  landscape: PACK.landscape.map(now),
  chests: PACK.chests.map(now),
  patterns: PACK.patterns.map(now),
  transitions: PACK.transitions.map(now),
  equipment: {
    goods: PACK.equipment.goods.map(({ good, slot }) => ({ good: now(good), slot })),
    holders: PACK.equipment.holders.map(({ job, goods }) => ({ job: jobNow(job), goods: goods.map(now) })),
  },
  materials: PACK.materials.map(now),
  bodies: PACK.bodies.map(jobNow),
  aliases: ALIASES,
};

/** `value` with every string that is a name of the pack spelled as it is now; a lowered script holds
 *  no other string equal to one. */
function renamedStrings(value: unknown): unknown {
  const names = new Set(Object.values(SPACES).flat());
  const rename = (at: unknown): unknown => {
    if (typeof at === 'string') return names.has(at) ? now(at) : at;
    if (Array.isArray(at)) return at.map(rename);
    if (typeof at === 'object' && at !== null)
      return Object.fromEntries(Object.entries(at).map(([key, entry]) => [key, rename(entry)]));
    return at;
  };
  return rename(value);
}

describe('content name aliases', () => {
  const { files } = committedMap();
  const original = validateMap(files, PACK);

  it('let a map naming the old spellings pass every stage the new ones pass, with the same warnings', () => {
    const renamed = validateMap(files, RENAMED);
    expect(renamed.ok).toBe(true);
    expect(renamed.warnings).toEqual(original.warnings);
    const unaliased = validateMap(files, { ...RENAMED, aliases: {} });
    expect(unaliased.ok ? 'ok' : unaliased.stage).toBe('contentNames');
  });

  it('hand every reader the documents spelled as the pack spells them now', () => {
    const renamed = validateMap(files, RENAMED).map;
    if (original.map === null || renamed === null) throw new Error('the committed map does not parse');
    const { script, terrain } = renamed.main;
    expect(script).toEqual(currentScript(original.map.main.script, ALIASES));
    expect(script.seats.map((seat) => seat.tribe)).toEqual(
      original.map.main.script.seats.map((seat) => now(seat.tribe)),
    );
    expect([terrain.materials.names, terrain.ground.names]).toEqual([
      original.map.main.terrain.materials.names.map(now),
      original.map.main.terrain.ground.names.map(now),
    ]);
    // Checked against the renamed pack with no alias, the documents hold no old name.
    expect(mapStageRefusals(renamed, null, { ...RENAMED, aliases: {} })).toEqual([]);
  });

  it('lower the old spellings to the records the new ones name, spelled as they are now', () => {
    if (original.map === null) throw new Error('the committed map does not parse');
    const { main, meta } = original.map;
    const rows = (pack: MapContentNames): LoweringRows => ({
      ...peopleRows(pack === RENAMED),
      animals: COMMITTED_PEOPLE_ROWS.animals.map((animal) => ({ ...animal, hitpointsAdult: 1 })),
      ...buildingRows(pack, COMMITTED_SHARED_SETS),
      jobExperience: pack.experienceTracks.map((id, at) => ({ typeId: at + 1, id })),
    });
    const surroundings = { texts: main.texts.texts, subMaps: meta.subMaps.map((subMap) => subMap.id) };
    expect(lowerScript(main.script, rows(RENAMED), surroundings, ALIASES)).toEqual(
      renamedStrings(lowerScript(main.script, rows(PACK), surroundings)),
    );
  });

  it('keep a name a terrain dictionary holds in both spellings once, and point its lanes at it', () => {
    if (original.map === null) throw new Error('the committed map does not parse');
    const stored = original.map.main.terrain;
    const old = (name: string) => `${name} before`;
    const twice = (names: readonly string[]) => [...names, old(names[0] ?? '')];
    const first = (names: readonly string[]) => names.length;
    const overlay = [...stored.transitions.layers[0].a].findIndex((value) => value !== 0);
    const pair = transitionRef(stored.transitions.layers[0].a[overlay] ?? 0)?.pair ?? 0;
    const both: DecodedTerrain = {
      ...stored,
      materials: {
        names: twice(stored.materials.names),
        cells: patched(stored.materials.cells, first(stored.materials.names)),
      },
      ground: {
        ...stored.ground,
        names: twice(stored.ground.names),
        a: patched(stored.ground.a, first(stored.ground.names)),
      },
      transitions: {
        names: twice(stored.transitions.names),
        layers: [
          {
            ...stored.transitions.layers[0],
            a: patched(
              stored.transitions.layers[0].a,
              overlayValue(first(stored.transitions.names), pair),
              overlay,
            ),
          },
          stored.transitions.layers[1],
        ],
      },
      objects: {
        ...stored.objects,
        names: twice(stored.objects.names),
        types: patched(stored.objects.types, first(stored.objects.names)),
      },
    };
    const aliases: ContentNameAliases = {
      materials: { [old(stored.materials.names[0] ?? '')]: stored.materials.names[0] ?? '' },
      patterns: { [old(stored.ground.names[0] ?? '')]: stored.ground.names[0] ?? '' },
      transitions: { [old(stored.transitions.names[0] ?? '')]: stored.transitions.names[0] ?? '' },
      landscape: { [old(stored.objects.names[0] ?? '')]: stored.objects.names[0] ?? '' },
    };
    const merged = currentTerrain(both, aliases);
    expect([
      merged.materials.names,
      merged.ground.names,
      merged.transitions.names,
      merged.objects.names,
    ]).toEqual([stored.materials.names, stored.ground.names, stored.transitions.names, stored.objects.names]);
    // Every lane names, cell by cell, what it named before, spelled as the pack spells it now.
    const spelledNow = JSON.parse(JSON.stringify(namesAt(both)).replaceAll(old(''), ''));
    expect(namesAt(merged)).toEqual(spelledNow);
  });

  it('leave a script that names nothing renamed as it is', () => {
    if (original.map === null) throw new Error('the committed map does not parse');
    const { script } = original.map.main;
    expect(currentScript(script, { goods: { flintstone: 'flint' } })).toBe(script);
  });
});

/** `lane` with the entry at `at` set to `value`. */
function patched(lane: Uint16Array, value: number, at = 0): Uint16Array {
  const copy = Uint16Array.from(lane);
  copy[at] = value;
  return copy;
}

/** The name each lane of `terrain` holds at each place, an overlay with its pair. */
function namesAt(terrain: DecodedTerrain) {
  const of = (names: readonly string[], lane: Uint16Array) => [...lane].map((at) => names[at]);
  const overlays = (lane: Uint16Array) =>
    [...lane].map((value) => {
      const ref = transitionRef(value);
      return ref === undefined ? null : `${terrain.transitions.names[ref.record]} ${ref.pair}`;
    });
  const [over, under] = terrain.transitions.layers;
  return {
    materials: of(terrain.materials.names, terrain.materials.cells),
    ground: [of(terrain.ground.names, terrain.ground.a), of(terrain.ground.names, terrain.ground.b)],
    transitions: [overlays(over.a), overlays(over.b), overlays(under.a), overlays(under.b)],
    objects: of(terrain.objects.names, terrain.objects.types),
  };
}

describe('the name spaces a map names content in', () => {
  it('are the renamable lists of the names view', () => {
    // The chests are landscape names, renamed as those.
    type Renamable = Exclude<
      keyof MapContentNames,
      'species' | 'people' | 'equipment' | 'bodies' | 'aliases' | 'chests' | 'buildingSets' | 'buildingLooks'
    >;
    expectTypeOf<ContentNameSpace>().toEqualTypeOf<Renamable>();
  });
});
