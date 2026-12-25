import { JOB_IDLE } from '@open-northland/content/catalog/jobs';
import {
  ATTACH_ROLE,
  contentJoins,
  type MapHumanName,
  type MapHumanPalette,
  NO_PEOPLE_TRIBE,
  type PersonStage,
  type TerrainEntities,
} from '@open-northland/data';
import { ofNoPeople } from '@open-northland/map-format';
import { components, type SettlerEquipment, type TerrainMap } from '@open-northland/sim';
import { type AuthoredWorldRows, authoredHouses } from './authored-houses.js';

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
      /** The look's row in `buildingLooks`, the house the sim places. */
      look: number;
      /** The look's stage the house stands at. */
      stage: number;
      typeId: number;
      /** The tribe of the house record the map names, which the content catalog counts; a seat's change
       *  of people moves the look alone. */
      tribe: number;
      x: number;
      y: number;
      owner?: number;
      /** Authored starting stock (`addgoods`), good names resolved to good typeIds. */
      goods?: { good: number; amount: number }[];
      /** The `sethouse` mission object id, the handle the map's script addresses this house by. */
      missionId?: number;
      /** The share of its hit points it starts with, in percent; absent for full. */
      conditionPct?: number;
      /** Its own pool of hit points; absent for its type's. */
      hitpoints?: number;
      /** It never rises to a higher tier. */
      noUpgrade?: true;
      /** Its stock has no ceiling per good it takes. */
      noStockLimit?: true;
    }
  | {
      kind: 'human';
      /** The person's profession, with a civilian's stage, a woman's sex and a hero beside it; absent for
       *  a monster, which its species makes. */
      jobType?: number;
      stage?: PersonStage;
      female?: true;
      /** `heroes[].typeId` of the hero a person of the hero profession is. */
      hero?: number;
      /** `species[].typeId` of a monster. */
      species?: number;
      tribe: number;
      /** Of the people `tribe` names rather than of his seat's: a seat's change of nation leaves him. */
      pinned?: true;
      x: number;
      y: number;
      owner?: number;
      /** The authored produced good (`setproducedgood`), resolved to a good typeId. Only a
       *  flag-harvestable pick reaches a gatherer's flag; a posted worker's is his `workplace.product`. */
      gatherGood?: number;
      /** The authored home (`attachtohouse` naming a `home`-kind building), as its anchor half-cell. */
      home?: { x: number; y: number };
      /** The authored workplace (`attachtohouse` naming any other building), as its anchor half-cell, with
       *  the authored produced good as the product he starts on there. */
      workplace?: { x: number; y: number; product?: number };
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
       *  weapon plays him as its class. */
      equipment?: SettlerEquipment;
      /** The settler's own hit point pool and drawn size in percent. */
      hitpoints?: number;
      scalePct?: number;
      /** His blows and shots chill what they hit. */
      frostBlows?: true;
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
      holdsPlace?: true;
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
 * An `attachtohouse` attaches its settler in the role its `role` column names ({@link ATTACH_ROLE}): a
 * home's resident or a workplace's worker; a building that cannot take him in that role is refused as he
 * spawns. A row of any other role attaches nothing, and a later row of a role replaces the one before.
 */
export function resolveAuthoredPlacements(
  entities: AuthoredEntities,
  rows: AuthoredWorldRows,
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
  const houses = authoredHouses(rows);
  // `map` is the sim's half-cell grid, so authored half-cells bound-check against it directly.
  const inBounds = (hx: number, hy: number): boolean =>
    hx >= 0 && hy >= 0 && hx < map.width && hy < map.height;

  const placements: AuthoredPlacement[] = [];
  let skipped = 0;
  let droppedGoods = 0;
  let droppedPicks = 0;
  let droppedAttachments = 0;
  // The anchors of the placed buildings, which an `attachtohouse` resolves through, so an attachment
  // naming a skipped house is dropped with it.
  const buildingAnchors = new Set<string>();
  for (const b of entities.buildings) {
    const house = houses(b);
    const key = anchorKey(b.hx, b.hy);
    if (house === undefined || !inBounds(b.hx, b.hy) || buildingAnchors.has(key)) {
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
      look: house.look,
      stage: house.stage,
      typeId: house.typeId,
      tribe: house.tribe,
      x: b.hx,
      y: b.hy,
      ...(components.isValidPlayer(b.player) ? { owner: b.player } : {}),
      ...(goods.length > 0 ? { goods } : {}),
      ...(b.missionId !== undefined ? { missionId: b.missionId } : {}),
      ...(b.conditionPct !== undefined ? { conditionPct: b.conditionPct } : {}),
      ...(b.hitpoints !== undefined ? { hitpoints: b.hitpoints } : {}),
      ...(b.noUpgrade !== undefined ? { noUpgrade: b.noUpgrade } : {}),
      ...(b.noStockLimit !== undefined ? { noStockLimit: b.noStockLimit } : {}),
    });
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
    // A monster holds no job: its species makes it.
    const noPeople = h.role !== undefined && ofNoPeople(h.tribe, h.role);
    const species = h.species === undefined ? undefined : joins.monster(h.species);
    const jobType = noPeople ? JOB_IDLE : h.role === undefined ? undefined : joins.job(h.role);
    const tribe = noPeople ? NO_PEOPLE_TRIBE : joins.tribe(h.tribe);
    const hero = h.hero === undefined ? undefined : joins.hero(h.hero);
    if (
      (jobType === undefined && species === undefined) ||
      tribe === undefined ||
      (h.hero !== undefined && hero === undefined) ||
      (h.species !== undefined && species === undefined) ||
      !inBounds(h.hx, h.hy)
    ) {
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
    let workplace: { x: number; y: number; product?: number } | undefined;
    for (const a of h.attach ?? []) {
      const at = { x: a.hx, y: a.hy };
      if (!buildingAnchors.has(anchorKey(a.hx, a.hy))) droppedAttachments++;
      else if (a.role === ATTACH_ROLE.home) home = at;
      else if (a.role === ATTACH_ROLE.work)
        workplace = gatherGood === undefined ? at : { ...at, product: gatherGood };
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
      ...(jobType === undefined ? {} : { jobType }),
      ...(h.stage !== undefined ? { stage: h.stage } : {}),
      ...(h.female === true ? { female: true } : {}),
      ...(hero !== undefined ? { hero } : {}),
      ...(species !== undefined ? { species } : {}),
      tribe,
      ...(h.pinned === true ? { pinned: true } : {}),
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
      ...(h.frostBlows === true ? { frostBlows: true as const } : {}),
    });
  }
  let skippedAnimals = 0;
  // Approximation: `setanimal` also names an animal type the maps decoder drops, so every authored
  // animal spawns adult with `hitpoints_adult`.
  for (const a of entities.animals) {
    const tribe = joins.animal(a.species);
    // The presentation draws an ambient species (`loadAmbientCreatures`); it is no dropped record.
    if (tribe === undefined && joins.ambientAnimal(a.species) !== undefined) continue;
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
      ...(a.holdsPlace === true ? { holdsPlace: true as const } : {}),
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
  const weapon = slot(equipment.weapon);
  const armor = slot(equipment.armor);
  const boots = slot(equipment.boots);
  const tool = slot(equipment.tool);
  const misc = (equipment.misc ?? []).flatMap((name) => {
    const held = slot(name);
    return held === undefined ? [] : [held];
  });
  const held: SettlerEquipment = {
    ...(weapon === undefined ? {} : { weapon }),
    ...(armor === undefined ? {} : { armor }),
    ...(boots === undefined ? {} : { boots }),
    ...(tool === undefined ? {} : { tool }),
    ...(misc.length === 0 ? {} : { misc }),
  };
  return { held: Object.keys(held).length === 0 ? undefined : held, dropped };
}
