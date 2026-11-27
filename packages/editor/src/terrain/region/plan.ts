import {
  GROUND_KINDS,
  MAX_DICTIONARY_NAMES,
  MAX_FISH_SWARMS,
  MAX_LONG_LIST_ENTRIES,
  MAX_TRANSITION_RECORDS,
  type ScriptDocument,
  type Seat,
  type SubMapId,
  type UnitId,
} from '@open-northland/data/map-format';
import type { CellBox } from '@open-northland/render/data';
import { type Change, commitDocumentEdit, type History } from '../../history/index.js';
import {
  type CatalogueText,
  type EditorTerrain,
  type EditStep,
  freeId,
  holdsNode,
  type MapModel,
  NO_OWNER,
  placedNode,
  placeFits,
  placeOfCells,
  type Region,
  type RegionPlace,
  type RegionShape,
  regionSteps,
  scopeOf,
  shapeOfCells,
  stepsOfNode,
  type TerrainDictionary,
  type TerrainEdit,
} from '../../model/index.js';
import { headquartersOf } from '../../players/start-units.js';
import type { HeadquartersTest } from '../../players/starts.js';
import { removalEffects, withoutUnits } from '../../players/units.js';
import type { GroundRules } from '../ground-rules.js';
import { clearRegionFish, clearRegionObjects, settleRegion, writeRegion } from './ground.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { kind: 'person' }>;
type Family = ScriptDocument['families'][number];

/**
 * One edit of the map by a region: a paste puts `region` down at `to`; a cut takes what it carries off
 * at `from`; a move does both, its units keeping their ids, groups and links. With `objects`
 * („Razem z obiektami”) the region's landscape objects, shoals and units go in place of the map's;
 * without, only its ground does and nothing leaves. The ground never leaves: it has no empty state.
 */
export interface RegionRequest {
  readonly region: Region;
  /** The cells a cut or a move takes what it carries from, those the region was copied from. */
  readonly from: CellBox | null;
  readonly to: RegionPlace | null;
  readonly objects: boolean;
}

/** Why a region edit changes nothing: the region does not fit on the map; the map would hold more
 *  units, family links or shoals than the format takes, or more names than a terrain dictionary; the
 *  units' ids ran out. */
export type RegionRefusal = 'offMap' | 'units' | 'families' | 'shoals' | 'names' | 'noFreeId';

/** What a region edit takes off the map, which the author is told before it lands: the units it puts
 *  others in place of or cuts, the lines that name them (family links, homes, workplaces, crews), the
 *  groups left without a member, and the seats whose start, the first headquarters, goes with them,
 *  with the headquarters that is the start after (null for none). */
export interface RegionLosses {
  readonly units: readonly Unit[];
  readonly links: number;
  readonly groups: number;
  readonly starts: readonly { readonly seat: Seat; readonly next: Unit | null }[];
}

/** What the pasted copies of the region's units leave out, all of which rules or other units name:
 *  homes and workplaces, crews and family links to units outside the region, and their groups; and
 *  what belonged to a seat the map no longer has: its units, not pasted, and the owner of its walls and
 *  gates, which stand without one. */
export interface LeftOut {
  readonly homes: number;
  readonly crews: number;
  readonly families: number;
  readonly groups: number;
  readonly seatless: number;
  readonly unowned: number;
}

/** A region edit made from the documents in place, which {@link commitRegionEdit} puts in place. */
export interface RegionEdit extends RegionRequest {
  readonly subMap: SubMapId | null;
  /** The model's generation it was made at: a commit after any other change is refused. */
  readonly generation: number;
  readonly step: CatalogueText;
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  readonly lost: RegionLosses;
  readonly left: LeftOut;
}

const NOTHING_LEFT_OUT: LeftOut = { homes: 0, crews: 0, families: 0, groups: 0, seatless: 0, unowned: 0 };

/** The names a paste may add to each terrain dictionary and the most it holds. */
const DICTIONARY_LIMITS: Readonly<Record<TerrainDictionary, number>> = {
  materials: MAX_DICTIONARY_NAMES,
  patterns: MAX_DICTIONARY_NAMES,
  transitions: MAX_TRANSITION_RECORDS,
  objects: MAX_DICTIONARY_NAMES,
};

/** Whether the terrain's dictionaries have room for every name a paste of `region` may add: its own,
 *  and every pattern and record the ground rules write. */
