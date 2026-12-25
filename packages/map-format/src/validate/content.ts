import type {
  BuildingIdentity,
  BuildingLookMiss,
  CustomItem,
  EquipCategory,
  MapBalance,
} from '@open-northland/data';
import {
  CIVILIAN_PROFESSION,
  HALF_CELLS_PER_CELL,
  HERO_PROFESSION,
  PERSON_EQUIPMENT_SLOTS,
  type PeopleIndex,
  type PersonEquipment,
  peopleIndex,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { type MapContentNames, namedBuildingLooks } from '../content/names.js';
import type { MapDocuments } from '../files.js';
import { FIRST_BUILDING_STAGE } from '../script/building.js';
import {
  ENGINE_TRACKS,
  PERSON_BODY_FIELDS,
  type Person,
  type ScriptDocument,
  type SeatTribe,
  seatTribes,
} from '../script/document.js';
import { type LineField, type LineValue, storedIn } from '../script/lines.js';
import { type DecodedTerrain, objectIndexAt } from '../terrain/decoded.js';
import {
  banFigure,
  computerFigures,
  forEachScriptFigure,
  lineFigures,
  paperFigure,
  type ScriptFigure,
  unitFigure,
} from './figures.js';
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
export interface ContentNameIndex {
  readonly jobs: ReadonlySet<string>;
  readonly tribes: ReadonlySet<string>;
  readonly buildings: ReadonlySet<string>;
  readonly goods: ReadonlySet<string>;
  readonly vehicles: ReadonlySet<string>;
  readonly species: ReadonlySet<string>;
  /** The monster species. */
  readonly monsters: ReadonlySet<string>;
  /** The trades: every profession but the format's own words. */
  readonly professions: ReadonlySet<string>;
  readonly heroes: ReadonlySet<string>;
  /** Who a figure is played as. */
  readonly people: PeopleIndex;
  readonly experienceTracks: ReadonlySet<string>;
  readonly palettes: ReadonlySet<string>;
  readonly landscape: ReadonlySet<string>;
  /** The landscape names a closed chest stands as. */
  readonly chests: ReadonlySet<string>;
  readonly patterns: ReadonlySet<string>;
  readonly transitions: ReadonlySet<string>;
  readonly materials: ReadonlySet<string>;
  readonly buildingSets: ReadonlySet<string>;
  /** How many stages the look a building names has, or why it names none. */
  readonly buildingLook: (identity: BuildingIdentity) => { readonly stages: number } | BuildingLookMiss;
  /** The slot each equippable good fills, and the goods a person of each job may hold from the start;
   *  null where the game's rules are not known, which leaves their checks to the game. */
  readonly equipment: {
    readonly slots: ReadonlyMap<string, EquipCategory>;
    readonly holders: ReadonlyMap<string, ReadonlySet<string>>;
  } | null;
  /** The jobs whose person may take a body of his own, or null likewise. */
  readonly bodies: ReadonlySet<string> | null;
}

export function contentNameIndex(names: MapContentNames): ContentNameIndex {
  const people = peopleIndex(names.people);
  return {
    tribes: new Set(names.tribes),
    species: new Set(names.species),
    monsters: new Set(people.species),
    professions: new Set(people.professions.filter((profession) => !FORMAT_PROFESSIONS.has(profession))),
    heroes: new Set(people.heroes),
    people,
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
    buildingSets: new Set(names.buildingSets),
    buildingLook: namedBuildingLooks(names),
    equipment:
      names.equipment === null
        ? null
        : {
            slots: new Map(names.equipment.goods.map(({ good, slot }) => [good, slot])),
            holders: new Map(names.equipment.holders.map(({ job, goods }) => [job, new Set(goods)])),
          },
    bodies: names.bodies === null ? null : new Set(names.bodies),
  };
}

/** The professions the format names itself, which are no content names. */
const FORMAT_PROFESSIONS: ReadonlySet<string> = new Set([
  CIVILIAN_PROFESSION,
  SOLDIER_PROFESSION,
  HERO_PROFESSION,
]);

/** Each good of a person's equipment but a soldier's weapon, with the slot it stands in and its path
 *  under the unit. */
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

/** Where the index holds the names of each kind. */
const NAME_SETS = {
  tribe: 'tribes',
  species: 'species',
  monster: 'monsters',
  profession: 'professions',
  hero: 'heroes',
  good: 'goods',
  vehicle: 'vehicles',
  houseType: 'buildings',
  buildingSet: 'buildingSets',
  landscape: 'landscape',
  pattern: 'patterns',
  experienceTrack: 'experienceTracks',
  palette: 'palettes',
} as const satisfies Record<ContentNameKind, keyof ContentNameIndex>;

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

const LINE_NAMES: Readonly<Partial<Record<LineValue, ContentNameKind>>> = {
  tribe: 'tribe',
  vehicleType: 'vehicle',
  good: 'good',
  houseType: 'houseType',
  building: 'houseType',
  buildingSet: 'buildingSet',
  landscape: 'landscape',
};
/** The field of a line that names an animal species: a tribe value that must have an animal record, or
 *  the line places and counts nothing. */
const SPECIES_FIELD = 'species';
/** The line that gives people a good, which must be one a slot takes. */
const EQUIPPING = { kind: 'equipPeople', field: 'good' } as const;
/** The line that trades people's weapon for another, both goods of the weapon slot. */
const REARMING = { kind: 'replacePeopleWeapon', fields: ['weapon', 'newWeapon'] } as const;
const WEAPON_SLOT: EquipCategory = 'weapon';
/** The field of the graphic a line lays: a closed chest's on the line that names its contents, any
 *  other graphic's on the line that lays objects. */
export const LAID_OBJECT = 'object';

/**
 * A placed person's own goods and body, at `path`: each good the pack has fills its slot and is one
 * his job may hold, and his hit points and size are a grown person's. A good the pack lacks is refused
 * by its name, and a person the pack has no job for as that, not here.
 */
function ownFieldRefusals(
  unit: Person,
  path: FindingPath,
  at: FindingDocument,
  index: ContentNameIndex,
  seatTribe: SeatTribe,
  refusals: Findings<MapRefusal>,
): void {
  const figure = unitFigure(unit, path);
  const played = figure === undefined ? undefined : index.people.played(figure.figure, seatTribe(unit.seat));
  if (played !== undefined && 'miss' in played) return;
  // A man of no people has no trade: he holds nothing a trade may hold, and he is a grown man.
  const job = played?.job;
  // A refusal names the job the rule was checked on, a soldier's class and not his profession.
  const checked = job === undefined ? {} : { job };
  const { equipment, bodies } = index;
  if (equipment !== null) {
    for (const held of heldGoods(unit.equipment ?? {})) {
      if (!index.goods.has(held.good)) continue;
      const where = [...path, ...held.path];
      const fits = equipment.slots.get(held.good) === held.slot;
      if (!fits || job === undefined || equipment.holders.get(job)?.has(held.good) !== true)
        refusals.push(refusal('contentNames.unfitEquipment', at, where, { ...checked, good: held.good }));
    }
  }
  if (job === undefined || bodies === null || bodies.has(job)) return;
  for (const field of PERSON_BODY_FIELDS) {
    if (unit[field] !== undefined)
      refusals.push(refusal('contentNames.unfitBody', at, [...path, field], { job }));
  }
}

/**
 * The chests of `terrain` against the pack's chest graphics: contents named for an object that is no
 * chest. A name the pack lacks is refused as a name; a chest without contents is a warning.
 */
function chestRefusals(
  { width, objects }: DecodedTerrain,
  at: FindingDocument,
  index: ContentNameIndex,
  refusals: Findings<MapRefusal>,
): void {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  for (const [row, { hx, hy }] of objects.chests.entries()) {
    const name = objects.names[objects.types[objectIndexAt(objects.nodes, hy * nodeWidth + hx)] ?? -1];
    if (name !== undefined && index.landscape.has(name) && !index.chests.has(name))
      refusals.push(refusal('contentNames.notChest', at, ['objects', 'chests', row], { name }));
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
    const seatTribe = seatTribes(documents.script);
    for (const [row, unit] of documents.script.units.entries()) {
      if (unit.kind !== 'person') continue;
      const path = ['units', row];
      for (const held of heldGoods(unit.equipment ?? {})) {
        if (!index.goods.has(held.good))
          refusals.push(
            refusal('contentNames.missing', at, [...path, ...held.path], { kind: 'good', name: held.good }),
          );
      }
      ownFieldRefusals(unit, path, at, index, seatTribe, refusals);
    }
  }
  return refusals;
}

/** One content name a script document holds, and where it stands. */
export interface ScriptName {
  readonly kind: ContentNameKind;
  readonly name: string;
  readonly path: FindingPath;
}

/** A building a script document stands, on a unit or a line: its identity, the path of the unit or
 *  line, and the name of the field holding each part. */
interface ScriptBuilding {
  readonly identity: BuildingIdentity;
  readonly path: FindingPath;
  readonly fields: Readonly<Record<keyof BuildingIdentity, string>>;
}

/** The fields a building unit holds its identity in. */
const UNIT_BUILDING_FIELDS = { houseType: 'houseType', set: 'set', variant: 'variant', stage: 'stage' };

/** The building a line of `fields` stands, once its house type and set are filled. */
function lineBuilding(
  line: Parameters<typeof storedIn>[0],
  fields: readonly LineField[],
  path: FindingPath,
): ScriptBuilding | undefined {
  const field = (value: LineValue) => fields.find((each) => each.value === value);
  const [type, set, variant, stage] = [
    field('building'),
    field('buildingSet'),
    field('buildingVariant'),
    field('buildingStage'),
  ];
  if (type === undefined || set === undefined || variant === undefined || stage === undefined)
    return undefined;
  const [houseType, inSet, ofVariant, atStage] = [type, set, variant, stage].map((each) =>
    storedIn(line, each),
  );
  if (typeof houseType !== 'string' || typeof inSet !== 'string') return undefined;
  return {
    identity: {
      houseType,
      set: inSet,
      ...(typeof ofVariant === 'string' ? { variant: ofVariant } : {}),
      ...(typeof atStage === 'number' ? { stage: atStage } : {}),
    },
    path,
    fields: { houseType: type.name, set: set.name, variant: variant.name, stage: stage.name },
  };
}

/** Every building `script` stands, placed or by a line, in document order. */
function forEachScriptBuilding(script: ScriptDocument, visit: (building: ScriptBuilding) => void): void {
  for (const [row, unit] of script.units.entries()) {
    if (unit.kind !== 'building') continue;
    const { houseType, set, variant, stage } = unit;
    visit({
      identity: {
        houseType,
        set,
        ...(variant === undefined ? {} : { variant }),
        ...(stage === undefined ? {} : { stage }),
      },
      path: ['units', row],
      fields: UNIT_BUILDING_FIELDS,
    });
  }
  forEachRuleLine(script, ({ path, line, fields }) => {
    const building = lineBuilding(line, fields, path);
    if (building !== undefined) visit(building);
  });
}

/** A content name a map's balance override holds, with its kind and its place in `meta.balance`. */
export interface BalanceName {
  readonly kind: ContentNameKind;
  readonly name: string;
  readonly path: FindingPath;
}

/** Every content name `balance` holds, in document order. Weapon slugs are content row ids, not names
 *  of a kind, and stay out. */
export function forEachBalanceName(
  balance: MapBalance | undefined,
  visit: (name: BalanceName) => void,
): void {
  if (balance === undefined) return;
  for (const [at, weapon] of (balance.weapons ?? []).entries())
    visit({ kind: 'tribe', name: weapon.tribe, path: ['balance', 'weapons', at, 'tribe'] });
  for (const [at, building] of (balance.buildings ?? []).entries()) {
    visit({ kind: 'houseType', name: building.house, path: ['balance', 'buildings', at, 'house'] });
    for (const [item, material] of (building.construction ?? []).entries())
      visit({
        kind: 'good',
        name: material.good,
        path: ['balance', 'buildings', at, 'construction', item, 'good'],
      });
  }
}

/** A content name a custom item holds, with its kind and its place in `meta.items`. */
export interface ItemName {
  readonly kind: ContentNameKind;
  readonly name: string;
  readonly path: FindingPath;
}

/** Every content name a custom item holds: its base good, and the icon's and ground's good where each names one. */
export function forEachItemName(
  items: readonly CustomItem[] | undefined,
  visit: (name: ItemName) => void,
): void {
  for (const [at, item] of (items ?? []).entries()) {
    visit({ kind: 'good', name: item.base, path: ['items', at, 'base'] });
    if (item.icon.kind === 'good') {
      visit({ kind: 'good', name: item.icon.good, path: ['items', at, 'icon', 'good'] });
    }
    if (item.ground?.kind === 'good') {
      visit({ kind: 'good', name: item.ground.good, path: ['items', at, 'ground', 'good'] });
    }
  }
}

/** Every content name `script` holds, in document order; an engine-owned experience track, a house
 *  type of `any` and a profession the format names itself are no names. */
export function forEachScriptName(script: ScriptDocument, visit: (name: ScriptName) => void): void {
  const name = (path: FindingPath, kind: ContentNameKind, value: string | undefined) => {
    if (value !== undefined) visit({ kind, name: value, path });
  };
  const figureNames = (named: ScriptFigure | undefined) => {
    if (named === undefined) return;
    const { figure, path, tribePath, weaponPath } = named;
    if ('species' in figure) {
      name([...path, 'species'], 'monster', figure.species);
      return;
    }
    name(tribePath, 'tribe', figure.tribe);
    if (!FORMAT_PROFESSIONS.has(figure.profession))
      name([...path, 'profession'], 'profession', figure.profession);
    name([...path, 'hero'], 'hero', figure.hero);
    name(weaponPath, 'good', figure.weapon);
  };
  for (const [row, seat] of script.seats.entries()) name(['seats', row, 'tribe'], 'tribe', seat.tribe);
  for (const [row, button] of (script.buttons ?? []).entries()) {
    for (const [entry, { good }] of (button.cost ?? []).entries())
      name(['buttons', row, 'cost', entry, 'good'], 'good', good);
  }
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
    if (unit.kind === 'building') {
      name([...path, 'houseType'], 'houseType', unit.houseType);
      name([...path, 'set'], 'buildingSet', unit.set);
    }
    if (unit.kind === 'vehicle') name([...path, 'tribe'], 'tribe', unit.tribe);
    figureNames(unitFigure(unit, path));
    if (unit.kind === 'animal') name([...path, 'species'], 'species', unit.species);
    if (unit.kind === 'vehicle') name([...path, 'vehicleType'], 'vehicle', unit.vehicleType);
    if (unit.kind === 'building' || unit.kind === 'vehicle') {
      for (const [entry, { good }] of (unit.stock ?? []).entries()) {
        name([...path, 'stock', entry, 'good'], 'good', good);
      }
    }
    if (unit.kind !== 'person') continue;
    name([...path, 'gathers'], 'good', unit.gathers);
    for (const held of heldGoods(unit.equipment ?? {})) name([...path, ...held.path], 'good', held.good);
    for (const [entry, { track }] of (unit.experience ?? []).entries()) {
      if (!ENGINE_TRACKS.has(track)) name([...path, 'experience', entry, 'track'], 'experienceTrack', track);
    }
  }
  for (const [row, paper] of script.start.papers.entries()) {
    const path = ['start', 'papers', row];
    if ('houseType' in paper) name([...path, 'houseType'], 'houseType', paper.houseType);
    figureNames(paperFigure(paper, path));
    if ('good' in paper) name([...path, 'good'], 'good', paper.good);
  }
  for (const [row, ban] of script.start.bans.entries()) {
    const path = ['start', 'bans', row];
    name([...path, 'tribe'], 'tribe', ban.tribe);
    if (ban.kind === 'profession') figureNames(banFigure(ban, path));
    else if (ban.kind === 'houseType') name([...path, 'houseType'], 'houseType', ban.houseType);
    else name([...path, 'good'], 'good', ban.good);
  }
  forEachRuleLine(script, ({ path, line, fields }) => {
    for (const field of fields) {
      const value = storedIn(line, field);
      if (field.value === 'palettes' && Array.isArray(value)) {
        for (const [entry, palette] of value.entries())
          if (typeof palette === 'string') name([...path, field.name, entry], 'palette', palette);
        continue;
      }
      if (typeof value !== 'string') continue;
      const kind = field.name === SPECIES_FIELD ? 'species' : LINE_NAMES[field.value];
      if (kind !== undefined) name([...path, field.name], kind, value);
    }
    lineFigures(line, fields, path, undefined).forEach(figureNames);
  });
  for (const [seat, computer] of script.computer.entries()) {
    for (const [row, condition] of computer.conditions.entries()) {
      if (condition.kind === 'buildingInArea')
        name(['computer', seat, 'conditions', row, 'houseType'], 'houseType', condition.houseType);
      if (condition.kind === 'goodsAmount')
        name(['computer', seat, 'conditions', row, 'good'], 'good', condition.good);
    }
    for (const [row, task] of computer.tasks.entries()) {
      if (task.kind === 'build')
        name(['computer', seat, 'tasks', row, 'houseType'], 'houseType', task.houseType);
      if (task.kind === 'landing')
        name(['computer', seat, 'tasks', row, 'vehicleType'], 'vehicle', task.vehicleType);
    }
    computerFigures(computer, ['computer', seat]).forEach(figureNames);
  }
}

