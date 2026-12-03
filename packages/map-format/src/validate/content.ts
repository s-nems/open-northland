import type { EquipCategory, MapModulesContentNames, ModuleContentKind } from '@open-northland/data';
import { HALF_CELLS_PER_CELL, PERSON_EQUIPMENT_SLOTS, type PersonEquipment } from '@open-northland/data';
import type { MapContentNames } from '../content/names.js';
import type { MapDocuments } from '../files.js';
import { moduleSlugs } from '../modules/fit.js';
import { ENGINE_TRACKS, PERSON_BODY_FIELDS, type Person, type ScriptDocument } from '../script/document.js';
import { type LineValue, storedIn } from '../script/lines.js';
import { type DecodedTerrain, objectIndexAt } from '../terrain/decoded.js';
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
  /** The landscape names a closed chest stands as. */
  readonly chests: ReadonlySet<string>;
  readonly patterns: ReadonlySet<string>;
  readonly transitions: ReadonlySet<string>;
  readonly materials: ReadonlySet<string>;
  /** The levels of each `[GfxHouse]` EditName. */
  readonly houses: ReadonlyMap<string, ReadonlySet<number>>;
  /** The slot each equippable good fills. */
  readonly equipSlots: ReadonlyMap<string, EquipCategory>;
  /** The goods a person of each job may hold from the start. */
  readonly holders: ReadonlyMap<string, ReadonlySet<string>>;
  /** The jobs whose person may take a body of his own. */
  readonly bodies: ReadonlySet<string>;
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
    chests: new Set(names.chests),
    patterns: new Set(names.patterns),
    transitions: new Set(names.transitions),
    materials: new Set(names.materials),
    houses: new Map(names.houses.map((house) => [house.name, new Set(house.levels)])),
    equipSlots: new Map(names.equipment.goods.map(({ good, slot }) => [good, slot])),
    holders: new Map(names.equipment.holders.map(({ job, goods }) => [job, new Set(goods)])),
    bodies: new Set(names.bodies),
  };
}

/** Each good of a person's equipment with the slot it stands in and its path under the unit. */
function heldGoods(equipment: PersonEquipment): { slot: EquipCategory; good: string; path: FindingPath }[] {
  const held: { slot: EquipCategory; good: string; path: FindingPath }[] = [];
  for (const slot of PERSON_EQUIPMENT_SLOTS) {
    const good = equipment[slot];
    if (good !== undefined) held.push({ slot, good, path: ['equipment', slot] });
  }
  for (const [place, good] of (equipment.misc ?? []).entries())
    held.push({ slot: 'misc', good, path: ['equipment', 'misc', place] });
  return held;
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
  pattern: 'patterns',
  experienceTrack: 'experienceTracks',
  palette: 'palettes',
} as const satisfies Record<Exclude<ContentNameKind, 'house'>, keyof ContentNameIndex>;
type PlainKind = keyof typeof NAME_SETS;

/** The entries of a terrain dictionary that one of `lanes` indexes, each with its place: a name no
 *  lane draws or places plays no part in the map. */
function indexedNames(
  names: readonly string[],
  ...lanes: readonly ArrayLike<number>[]
): (readonly [number, string])[] {
  const used = new Uint8Array(names.length);
  for (const lane of lanes) for (let i = 0; i < lane.length; i++) used[lane[i] ?? 0] = 1;
  return names.flatMap((name, at) => (used[at] === 1 ? [[at, name] as const] : []));
}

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
/** The field of a line that picks the building on a `house` field's chain. */
const HOUSE_LEVEL_FIELD = 'level';
/** The line that gives people a good, which must be one a slot takes. */
const EQUIPPING = { kind: 'equipPeople', field: 'good' } as const;
/** The field of the graphic a line lays: a closed chest's on the line that names its contents, any
 *  other graphic's on the line that lays objects. */
const LAID_OBJECT = 'object';

/**
 * A placed person's own goods and body, at `path`: each good the pack has fills its slot and is one
 * his job may hold, and his hit points and size are a grown person's. A good the pack lacks is refused
 * by its name, not here.
 */
function ownFieldRefusals(
  unit: Person,
  path: FindingPath,
  at: FindingDocument,
  index: ContentNameIndex,
  refusals: Findings<MapRefusal>,
): void {
  // A man of no people has no trade: he holds nothing a trade may hold, and he is a grown man.
  const job = unit.noPeople === true ? '' : unit.job;
  for (const held of heldGoods(unit.equipment ?? {})) {
    if (!index.goods.has(held.good)) continue;
    const where = [...path, ...held.path];
    const fits = index.equipSlots.get(held.good) === held.slot;
    if (!fits || index.holders.get(job)?.has(held.good) !== true)
      refusals.push(refusal('contentNames.unfitEquipment', at, where, { job, good: held.good }));
  }
  // A job the pack lacks is refused by its name already.
  const keepsStage = index.jobs.has(job) && !index.bodies.has(job);
  for (const field of PERSON_BODY_FIELDS) {
    if (keepsStage && unit[field] !== undefined)
      refusals.push(refusal('contentNames.unfitBody', at, [...path, field], { job }));
  }
}

