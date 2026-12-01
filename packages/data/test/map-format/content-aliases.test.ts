import { describe, expect, it } from 'vitest';
import {
  type ContentNameAliases,
  type ContentNameSpace,
  currentScript,
} from '../../src/map-format/content-aliases.js';
import type { MapContentNames } from '../../src/map-format/content-names.js';
import type { LoweringRows } from '../../src/map-format/lower/names.js';
import { lowerScript } from '../../src/map-format/lower/script.js';
import { FORMAT_STEPS } from '../../src/map-format/migrate/steps.js';
import { validateMap } from '../../src/map-format/validate/validate.js';
import { COMMITTED_MAP_NAMES, committedMap } from '../support/committed-map.js';

/** The pack's spelling now of each name the committed map holds. */
const now = (name: string): string => `${name} now`;

const PACK = COMMITTED_MAP_NAMES;
const SPACES: Readonly<Record<ContentNameSpace, readonly string[]>> = {
  tribes: PACK.tribes,
  jobs: PACK.jobs,
  goods: PACK.goods,
  vehicles: PACK.vehicles,
  buildings: PACK.buildings,
  houses: PACK.houses.map((house) => house.name),
  experienceTracks: PACK.experienceTracks,
  palettes: PACK.palettes,
  landscape: PACK.landscape,
  patterns: PACK.patterns,
  transitions: PACK.transitions,
};

/** Every name of the committed map's pack renamed, each old spelling to its spelling now. */
const ALIASES: ContentNameAliases = Object.fromEntries(
  Object.entries(SPACES).map(([space, names]) => [space, Object.fromEntries(names.map((n) => [n, now(n)]))]),
);

/** The committed map's pack after the rename; the ground materials are no names a map is checked by. */
const RENAMED: MapContentNames = {
  ...PACK,
  tribes: PACK.tribes.map(now),
  species: PACK.species.map(now),
  jobs: PACK.jobs.map(now),
  goods: PACK.goods.map(now),
  vehicles: PACK.vehicles.map(now),
  buildings: PACK.buildings.map(now),
  experienceTracks: PACK.experienceTracks.map(now),
  palettes: PACK.palettes.map(now),
  houses: PACK.houses.map((house) => ({ ...house, name: now(house.name) })),
  landscape: PACK.landscape.map(now),
  patterns: PACK.patterns.map(now),
  transitions: PACK.transitions.map(now),
  equipment: {
    goods: PACK.equipment.goods.map(({ good, slot }) => ({ good: now(good), slot })),
    holders: PACK.equipment.holders.map(({ job, goods }) => ({ job: now(job), goods: goods.map(now) })),
  },
  bodies: PACK.bodies.map(now),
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
    const renamed = validateMap(files, RENAMED, FORMAT_STEPS, ALIASES);
    expect(renamed.ok).toBe(true);
    expect(renamed.warnings).toEqual(original.warnings);
    const unaliased = validateMap(files, RENAMED);
    expect(unaliased.ok ? 'ok' : unaliased.stage).toBe('contentNames');
  });

  it('lower the old spellings to the records the new ones name, spelled as they are now', () => {
    if (original.map === null) throw new Error('the committed map does not parse');
    const { main, meta } = original.map;
    const rows = (pack: MapContentNames): LoweringRows => ({
      tribes: pack.tribes.map((id, at) => ({ typeId: at + 1, id })),
      animals: pack.tribes.flatMap((id, at) =>
        pack.species.includes(id) ? [{ tribeType: at + 1, hitpointsAdult: 1 }] : [],
      ),
      jobs: pack.jobs.map((id, at) => ({ typeId: at + 1, id })),
      goods: pack.goods.map((id, at) => ({ typeId: at + 1, id })),
      vehicles: pack.vehicles.map((id, at) => ({ typeId: at + 1, id })),
      buildings: pack.buildings.map((id, at) => ({ typeId: at + 1, id })),
      jobExperience: pack.experienceTracks.map((id, at) => ({ typeId: at + 1, id })),
    });
    const surroundings = { texts: main.texts.texts, subMaps: meta.subMaps.map((subMap) => subMap.id) };
    expect(lowerScript(main.script, rows(RENAMED), surroundings, ALIASES)).toEqual(
      renamedStrings(lowerScript(main.script, rows(PACK), surroundings)),
    );
  });

  it('leave a script that names nothing renamed as it is', () => {
    if (original.map === null) throw new Error('the committed map does not parse');
    const { script } = original.map.main;
    expect(currentScript(script, { goods: { flintstone: 'flint' } })).toBe(script);
  });
});