/**
 * Stage 7: every content name the documents hold is one the running data pack has, every building
 * names one look of its set at a stage the look has, and every person is one his people has. Each
 * missing name, each building that names no look and each person no people has is refused once, at the
 * first place that holds it. A placed person's goods each fill their slot and are ones his job may
 * hold, his own hit points and size are a grown person's, a line that gives people a good gives one a
 * slot takes, and the terrain and the rules name contents for chests alone.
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

  const customItems = new Set((map.meta.items ?? []).map((item) => item.id));
  const slots = index.equipment?.slots;
  for (const [at, item] of (map.meta.items ?? []).entries()) {
    const baseSlot = slots?.get(item.base);
    if (
      customItems.has(item.base) ||
      (slots !== undefined && (baseSlot === undefined || baseSlot !== item.slot))
    ) {
      refusals.push(
        refusal('contentNames.itemBase', { document: 'meta', subMap: null }, ['items', at, 'base'], {
          item: item.id,
          base: item.base,
          slot: item.slot,
        }),
      );
    }
  }
  for (const { subMap, documents } of scopes) {
    const { script, terrain } = documents;
    const at: FindingDocument = { document: 'script', subMap };
    const ground: FindingDocument = { document: 'terrain', subMap };
    const metaAt: FindingDocument = { document: 'meta', subMap: null };
    const name = (path: FindingPath, kind: ContentNameKind, value: string | undefined, where = at) => {
      if (value === undefined || index[NAME_SETS[kind]].has(value) || !once(`${kind}\n${value}`)) return;
      refusals.push(refusal('contentNames.missing', where, path, { kind, name: value, ...checked }));
    };
    const building = ({ identity, path, fields }: ScriptBuilding) => {
      const look = index.buildingLook(identity);
      if (!('miss' in look)) return;
      const { houseType, set, variant, stage = FIRST_BUILDING_STAGE } = identity;
      const pair = { houseType, set };
      const named = { ...pair, ...(variant === undefined ? {} : { variant }) };
      const field = (field: keyof BuildingIdentity): FindingPath => [...path, fields[field]];
      switch (look.miss) {
        case 'unknownHouseType':
        case 'unknownSet':
          // Refused by its name already.
          return;
        case 'typeNotInSet':
          if (once(`notInSet\n${houseType}\n${set}`))
            refusals.push(
              refusal('contentNames.buildingNotInSet', at, field('set'), { ...pair, ...checked }),
            );
          return;
        case 'variantRequired':
          if (once(`variantRequired\n${houseType}\n${set}`))
            refusals.push(
              refusal('contentNames.buildingVariantRequired', at, field('houseType'), {
                ...pair,
                ...checked,
              }),
            );
          return;
        case 'unknownVariant':
          if (variant !== undefined && once(`variant\n${houseType}\n${set}\n${variant}`))
            refusals.push(
              refusal('contentNames.unknownBuildingVariant', at, field('variant'), {
                ...pair,
                variant,
                ...checked,
              }),
            );
          return;
        case 'stageOnUnstagedLook':
          if (once(`stage\n${houseType}\n${set}\n${variant ?? ''}\n${stage}`))
            refusals.push(
              refusal('contentNames.buildingNotStaged', at, field('stage'), { ...named, stage, ...checked }),
            );
          return;
        case 'stageOutOfRange':
          if (once(`stage\n${houseType}\n${set}\n${variant ?? ''}\n${stage}`))
            refusals.push(
              refusal('contentNames.buildingStageOutOfRange', at, field('stage'), {
                ...named,
                stage,
                stages: look.stages,
                ...checked,
              }),
            );
          return;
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
    forEachScriptName(script, ({ kind, name: value, path }) => name(path, kind, value));
    forEachBalanceName(map.meta.balance, ({ kind, name: value, path }) => name(path, kind, value, metaAt));
    forEachItemName(map.meta.items, ({ kind, name: value, path }) => {
      // Another custom item is not a content good; its own definition supplies the name.
      if (kind === 'good' && customItems.has(value)) return;
      name(path, kind, value, metaAt);
    });
    forEachScriptBuilding(script, building);
    const seatTribe = seatTribes(script);
    forEachScriptFigure(script, ({ figure, path, tribePath, seat, ofAnyPeople }) => {
      if ('species' in figure) return;
      const { profession, hero, stage, sex, weapon } = figure;
      // A weapon the pack lacks is refused by its name already.
      if (weapon !== undefined && !index.goods.has(weapon)) return;
      const named = {
        profession,
        ...(weapon === undefined ? {} : { weapon }),
        ...(hero === undefined ? {} : { hero }),
        ...(stage === undefined ? {} : { stage }),
        ...(sex === undefined ? {} : { sex }),
      };
      const unoffered = (tribe: string | undefined) => {
        const of = tribe === undefined ? {} : { tribe };
        if (once(`figure\n${JSON.stringify({ ...of, ...named })}`))
          refusals.push(refusal('contentNames.unofferedFigure', at, path, { ...of, ...named, ...checked }));
      };
      if (ofAnyPeople) {
        const known = FORMAT_PROFESSIONS.has(profession) || index.professions.has(profession);
        if (
          known &&
          (hero === undefined || index.heroes.has(hero)) &&
          index.people.jobOf(figure) === undefined
        )
          unoffered(undefined);
        return;
      }
      const own = typeof seat === 'number' ? seatTribe(seat) : undefined;
      const played = index.people.played(figure, own);
      if (!('miss' in played)) return;
      // A seat without a people is refused where it stands, and a name the pack lacks by its name.
      if (played.miss === 'unoffered') unoffered(played.tribe);
      else if (played.miss === 'notAPeople') {
        if (figure.tribe !== undefined) {
          if (once(`notAPeople\n${played.tribe}`))
            refusals.push(refusal('contentNames.notAPeople', at, tribePath, { tribe: played.tribe }));
        } else if (typeof seat === 'number' && once(`noOwnPeople\n${seat}`))
          refusals.push(refusal('contentNames.noOwnPeople', at, path, { seat, tribe: played.tribe }));
      }
    });
    for (const [row, unit] of script.units.entries()) {
      if (unit.kind === 'person') ownFieldRefusals(unit, ['units', row], at, index, seatTribe, refusals);
    }
    forEachRuleLine(script, ({ path, line }) => {
      const good = line.kind === EQUIPPING.kind ? line[EQUIPPING.field] : undefined;
      const slots = index.equipment?.slots;
      if (typeof good === 'string' && index.goods.has(good) && slots !== undefined && !slots.has(good))
        refusals.push(refusal('contentNames.notEquipment', at, [...path, EQUIPPING.field], { good }));
      if (line.kind === REARMING.kind)
        for (const field of REARMING.fields) {
          const weapon = line[field];
          if (
            weapon !== null &&
            index.goods.has(weapon) &&
            slots !== undefined &&
            slots.get(weapon) !== WEAPON_SLOT
          )
            refusals.push(refusal('contentNames.notWeapon', at, [...path, field], { good: weapon }));
        }
      if (line.kind !== 'placeChest') return;
      const name = line[LAID_OBJECT];
      if (name !== null && index.landscape.has(name) && !index.chests.has(name))
        refusals.push(refusal('contentNames.notChest', at, [...path, LAID_OBJECT], { name }));
    });
  }
  return refusals;
}
