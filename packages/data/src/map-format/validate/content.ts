import type { MapModulesContentNames, ModuleContentKind } from '../../map-modules/fit.js';
import { mapModuleSlugs } from '../../map-modules/fit.js';
import type { MapContentNames } from '../content-names.js';
import type { MapDocuments } from '../files.js';
import { type LineValue, storedIn } from '../lines.js';
import { ofNoPeople } from '../script.js';
import {
  type ContentNameKind,
  type FindingDocument,
  type FindingPath,
  Findings,
  type MapRefusal,
  refusal,
} from './findings.js';
import { forEachRuleLine } from './lines.js';
import type { ValidatedScope } from './scope.js';

/** The names of a data pack, ready to look a name up in. */
export interface ContentNameIndex extends MapModulesContentNames {
  readonly species: ReadonlySet<string>;
  readonly experienceTracks: ReadonlySet<string>;
  readonly palettes: ReadonlySet<string>;
  readonly landscape: ReadonlySet<string>;
  readonly patterns: ReadonlySet<string>;
  readonly transitions: ReadonlySet<string>;
  readonly materials: ReadonlySet<string>;
  /** The levels of each `[GfxHouse]` EditName. */
  readonly houses: ReadonlyMap<string, ReadonlySet<number>>;
}

export function contentNameIndex(names: MapContentNames): ContentNameIndex {
  return {
    tribes: new Set(names.tribes),
    species: new Set(names.species),
    jobs: new Set(names.jobs),
    goods: new Set(names.goods),
    vehicles: new Set(names.vehicles),
    buildings: new Set(names.buildings),
    experienceTracks: new Set(names.experienceTracks),
    palettes: new Set(names.palettes),
    landscape: new Set(names.landscape),
    patterns: new Set(names.patterns),
    transitions: new Set(names.transitions),
    materials: new Set(names.materials),
    houses: new Map(names.houses.map((house) => [house.name, new Set(house.levels)])),
  };
}

/** Where the index holds the names of each kind; a house is looked up with its level. */
const NAME_SETS = {
  tribe: 'tribes',
  species: 'species',
  job: 'jobs',
  good: 'goods',
  vehicle: 'vehicles',
  houseType: 'buildings',
  landscape: 'landscape',
  experienceTrack: 'experienceTracks',
  palette: 'palettes',
} as const satisfies Record<Exclude<ContentNameKind, 'house'>, keyof ContentNameIndex>;
type PlainKind = keyof typeof NAME_SETS;

const LINE_NAMES: Readonly<Partial<Record<LineValue, PlainKind>>> = {
  tribe: 'tribe',
  job: 'job',
  vehicleType: 'vehicle',
  good: 'good',
  houseType: 'houseType',
  landscape: 'landscape',
};
const MODULE_NAMES: Readonly<Record<ModuleContentKind, PlainKind>> = {
  jobs: 'job',
  tribes: 'tribe',
  buildings: 'houseType',
  goods: 'good',
  vehicles: 'vehicle',
};
const PERMISSION_NAMES = { job: 'job', house: 'houseType', good: 'good' } as const satisfies Record<
  string,
  PlainKind
>;
/** The field of a line that picks the building on a `house` field's chain. */
const HOUSE_LEVEL_FIELD = 'level';
/** `onHouseInRange` takes this in place of a house type. */
const ANY_HOUSE_TYPE = 'any';

/**
 * Stage 7: every content name the documents hold is one the running data pack has. Each missing name
 * is refused once, at the first place that holds it.
 */