/**
 * The chests of `terrain` against the pack's chest graphics: contents named for an object that is no
 * chest, and a chest whose contents are not named. A name the pack lacks is refused as a name.
 */
function chestRefusals(
  { width, objects }: DecodedTerrain,
  at: FindingDocument,
  index: ContentNameIndex,
  refusals: Findings<MapRefusal>,
): void {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const named = new Set<number>();
  for (const [row, { hx, hy }] of objects.chests.entries()) {
    const node = hy * nodeWidth + hx;
    named.add(node);
    const name = objects.names[objects.types[objectIndexAt(objects.nodes, node)] ?? -1];
    if (name !== undefined && index.landscape.has(name) && !index.chests.has(name))
      refusals.push(refusal('contentNames.notChest', at, ['objects', 'chests', row], { name }));
  }
  const chestTypes = objects.names.map((name) => index.chests.has(name));
  for (let i = 0; i < objects.nodes.length; i++) {
    const type = objects.types[i] ?? 0;
    const name = objects.names[type];
    if (name === undefined || chestTypes[type] !== true || named.has(objects.nodes[i] ?? 0)) continue;
    refusals.push(refusal('contentNames.chestWithoutContents', at, ['objects', 'nodes', i], { name }));
  }
}

/**
 * Stage 7 of a converted original, whose conversion already left out every line naming content the
 * pack lacks and named the contents of every chest whose number the chest table has:
 * the goods and the body its converter gives a placed person (a folder's `opennorthland.json`
 * `people`), checked as on any map, so no unchecked good reaches a slot and no child a body of his own.
 */
export function ownFieldContentRefusals(
  scopes: readonly ValidatedScope[],
  index: ContentNameIndex,
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const { subMap, documents } of scopes) {
    const at: FindingDocument = { document: 'script', subMap };
    for (const [row, unit] of documents.script.units.entries()) {
      if (unit.kind !== 'person') continue;
      const path = ['units', row];
      for (const held of heldGoods(unit.equipment ?? {})) {
        if (!index.goods.has(held.good))
          refusals.push(
            refusal('contentNames.missing', at, [...path, ...held.path], { kind: 'good', name: held.good }),
          );
      }
      ownFieldRefusals(unit, path, at, index, refusals);
    }
  }
  return refusals;
}

/** One content name a script document holds, where it stands, and for a house the level that picks
 *  the building on its chain, when the line holding it gives one. */
export interface ScriptName {
  readonly kind: ContentNameKind;
  readonly name: string;
  readonly path: FindingPath;
  readonly level?: number;
}

/** Every content name `script` holds, in document order; an engine-owned experience track and a
 *  house type of `any` are no names. */
