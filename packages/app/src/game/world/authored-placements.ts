import {
  type AuthoredBuildingGraphics,
  type AuthoredJoinRows,
  BUILDING_KIND,
  contentJoins,
  type MapHumanName,
  type MapHumanPalette,
  NO_PEOPLE_TRIBE,
  type TerrainEntities,
} from '@open-northland/data';
import { ofNoPeople } from '@open-northland/data/map-format';
import { components, type SettlerEquipment, type TerrainMap } from '@open-northland/sim';
import { JOB_IDLE } from '../../catalog/jobs.js';

function anchorKey(hx: number, hy: number): string {
  return `${hx},${hy}`;
}

/** The authored lanes this join reads; a map script's `entities` satisfies it. */
export type AuthoredEntities = Pick<TerrainEntities, 'buildings' | 'humans' | 'animals'> &
  Partial<Pick<TerrainEntities, 'guides' | 'vehicles' | 'familyLinks'>>;

/** A `marry` or `childOfWoman` line, its two half-cells verbatim. */
export type AuthoredFamilyLink = TerrainEntities['familyLinks'][number];

/** One resolved authored placement, ready to enqueue. */
export type AuthoredPlacement =
  | { kind: 'signpost'; x: number; y: number; owner: number }
  | {
      kind: 'building';
      /** The decoded body choices; only the record name reaches the sim, for its footprint. */
      graphics?: readonly AuthoredBuildingGraphics[];
      typeId: number;
      tribe: number;
      x: number;
      y: number;
      owner?: number;
      /** Authored starting stock (`addgoods`), good names resolved to good typeIds. */
      goods?: { good: number; amount: number }[];
      /** The `sethouse` mission object id, the handle the map's script addresses this house by. */
      missionId?: number;
      /** The `sethouse` level, the record level the house was joined at. */
      level?: number;
      /** The share of its hit points it starts with, in percent; absent for full. */
      conditionPct?: number;
    }
  | {
      kind: 'human';
      jobType: number;
      tribe: number;
      x: number;
      y: number;
      owner?: number;
      /** The authored produced good (`setproducedgood`), resolved to a good typeId. Only a
       *  flag-harvestable pick reaches a gatherer's flag; the sim drops the rest. */
      gatherGood?: number;
      /** The authored home (`attachtohouse` naming a `home`-kind building), as its anchor half-cell. */
      home?: { x: number; y: number };
      /** The authored workplace (`attachtohouse` naming any other building), as its anchor half-cell. */
      workplace?: { x: number; y: number };
      /** The authored seat (`attachtovehicle`, plus `moveintovehicle` as `inside`), as the anchor
       *  half-cell of a placed `setvehicle`; a row naming no placed vehicle is dropped and counted. */
      vehicle?: { x: number; y: number; inside: boolean };
      /** The `sethuman` mission object id, the handle the map's script addresses this settler by. */
      missionId?: number;
      /** The `sethuman` behaviour mask, carried verbatim; no system reads the bits yet. */
      behaviourFlags?: number;
      /** Starting experience (`setexpierence`), verbatim: track ids and `needfor*`-unit amounts. */
      experience?: readonly { track: number; amount: number }[];
      /** The map's `[misc_humannames]` name for this settler, as a string id in the map's own table. */
      nameStringId?: number;
      /** The map's `[misc_humangraphics]` palette recipes for this settler, in file order. */
      paletteRecipes?: readonly string[];
      /** What the settler holds from the start, good names resolved to good typeIds; a soldier's
       *  weapon slot is left to his class. */
      equipment?: SettlerEquipment;
      /** The settler's own hit point pool and drawn size in percent. */
      hitpoints?: number;
      scalePct?: number;
    }
  | {
      /** A `setvehicle` row: the type by its `[vehicletype]` name, for an occupied seat only. */
      kind: 'vehicle';
      typeId: number;
      tribe: number;
      x: number;
      y: number;
      owner: number;
      /** Authored cargo (`addgoods`), good names resolved to good typeIds. */
      goods?: { good: number; amount: number }[];
      /** The `setvehicle` mission object id. */
      missionId?: number;
    }
  | {
      /** One `setanimal` record spawns one creature at its authored half-cell, never a whole
       *  `maximumgroupsize` herd, which would multiply the map's population. */
      kind: 'animal';
      tribe: number;
      x: number;
      y: number;
      /** The `setanimal` player column, absent for the wild slot the corpus writes for game. */
      owner?: number;
      /** The `setanimal` mission object id. */
      missionId?: number;
      /** The `setanimal` flags word, absent when 0. */
      flags?: number;
    };