export function contentNameRefusals(
  map: MapDocuments,
  scopes: readonly ValidatedScope[],
  index: ContentNameIndex,
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const checked = map.meta.checkedAgainst === undefined ? {} : { pack: map.meta.checkedAgainst.pack };
  const reported = new Set<string>();
  const once = (key: string): boolean => {
    if (reported.has(key)) return false;
    reported.add(key);
    return true;
  };

  for (const { subMap, documents } of scopes) {
    const { script, terrain } = documents;
    const at: FindingDocument = { document: 'script', subMap };
    const name = (path: FindingPath, kind: PlainKind, value: string | undefined) => {
      if (value === undefined || index[NAME_SETS[kind]].has(value) || !once(`${kind}\n${value}`)) return;
      refusals.push(refusal('contentNames.missing', at, path, { kind, name: value, ...checked }));
    };
    const house = (path: FindingPath, value: string, level: number) => {
      const levels = index.houses.get(value);
      if (levels === undefined) {
        if (once(`house\n${value}`)) {
          refusals.push(
            refusal('contentNames.missing', at, path, { kind: 'house', name: value, ...checked }),
          );
        }
      } else if (!levels.has(level) && once(`house\n${value}\n${level}`)) {
        refusals.push(
          refusal('contentNames.missingHouseLevel', at, path, { name: value, level, ...checked }),
        );
      }
    };

    for (const [objectType, value] of terrain.objects.types.entries()) {
      if (index.landscape.has(value) || !once(`landscape\n${value}`)) continue;
      refusals.push(
        refusal('contentNames.missing', { document: 'terrain', subMap }, ['objects', 'types', objectType], {
          kind: 'landscape',
          name: value,
          ...checked,
        }),
      );
    }
    for (const [row, seat] of script.seats.entries()) name(['seats', row, 'tribe'], 'tribe', seat.tribe);
    for (const [row, goal] of (script.goals ?? []).entries()) {
      if (goal.kind !== 'goods') continue;
      for (const [entry, { good }] of goal.goods.entries())
        name(['goals', row, 'goods', entry, 'good'], 'good', good);
    }
    for (const [row, group] of script.groups.entries()) {
      const path = ['groups', row];
      if (group.kind === 'people') {
        for (const [entry, palette] of (group.palettes ?? []).entries()) {
          name([...path, 'palettes', entry], 'palette', palette);
        }
      } else if (group.kind === 'buildings') {
        for (const [entry, trade] of (group.trades ?? []).entries()) {
          name([...path, 'trades', entry, 'give'], 'good', trade.give);
          name([...path, 'trades', entry, 'take'], 'good', trade.take);
        }
      }
    }
    for (const [row, unit] of script.units.entries()) {
      const path = ['units', row];
      if (unit.kind === 'building') house([...path, 'house'], unit.house, unit.level);
      // A man of no people holds no content name in his tribe and job.
      const noPeople = unit.kind === 'person' && ofNoPeople(unit.tribe, unit.job);
      if ((unit.kind === 'person' && !noPeople) || unit.kind === 'vehicle')
        name([...path, 'tribe'], 'tribe', unit.tribe);
      if (unit.kind === 'animal') name([...path, 'species'], 'species', unit.species);
      if (unit.kind === 'vehicle') name([...path, 'vehicle'], 'vehicle', unit.vehicle);
      if (unit.kind === 'building' || unit.kind === 'vehicle') {
        for (const [entry, { good }] of (unit.stock ?? []).entries()) {
          name([...path, 'stock', entry, 'good'], 'good', good);
        }
      }
      if (unit.kind !== 'person') continue;
      if (!noPeople) name([...path, 'job'], 'job', unit.job);
      name([...path, 'gathers'], 'good', unit.gathers);
      for (const [entry, { track }] of (unit.experience ?? []).entries()) {
        // A fight track is a number the content has no record for.
        if (typeof track === 'string')
          name([...path, 'experience', entry, 'track'], 'experienceTrack', track);
      }
    }
    for (const [row, paper] of script.start.papers.entries()) {
      name(['start', 'papers', row, 'house'], 'houseType', paper.house);
    }
    for (const [row, permission] of script.start.permissions.entries()) {
      const path = ['start', 'permissions', row];
      name([...path, 'tribe'], 'tribe', permission.tribe);
      name([...path, 'name'], PERMISSION_NAMES[permission.kind], permission.name);
    }
    forEachRuleLine(script, ({ path, line, fields }) => {
      for (const field of fields) {
        const value = storedIn(line, field.name);
        if (typeof value !== 'string') continue;
        const kind = LINE_NAMES[field.value];
        if (kind !== undefined) name([...path, field.name], kind, value);
        if (field.value !== 'house') continue;
        const level = storedIn(line, HOUSE_LEVEL_FIELD);
        if (typeof level === 'number') house([...path, field.name], value, level);
      }
    });
    for (const [seat, computer] of script.computer.entries()) {
      for (const [row, condition] of computer.conditions.entries()) {
        if (condition.kind === 'onHouseInRange' && condition.houseType !== ANY_HOUSE_TYPE) {
          name(['computer', seat, 'conditions', row, 'houseType'], 'houseType', condition.houseType);
        }
      }
      for (const [row, task] of computer.tasks.entries()) {
        if (task.kind !== 'createCreatures') continue;
        name(['computer', seat, 'tasks', row, 'tribe'], 'tribe', task.tribe);
        name(['computer', seat, 'tasks', row, 'job'], 'job', task.job);
      }
    }
    for (const { path, kind, slug } of mapModuleSlugs(script.modules)) {
      name(['modules', ...path], MODULE_NAMES[kind], slug);
    }
  }
  return refusals;
}