export function forEachScriptName(script: ScriptDocument, visit: (name: ScriptName) => void): void {
  const name = (path: FindingPath, kind: Exclude<ContentNameKind, 'house'>, value: string | undefined) => {
    if (value !== undefined) visit({ kind, name: value, path });
  };
  for (const [row, seat] of script.seats.entries()) name(['seats', row, 'tribe'], 'tribe', seat.tribe);
  for (const [row, victory] of script.victory.entries()) {
    if (victory.kind !== 'goods') continue;
    for (const [entry, { good }] of victory.goods.entries())
      name(['victory', row, 'goods', entry, 'good'], 'good', good);
  }
  for (const [row, group] of script.groups.entries()) {
    const path = ['groups', row];
    if (group.kind === 'people') {
      for (const [entry, palette] of (group.palettes ?? []).entries()) {
        name([...path, 'palettes', entry], 'palette', palette);
      }
    } else if (group.kind === 'buildings') {
      for (const [entry, trade] of (group.trades ?? []).entries()) {
        name([...path, 'trades', entry, 'give', 'good'], 'good', trade.give.good);
        name([...path, 'trades', entry, 'take', 'good'], 'good', trade.take.good);
      }
    }
  }
  for (const [row, unit] of script.units.entries()) {
    const path = ['units', row];
    if (unit.kind === 'building')
      visit({ kind: 'house', name: unit.house, path: [...path, 'house'], level: unit.level });
    if (unit.kind === 'person' || unit.kind === 'vehicle') name([...path, 'tribe'], 'tribe', unit.tribe);
    if (unit.kind === 'animal') name([...path, 'species'], 'species', unit.species);
    if (unit.kind === 'vehicle') name([...path, 'vehicleType'], 'vehicle', unit.vehicleType);
    if (unit.kind === 'building' || unit.kind === 'vehicle') {
      for (const [entry, { good }] of (unit.stock ?? []).entries()) {
        name([...path, 'stock', entry, 'good'], 'good', good);
      }
    }
    if (unit.kind !== 'person') continue;
    name([...path, 'job'], 'job', unit.job);
    name([...path, 'gathers'], 'good', unit.gathers);
    for (const held of heldGoods(unit.equipment ?? {})) name([...path, ...held.path], 'good', held.good);
    for (const [entry, { track }] of (unit.experience ?? []).entries()) {
      if (!ENGINE_TRACKS.has(track)) name([...path, 'experience', entry, 'track'], 'experienceTrack', track);
    }
  }
  for (const [row, paper] of script.start.papers.entries()) {
    const path = ['start', 'papers', row];
    if ('houseType' in paper) name([...path, 'houseType'], 'houseType', paper.houseType);
    if ('job' in paper) name([...path, 'job'], 'job', paper.job);
    if ('good' in paper) name([...path, 'good'], 'good', paper.good);
  }
  for (const [row, ban] of script.start.bans.entries()) {
    const path = ['start', 'bans', row];
    name([...path, 'tribe'], 'tribe', ban.tribe);
    if (ban.kind === 'job') name([...path, 'job'], 'job', ban.job);
    else if (ban.kind === 'houseType') name([...path, 'houseType'], 'houseType', ban.houseType);
    else name([...path, 'good'], 'good', ban.good);
  }
  forEachRuleLine(script, ({ path, line, fields }) => {
    const level = fields.find((field) => field.name === HOUSE_LEVEL_FIELD);
    for (const field of fields) {
      const value = storedIn(line, field);
      if (typeof value !== 'string') continue;
      const kind = LINE_NAMES[field.value];
      if (kind !== undefined) name([...path, field.name], kind, value);
      if (field.value !== 'house') continue;
      const built = level === undefined ? undefined : storedIn(line, level);
      visit({
        kind: 'house',
        name: value,
        path: [...path, field.name],
        ...(typeof built === 'number' ? { level: built } : {}),
      });
    }
  });
  for (const [seat, computer] of script.computer.entries()) {
    for (const [row, condition] of computer.conditions.entries()) {
      if (condition.kind === 'buildingInArea')
        name(['computer', seat, 'conditions', row, 'houseType'], 'houseType', condition.houseType);
    }
    for (const [row, task] of computer.tasks.entries()) {
      if (task.kind !== 'spawnPeople') continue;
      name(['computer', seat, 'tasks', row, 'tribe'], 'tribe', task.tribe);
      name(['computer', seat, 'tasks', row, 'job'], 'job', task.job);
    }
  }
  for (const { path, kind, slug } of moduleSlugs(script.modules)) {
    name(['modules', ...path], MODULE_NAMES[kind], slug);
  }
}

/**
 * Stage 7: every content name the documents hold is one the running data pack has. Each missing name
 * is refused once, at the first place that holds it. A placed person's goods each fill their slot and
 * are ones his job may hold, his own hit points and size are a grown person's, a line that gives
 * people a good gives one a slot takes, and the terrain and the rules name the contents of their
 * chests and of nothing else.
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
    const ground: FindingDocument = { document: 'terrain', subMap };
    const name = (path: FindingPath, kind: PlainKind, value: string | undefined, where = at) => {
      if (value === undefined || index[NAME_SETS[kind]].has(value) || !once(`${kind}\n${value}`)) return;
      refusals.push(refusal('contentNames.missing', where, path, { kind, name: value, ...checked }));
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

    const { ground: triangles, objects } = terrain;
    for (const [pattern, value] of indexedNames(triangles.names, triangles.a, triangles.b))
      name(['ground', 'names', pattern], 'pattern', value, ground);
    for (const [objectType, value] of indexedNames(objects.names, objects.types))
      name(['objects', 'names', objectType], 'landscape', value, ground);
    const roadKinds = terrain.roads.kinds;
    if (roadKinds !== undefined)
      for (const [kind, value] of indexedNames(roadKinds.names, roadKinds.values))
        name(['roads', 'kinds', 'names', kind], 'pattern', value, ground);
    chestRefusals(terrain, ground, index, refusals);
    forEachScriptName(script, ({ kind, name: value, path, level }) => {
      if (kind !== 'house') name(path, kind, value);
      else if (level !== undefined) house(path, value, level);
    });
    for (const [row, unit] of script.units.entries()) {
      if (unit.kind === 'person') ownFieldRefusals(unit, ['units', row], at, index, refusals);
    }
    forEachRuleLine(script, ({ path, line }) => {
      const good = line.kind === EQUIPPING.kind ? line[EQUIPPING.field] : undefined;
      if (typeof good === 'string' && index.goods.has(good) && !index.equipSlots.has(good))
        refusals.push(refusal('contentNames.notEquipment', at, [...path, EQUIPPING.field], { good }));
      if (line.kind !== 'placeObject' && line.kind !== 'placeChest') return;
      const name = line[LAID_OBJECT];
      if (name === null || !index.landscape.has(name)) return;
      const where = [...path, LAID_OBJECT];
      if (line.kind === 'placeChest' && !index.chests.has(name))
        refusals.push(refusal('contentNames.notChest', at, where, { name }));
      if (line.kind === 'placeObject' && index.chests.has(name))
        refusals.push(refusal('contentNames.chestWithoutContents', at, where, { name }));
    });
  }
  return refusals;
}