/**
 * Resolve a map's authored `entities` (names and half-cells, verbatim from `map.cif` `StaticObjects`)
 * into sim placements, joining by name against the IR rows. `sethouse`, `sethuman` and `setvehicle`
 * player columns are already 0-based, so they land on sim owners verbatim, and half-cells pass through
 * verbatim because the sim grid is the same `2W×2H` lattice the records address. Unresolvable,
 * decorative, or out-of-bounds records are dropped and counted, animals on their own counter. Only the
 * first resolved building at an anchor is imported; overlapping source rows must not create a second
 * owner at that point. The list holds every building, then every vehicle, before any human, so a
 * settler's authored home, workplace and seat resolve to something standing as it spawns.
 *
 * An `attachtohouse` is routed by the kind of the building standing on its anchor, not by its `slot`
 * column. An approximation: reading `slot` itself as the role (1 home, 2 workplace) fits 172 of the 180
 * resolvable rows, and the two readings differ only on six slot-2 homes in one mod map and the two
 * outlier slots. Routing by kind is the safer of the two because no building type both houses and
 * employs. The first entry of each role wins; no corpus human authors two homes or two workplaces.
 */
export function resolveAuthoredPlacements(
  entities: AuthoredEntities,
  rows: AuthoredJoinRows,
  map: Pick<TerrainMap, 'width' | 'height'>,
  looks: {
    readonly humanNames?: readonly MapHumanName[];
    readonly humanPalettes?: readonly MapHumanPalette[];
  } = {},
): {
  placements: AuthoredPlacement[];
  /** The `marry` and `childOfWoman` lines whose both half-cells lie on the map, in source order. */
  familyLinks: AuthoredFamilyLink[];
  skipped: number;
  droppedGoods: number;
  droppedPicks: number;
  droppedAttachments: number;
  skippedAnimals: number;
} {
  const joins = contentJoins(rows);
  // `map` is the sim's half-cell grid, so authored half-cells bound-check against it directly.
  const inBounds = (hx: number, hy: number): boolean =>
    hx >= 0 && hy >= 0 && hx < map.width && hy < map.height;

  const placements: AuthoredPlacement[] = [];
  let skipped = 0;
  let droppedGoods = 0;
  let droppedPicks = 0;
  let droppedAttachments = 0;
  // The kind of the building placed on each anchor, the key an `attachtohouse` resolves through. Only
  // placed buildings enter it, so an attachment naming a skipped house is dropped with it.
  const kindByAnchor = new Map<string, string>();
  const buildingAnchors = new Set<string>();
  for (const b of entities.buildings) {
    const hit = joins.buildingBob(b.name, b.level);
    const key = anchorKey(b.hx, b.hy);
    if (hit === undefined || !inBounds(b.hx, b.hy) || buildingAnchors.has(key)) {
      skipped++;
      continue;
    }
    // Approximation: first valid row wins. Exact overlap handling in the original is unconfirmed.
    buildingAnchors.add(key);
    // A missing good must not cost the map its house, so an unresolvable name is only counted.
    const goods = (b.goods ?? []).flatMap((g) => {
      const good = joins.good(g.name);
      if (good === undefined) {
        droppedGoods++;
        return [];
      }
      return [{ good, amount: g.count }];
    });
    placements.push({
      kind: 'building',
      ...(hit.graphics !== undefined ? { graphics: hit.graphics } : {}),
      typeId: hit.typeId,
      tribe: hit.tribeId,
      x: b.hx,
      y: b.hy,
      ...(components.isValidPlayer(b.player) ? { owner: b.player } : {}),
      ...(goods.length > 0 ? { goods } : {}),
      ...(b.missionId !== undefined ? { missionId: b.missionId } : {}),
      level: b.level,
      ...(b.conditionPct !== undefined ? { conditionPct: b.conditionPct } : {}),
    });
    const kind = joins.buildingKind(hit.typeId);
    if (kind !== undefined) kindByAnchor.set(key, kind);
  }
  // A `setvehicle` runs for an occupied seat only: the original's loader gates it on the seat with no
  // wild bypass, so a row naming an out-of-range player is dropped with its cargo.
  // Placed anchors are what an `attachtovehicle` resolves through.
  const vehicleAnchors = new Set<string>();
  for (const v of entities.vehicles ?? []) {
    const typeId = joins.vehicleType(v.type);
    const tribe = joins.tribe(v.tribe);
    if (
      typeId === undefined ||
      tribe === undefined ||
      !inBounds(v.hx, v.hy) ||
      !components.isValidPlayer(v.player)
    ) {
      skipped++;
      droppedGoods += v.goods?.length ?? 0; // a dropped row drops its cargo with it
      continue;
    }
    const goods = (v.goods ?? []).flatMap((g) => {
      const good = joins.good(g.name);
      if (good === undefined) {
        droppedGoods++;
        return [];
      }
      return [{ good, amount: g.count }];
    });
    placements.push({
      kind: 'vehicle',
      typeId,
      tribe,
      x: v.hx,
      y: v.hy,
      owner: v.player,
      ...(goods.length > 0 ? { goods } : {}),
      ...(v.missionId !== undefined ? { missionId: v.missionId } : {}),
    });
    vehicleAnchors.add(anchorKey(v.hx, v.hy));
  }
  // A `setname` names the first human carrying its id, and a name is spent once given. No corpus map
  // repeats an id; the first row wins here (approximation).
  const nameByHumanId = new Map<number, number>();
  for (const { humanId, stringId } of looks.humanNames ?? []) {
    if (!nameByHumanId.has(humanId)) nameByHumanId.set(humanId, stringId);
  }
  // A `setpalette` row, unlike a name, dresses every human carrying its id, each row in file order.
  const recipesByHumanId = new Map<number, string[]>();
  for (const { humanId, recipe } of looks.humanPalettes ?? []) {
    const recipes = recipesByHumanId.get(humanId);
    if (recipes === undefined) recipesByHumanId.set(humanId, [recipe]);
    else recipes.push(recipe);
  }
  for (const h of entities.humans) {
    // A man of no people stands idle in tribe 0; any other unknown name is dropped (docs/formats/MISSIONS.md).
    const noPeople = ofNoPeople(h.tribe, h.role);
    const jobType = noPeople ? JOB_IDLE : joins.job(h.role);
    const tribe = noPeople ? NO_PEOPLE_TRIBE : joins.tribe(h.tribe);
    if (jobType === undefined || tribe === undefined || !inBounds(h.hx, h.hy)) {
      skipped++;
      continue;
    }
    const nameStringId = h.missionId === undefined ? undefined : nameByHumanId.get(h.missionId);
    if (h.missionId !== undefined && nameStringId !== undefined) nameByHumanId.delete(h.missionId);
    const paletteRecipes = h.missionId === undefined ? undefined : recipesByHumanId.get(h.missionId);
    // An unresolvable pick only counts: the settler still spawns on the gather-everything default.
    const gatherGood = h.producedGood !== undefined ? joins.good(h.producedGood) : undefined;
    if (h.producedGood !== undefined && gatherGood === undefined) droppedPicks++;
    let home: { x: number; y: number } | undefined;
    let workplace: { x: number; y: number } | undefined;
    for (const a of h.attach ?? []) {
      const kind = kindByAnchor.get(anchorKey(a.hx, a.hy));
      if (kind === undefined) {
        droppedAttachments++;
        continue;
      }
      if (kind === BUILDING_KIND.home) home ??= { x: a.hx, y: a.hy };
      else workplace ??= { x: a.hx, y: a.hy };
    }
    // An unresolvable good only counts: the settler still spawns, without it.
    const equipment = h.equipment === undefined ? undefined : heldGoods(h.equipment, joins.good);
    droppedGoods += equipment?.dropped ?? 0;
    let vehicle: { x: number; y: number; inside: boolean } | undefined;
    if (h.boardVehicleAt !== undefined) {
      if (vehicleAnchors.has(anchorKey(h.boardVehicleAt.hx, h.boardVehicleAt.hy))) {
        vehicle = { x: h.boardVehicleAt.hx, y: h.boardVehicleAt.hy, inside: h.boardVehicleAt.inside };
      } else droppedAttachments++;
    }
    placements.push({
      kind: 'human',
      jobType,
      tribe,
      x: h.hx,
      y: h.hy,
      ...(components.isValidPlayer(h.player) ? { owner: h.player } : {}),
      ...(gatherGood !== undefined ? { gatherGood } : {}),
      ...(home !== undefined ? { home } : {}),
      ...(workplace !== undefined ? { workplace } : {}),
      ...(vehicle !== undefined ? { vehicle } : {}),
      ...(h.experience !== undefined ? { experience: h.experience } : {}),
      ...(h.missionId !== undefined ? { missionId: h.missionId } : {}),
      ...(h.behaviourFlags !== undefined ? { behaviourFlags: h.behaviourFlags } : {}),
      ...(nameStringId !== undefined ? { nameStringId } : {}),
      ...(paletteRecipes !== undefined ? { paletteRecipes } : {}),
      ...(equipment?.held !== undefined ? { equipment: equipment.held } : {}),
      ...(h.hitpoints !== undefined ? { hitpoints: h.hitpoints } : {}),
      ...(h.scalePct !== undefined ? { scalePct: h.scalePct } : {}),
    });
  }
  let skippedAnimals = 0;
  // Approximation: `setanimal` also names an animal type the maps decoder drops, so every authored
  // animal spawns adult with `hitpoints_adult`.
  for (const a of entities.animals) {
    const tribe = joins.species(a.species);
    // The presentation draws an ambient species (`loadAmbientCreatures`); it is no dropped record.
    if (tribe === undefined && joins.ambientSpecies(a.species) !== undefined) continue;
    if (tribe === undefined || !inBounds(a.hx, a.hy)) {
      skippedAnimals++;
      continue;
    }
    placements.push({
      kind: 'animal',
      tribe,
      x: a.hx,
      y: a.hy,
      ...(components.isValidPlayer(a.player) ? { owner: a.player } : {}),
      ...(a.missionId !== undefined ? { missionId: a.missionId } : {}),
      ...(a.behaviour !== undefined && a.behaviour !== 0 ? { flags: a.behaviour } : {}),
    });
  }
  for (const guide of entities.guides ?? []) {
    if (!components.isValidPlayer(guide.player) || !inBounds(guide.hx, guide.hy)) {
      skipped++;
      continue;
    }
    placements.push({ kind: 'signpost', x: guide.hx, y: guide.hy, owner: guide.player });
  }
  const familyLinks: AuthoredFamilyLink[] = [];
  for (const link of entities.familyLinks ?? []) {
    const [first, second] = link.kind === 'marry' ? [link.woman, link.man] : [link.child, link.woman];
    if (inBounds(first.hx, first.hy) && inBounds(second.hx, second.hy)) familyLinks.push(link);
    else skipped++;
  }
  return { placements, familyLinks, skipped, droppedGoods, droppedPicks, droppedAttachments, skippedAnimals };
}

type AuthoredEquipment = NonNullable<TerrainEntities['humans'][number]['equipment']>;

/** An authored person's goods as the spawn takes them, and how many names joined to no good; held is
 *  undefined when none joined. */
function heldGoods(
  equipment: AuthoredEquipment,
  good: (name: string) => number | undefined,
): { held: SettlerEquipment | undefined; dropped: number } {
  let dropped = 0;
  const slot = (name: string | undefined) => {
    if (name === undefined) return undefined;
    const goodType = good(name);
    if (goodType === undefined) dropped++;
    return goodType === undefined ? undefined : { goodType };
  };
  const armor = slot(equipment.armor);
  const boots = slot(equipment.boots);
  const tool = slot(equipment.tool);
  const misc = (equipment.misc ?? []).flatMap((name) => {
    const held = slot(name);
    return held === undefined ? [] : [held];
  });
  const held: SettlerEquipment = {
    ...(armor === undefined ? {} : { armor }),
    ...(boots === undefined ? {} : { boots }),
    ...(tool === undefined ? {} : { tool }),
    ...(misc.length === 0 ? {} : { misc }),
  };
  return { held: Object.keys(held).length === 0 ? undefined : held, dropped };
}