function namesFit(terrain: EditorTerrain, region: Region, rules: GroundRules): boolean {
  const added: Readonly<Record<TerrainDictionary, readonly string[]>> = {
    materials: region.names.materials,
    patterns: [...region.names.patterns, ...rules.tiledPatterns],
    transitions: [
      ...region.names.transitions,
      ...GROUND_KINDS.flatMap((_, kind) => rules.transitions.recordsOf(kind)),
    ],
    objects: region.names.objects,
  };
  return (Object.keys(added) as TerrainDictionary[]).every((dictionary) => {
    const held = new Set(terrain.names[dictionary]);
    const fresh = new Set(added[dictionary].filter((name) => !held.has(name)));
    return held.size + fresh.size <= DICTIONARY_LIMITS[dictionary];
  });
}

/** `unit` outside every group, which a rule's line names. */
function ungrouped(unit: Unit): Unit {
  switch (unit.kind) {
    case 'signpost':
      return unit;
    case 'building': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'person': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'animal': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'vehicle': {
      const { group: _, ...rest } = unit;
      return rest;
    }
  }
}

/** A person's homes, workplaces and crew taken over to the copies `copies` names, the others left out,
 *  and how many of each were. */
function relinked(
  person: Person,
  copies: ReadonlyMap<string, UnitId>,
): { readonly person: Person; readonly homes: number; readonly crews: number } {
  const { attachedTo, crews, ...rest } = person;
  const attached = (attachedTo ?? []).flatMap((id) => {
    const copy = copies.get(id);
    return copy === undefined ? [] : [copy];
  });
  const vehicle = crews === undefined ? undefined : copies.get(crews.vehicle);
  const next: Person = { ...rest };
  if (attached.length > 0) next.attachedTo = attached;
  if (crews !== undefined && vehicle !== undefined) next.crews = { ...crews, vehicle };
  return {
    person: next,
    homes: (attachedTo?.length ?? 0) - attached.length,
    crews: crews !== undefined && vehicle === undefined ? 1 : 0,
  };
}

/** What of a region belongs to a seat a map lacks: its units, which stay behind, and its walls and
 *  gates, which lose their owner. */
export type SeatsLacking = Pick<LeftOut, 'seatless' | 'unowned'>;

/** What of `region` belongs to a seat that the seats `seats` lack, wherever it lands. It costs a pass
 *  over the region's units and objects. */
export function seatsLacking(region: Region, seats: ReadonlySet<number>): SeatsLacking {
  return {
    seatless: region.units.filter(({ unit }) => unit.seat !== 'wild' && !seats.has(unit.seat)).length,
    unowned: region.nodes.objects.owner.filter((seat) => seat !== NO_OWNER && !seats.has(seat)).length,
  };
}

/** `region` as it lands on a map of the seats `seats`: a unit of a seat the map lacks stays behind,
 *  with the family links to it, and a wall or gate of such a seat loses its owner. The region itself
 *  where nothing of it belongs to such a seat. */
function landedRegion(
  region: Region,
  seats: ReadonlySet<number>,
): SeatsLacking & { readonly region: Region } {
  const lacking = seatsLacking(region, seats);
  if (lacking.seatless === 0 && lacking.unowned === 0) return { region, ...lacking };
  const units = region.units.filter(({ unit }) => unit.seat === 'wild' || seats.has(unit.seat));
  const owner = region.nodes.objects.owner;
  const kept = new Set<string>(units.map(({ unit }) => unit.id));
  const families = region.families.filter((link) =>
    link.kind === 'marry'
      ? kept.has(link.woman) && kept.has(link.man)
      : kept.has(link.child) && kept.has(link.woman),
  );
  return {
    region: {
      ...region,
      units,
      families,
      outsideFamilies: region.outsideFamilies + region.families.length - families.length,
      nodes: {
        ...region.nodes,
        objects: {
          ...region.nodes.objects,
          owner: owner.map((seat) => (seat === NO_OWNER || seats.has(seat) ? seat : NO_OWNER)),
        },
      },
    },
    ...lacking,
  };
}

/** The units of `region` as copies at `to`, under ids past `taken`: each outside every group, its links
 *  to the region's units taken over to their copies and the others left out; null once the ids run out. */
