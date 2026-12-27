import type { Seat, SubMapId } from '@open-northland/data';
import { MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES, type ScriptDocument } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import { type Change, commitDocumentEdit, type History } from '../../history/index.js';
import {
  type CatalogueText,
  type EditorTerrain,
  type EditStep,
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
  type TerrainEdit,
} from '../../model/index.js';
import { type LeftOut, NOTHING_LEFT_OUT, pastedUnits, seatedOn, seatedUnits } from '../../objects/copies.js';
import { headquartersOf } from '../../players/start-units.js';
import type { HeadquartersTest } from '../../players/starts.js';
import { removalEffects, withoutUnits } from '../../players/unit-removal.js';
import { groundWriteNames, namesFit } from '../dictionary-room.js';
import type { GroundRules } from '../ground-rules.js';
import { inBackground, type RegionBackground, withoutBackground } from './background.js';
import { clearRegionFish, clearRegionObjects, settleRegion, writeRegion } from './ground.js';

type Unit = ScriptDocument['units'][number];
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
  /** „Bez tła” of a paste: the region's background (`regionBackground`), which stays off the map with
   *  what stands on it, so the map keeps its own ground, objects and units there. */
  readonly background?: RegionBackground;
}

/** Why a region edit changes nothing: the region does not fit on the map; the map would hold more
 *  units, family links or shoals than the format takes, or more names than a terrain dictionary; the
 *  units' ids ran out. */
export type RegionRefusal = 'offMap' | 'units' | 'families' | 'shoals' | 'names' | 'noFreeId';

/** What a region edit takes off the map, which the author is told before it lands: the units it puts
 *  others in place of or cuts, the lines that name them (family links, homes, workplaces, crews), the
 *  groups left without a member, and the seats whose start, the first headquarters, goes with them,
 *  with the headquarters that is the start after (null for none). */
interface RegionLosses {
  readonly units: readonly Unit[];
  readonly links: number;
  readonly groups: number;
  readonly starts: readonly { readonly seat: Seat; readonly next: Unit | null }[];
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

/** Whether the terrain's dictionaries have room for every name a paste of `region` may add: its own,
 *  and every pattern and record the ground rules write. */
function regionNamesFit(terrain: EditorTerrain, region: Region, rules: GroundRules): boolean {
  const ground = groundWriteNames(rules);
  return namesFit(terrain, {
    materials: region.names.materials,
    patterns: [...region.names.patterns, ...ground.patterns],
    transitions: [...region.names.transitions, ...ground.transitions],
    objects: region.names.objects,
    roadKinds: region.names.roadKinds,
  });
}

/** What of a region belongs to a seat a map lacks: its units, which stay behind, and its walls and
 *  gates, which lose their owner. */
export type SeatsLacking = Pick<LeftOut, 'seatless' | 'unowned'>;

/** What of `region` belongs to a seat that the seats `seats` lack, wherever it lands. It costs a pass
 *  over the region's units and objects. */
export function seatsLacking(region: Region, seats: ReadonlySet<number>): SeatsLacking {
  return {
    seatless: region.units.filter(({ unit }) => !seatedOn(seats, unit.seat)).length,
    unowned: region.nodes.objects.owner.filter((seat) => seat !== NO_OWNER && !seats.has(seat)).length,
  };
}

/** `region` as it lands on a map of the seats `seats`: a unit of a seat the map lacks stays behind,
 *  with the family links to it (`seatedUnits`), and a wall or gate of such a seat loses its owner. The
 *  region itself where nothing of it belongs to such a seat. */
function landedRegion(
  region: Region,
  seats: ReadonlySet<number>,
): SeatsLacking & { readonly region: Region } {
  const lacking = seatsLacking(region, seats);
  if (lacking.seatless === 0 && lacking.unowned === 0) return { region, ...lacking };
  const seated = seatedUnits(region.units, region.families, seats);
  const owner = region.nodes.objects.owner;
  return {
    region: {
      ...region,
      units: seated.units,
      families: seated.families,
      outsideFamilies: region.outsideFamilies + region.families.length - seated.families.length,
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

/** The units of `region` as copies at `to`, under ids past `taken` (`pastedUnits`); null once the ids
 *  run out. */
function regionCopies(
  region: Region,
  to: RegionPlace,
  taken: readonly string[],
): { readonly units: Unit[]; readonly families: Family[]; readonly left: LeftOut } | null {
  const copied = region.units.map(({ at, unit }) => ({
    unit,
    at: placedNode(to, ...regionSteps(region, at)),
  }));
  const pasted = pastedUnits(copied, region.families, taken);
  if (pasted === null) return null;
  return { ...pasted, left: { ...NOTHING_LEFT_OUT, ...pasted.left, families: region.outsideFamilies } };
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
  // Only a paste leaves a background out: a move carries all it lifted.
  const background = from === null ? (request.background ?? null) : null;
  const moving = from !== null && to !== null;
  const asked = background === null ? request.region : withoutBackground(request.region, background);
  // A move stays on the map it came from, whose units and walls keep a seat the roster lacks.
  const landing = moving
    ? { region: asked, seatless: 0, unowned: 0 }
    : landedRegion(asked, new Set(script.seats.map((entry) => entry.seat)));
  const { region } = landing;
  /** Whether the region takes the map's node at its steps `(u, v)` at `to`. */
  const lands = (u: number, v: number): boolean =>
    holdsNode(region, u, v) && (background === null || !inBackground(region, background, u, v));
  if (to !== null && !placeFits(region, to, terrain)) return { refused: 'offMap' };
  if (to !== null && !regionNamesFit(terrain, region, rules)) return { refused: 'names' };
  const carried = new Set<string>(region.units.map(({ unit }) => unit.id));
  const source = from === null ? null : { shape: shapeOfCells(from), place: placeOfCells(from) };
  // Units leave where the region lands, or where a cut takes it from; a move's own units go along.
  const leaves =
    to === null
      ? source === null
        ? null
        : (hx: number, hy: number) => holdsNode(source.shape, ...stepsOfNode(source.place, hx, hy))
      : (hx: number, hy: number) => lands(...stepsOfNode(to, hx, hy));
  const removed = new Set<string>();
  if (objects && leaves !== null) {
    for (const unit of script.units) {
      if (moving && carried.has(unit.id)) continue;
      if (leaves(unit.hx, unit.hy)) removed.add(unit.id);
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
      const pasted = regionCopies(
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
      ...terrain.fish.flatMap((shoal, index) =>
        lands(...stepsOfNode(to, shoal.hx, shoal.hy)) ? [index] : [],
      ),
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
  const { background: _, ...rest } = request;
  return {
    ...rest,
    ...(background === null ? {} : { background }),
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
          : writeRegion(terrain, writes, rules, edit.region, edit.to, edit.objects, edit.background);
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