function pastedUnits(
  region: Region,
  to: RegionPlace,
  taken: readonly string[],
): { readonly units: Unit[]; readonly families: Family[]; readonly left: LeftOut } | null {
  const copies = new Map<string, UnitId>();
  let last: UnitId | null = null;
  for (const { unit } of region.units) {
    last = freeId('u', last === null ? taken : [last]);
    if (last === null) return null;
    copies.set(unit.id, last);
  }
  let [homes, crews, groups] = [0, 0, 0];
  const units = region.units.map(({ at, unit }) => {
    if (unit.kind !== 'signpost' && unit.group !== undefined) groups++;
    const placed = {
      ...ungrouped(unit),
      id: copies.get(unit.id) ?? unit.id,
      ...placedNode(to, ...regionSteps(region, at)),
    };
    if (placed.kind !== 'person') return placed;
    const linked = relinked(placed, copies);
    homes += linked.homes;
    crews += linked.crews;
    return linked.person;
  });
  const copyOf = (id: string): UnitId => copies.get(id) ?? (id as UnitId);
  const families = region.families.map(
    (link): Family =>
      link.kind === 'marry'
        ? { kind: 'marry', woman: copyOf(link.woman), man: copyOf(link.man) }
        : { kind: 'childOf', child: copyOf(link.child), woman: copyOf(link.woman) },
  );
  return {
    units,
    families,
    left: { ...NOTHING_LEFT_OUT, homes, crews, families: region.outsideFamilies, groups },
  };
}

/** The undo step of a region edit. */
function stepOf({ region, from, to }: RegionRequest): CatalogueText {
  const kind = to === null ? 'regionCut' : from === null ? 'regionPasted' : 'regionMoved';
  return { key: `terrain.steps.${kind}`, params: { columns: region.columns, rows: region.rows } };
}

/** The shoals of the terrain on the nodes a region of `shape` holds at `place`, by index. */
function shoalsAt(terrain: EditorTerrain, shape: RegionShape, place: RegionPlace): Set<number> {
  const at = new Set<number>();
  for (const [index, shoal] of terrain.fish.entries())
    if (holdsNode(shape, ...stepsOfNode(place, shoal.hx, shoal.hy))) at.add(index);
  return at;
}

/**
 * The edit `request` makes of the scope `subMap` of `model`, its documents made from those in place, or
 * why it makes none. A paste or a move puts the map's units on the nodes the region covers at `to` out
 * of the way; a cut takes the region's own. It costs a pass over the script's units and the region's.
 */
export function planRegionEdit(
  model: MapModel,
  subMap: SubMapId | null,
  request: RegionRequest,
  rules: GroundRules,
  isHeadquarters: HeadquartersTest,
): RegionEdit | { readonly refused: RegionRefusal } {
  const { from, to, objects } = request;
  const { terrain, script } = scopeOf(model, subMap);
  const landing = landedRegion(request.region, new Set(script.seats.map((entry) => entry.seat)));
  const { region } = landing;
  if (to !== null && !placeFits(region, to, terrain)) return { refused: 'offMap' };
  if (to !== null && !namesFit(terrain, region, rules)) return { refused: 'names' };
  const carried = new Set<string>(region.units.map(({ unit }) => unit.id));
  const moving = from !== null && to !== null;
  const source = from === null ? null : { shape: shapeOfCells(from), place: placeOfCells(from) };
  // Units leave where the region lands, or where a cut takes it from; a move's own units go along.
  const leaving = to === null ? source : { shape: region, place: to };
  const removed = new Set<string>();
  if (objects && leaving !== null) {
    for (const unit of script.units) {
      if (moving && carried.has(unit.id)) continue;
      if (holdsNode(leaving.shape, ...stepsOfNode(leaving.place, unit.hx, unit.hy))) removed.add(unit.id);
    }
  }
  let next = script;
  let left = NOTHING_LEFT_OUT;
  if (objects && moving) {
    const moved = new Map(
      region.units.map(({ at, unit }) => [unit.id, placedNode(to, ...regionSteps(region, at))]),
    );
    const units = script.units.map((unit) => {
      const node = moved.get(unit.id);
      return node === undefined ? unit : { ...unit, ...node };
    });
    next = withoutUnits({ ...script, units }, removed);
  } else if (objects) {
    next = withoutUnits(script, removed);
    if (to !== null && region.units.length > 0) {
      // Past every id the map held, so no copy takes the id of a unit it puts out of the way.
      const pasted = pastedUnits(
        region,
        to,
        script.units.map((unit) => unit.id),
      );
      if (pasted === null) return { refused: 'noFreeId' };
      next = {
        ...next,
        units: [...next.units, ...pasted.units],
        families: [...next.families, ...pasted.families],
      };
      left = pasted.left;
    }
  }
  if (objects && to !== null && !moving)
    left = { ...left, seatless: landing.seatless, unowned: landing.unowned };
  if (next.units.length > MAX_LONG_LIST_ENTRIES) return { refused: 'units' };
  if (next.families.length > MAX_LONG_LIST_ENTRIES) return { refused: 'families' };
  if (objects && to !== null) {
    const gone = new Set([
      ...shoalsAt(terrain, region, to),
      ...(source === null ? [] : shoalsAt(terrain, source.shape, source.place)),
    ]);
    if (terrain.fish.length - gone.size + region.fish.length > MAX_FISH_SWARMS) return { refused: 'shoals' };
  }
  const { emptied, links } = removalEffects(script, removed);
  const starts = [
    ...new Set(
      script.units.flatMap((unit) => (removed.has(unit.id) && unit.seat !== 'wild' ? [unit.seat] : [])),
    ),
  ]
    .sort((a, b) => a - b)
    .flatMap((seat) => {
      const before = headquartersOf(script.units, seat, isHeadquarters);
      if (before === undefined || !removed.has(before.id)) return [];
      return [{ seat, next: headquartersOf(next.units, seat, isHeadquarters) ?? null }];
    });
  return {
    ...request,
    region,
    subMap,
    generation: model.generation,
    step: stepOf(request),
    base: script,
    script: next,
    lost: {
      units: script.units.filter((unit) => removed.has(unit.id)),
      links,
      groups: emptied.length,
      starts,
    },
    left,
  };
}

/** `write`'s answer, its writes through `edit` taken back when it throws. */
function terrainWrites<Answer>(edit: TerrainEdit, step: EditStep, write: () => Answer): Answer {
  try {
    return write();
  } catch (error) {
    edit.finish(step)?.revert();
    throw error;
  }
}

/** Whether `lost` holds anything the author is asked about before the edit lands. */
export function regionLoses(lost: RegionLosses): boolean {
  return lost.units.length > 0;
}

/**
 * Puts `edit` in place as one undo step of the Terrain stage: what it carries off at `from`, then the
 * region written at `to` and its ground settled (`writeRegion`, `settleRegion`), then the script. A
 * write that throws takes back what went before it. Refuses an edit made before any other change.
 */
export function commitRegionEdit(
  model: MapModel,
  history: History,
  rules: GroundRules,
  edit: RegionEdit,
): void {
  if (model.generation !== edit.generation)
    throw new Error('region: made from other documents than those in place');
  const named: EditStep = { name: edit.step, stage: 'terrain' };
  history.begin(edit.step);
  try {
    const written: Change[] = [];
    try {
      const writes = model.editTerrain(edit.subMap);
      const region = terrainWrites(writes, named, () => {
        const terrain = scopeOf(model, edit.subMap).terrain;
        if (edit.from !== null && edit.objects) {
          const [shape, place] = [shapeOfCells(edit.from), placeOfCells(edit.from)];
          clearRegionObjects(terrain, writes, shape, place);
          clearRegionFish(terrain, writes, shape, place);
        }
        return edit.to === null
          ? null
          : writeRegion(terrain, writes, rules, edit.region, edit.to, edit.objects);
      });
      const change = writes.finish(named);
      if (change !== null) written.push(change);
      if (region !== null) {
        const settling = model.editTerrain(edit.subMap);
        terrainWrites(settling, named, () =>
          settleRegion(scopeOf(model, edit.subMap).terrain, settling, rules, region),
        );
        const settled = settling.finish(named);
        if (settled !== null) written.push(settled);
      }
    } catch (error) {
      // A region edit goes in whole or not at all.
      for (const change of written.reverse()) change.revert();
      throw error;
    }
    for (const change of written) history.record(change);
    commitDocumentEdit(model, history, {
      stage: 'terrain',
      subMap: edit.subMap,
      step: edit.step,
      swaps: [
        { document: 'script', subMap: edit.subMap, base: edit.base, next: edit.script, parts: ['units'] },
      ],
    });
  } finally {
    history.end();
  }
}
