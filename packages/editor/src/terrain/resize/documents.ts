import type { SubMapId } from '@open-northland/data';
import { HALF_CELLS_PER_CELL, mapHoldsNode } from '@open-northland/data';
import type { Place, RuleId, ScriptDocument, Unit } from '@open-northland/data/map-format';
import {
  type CellSize,
  type EditorDocument,
  movedCell,
  type NodeShift,
  type ResizeFrame,
} from '../../model/index.js';
import { removalEffects, tradedGroupsLeft, withoutUnitsAndTrades } from '../../players/unit-removal.js';
import { withoutPlaces } from '../../rules/script/delete.js';
import { scriptIndex } from '../../rules/script/used-by.js';
import { withoutWeatherArea } from '../weather.js';

type Modules = ScriptDocument['modules'];
type Siege = NonNullable<Modules['siege']>;

/** A place a resize cuts off, the rules whose lines name it and the computer plans' fields that do: each
 *  of those fields goes empty with it. */
interface PlaceLoss {
  readonly place: Place;
  readonly rules: readonly RuleId[];
  readonly planFields: number;
}

/** What the siege loses: all of it when its stronghold is cut off or no target is left, otherwise its
 *  targets cut off, the sea landings of the targets it keeps, and the porters' flag. */
interface SiegeLoss {
  readonly off: boolean;
  readonly targets: number;
  readonly landings: number;
  readonly porters: boolean;
}

/** What a script loses to a resize that cuts. */
export interface ScriptLosses {
  /** The units cut off, in placement order. */
  readonly units: readonly Unit[];
  /** The links the units that stay hold to them: family links, homes, workplaces, crews. */
  readonly links: number;
  /** The trade offers of the groups of buildings the cut leaves without a building. */
  readonly offers: number;
  readonly places: readonly PlaceLoss[];
  /** The weather areas cut down to the map, and those none of which is left. */
  readonly weather: { readonly clipped: number; readonly removed: number };
  readonly siege: SiegeLoss | null;
}

/**
 * `script` moved by `frame` as its terrain moves, a map of `from` cells before: every unit, place,
 * weather area and add-on point at its new node, a weather area that reached an edge at the new edge.
 * What the frame cuts off goes: a unit with every link to it and the offers of a group of buildings it
 * leaves without a building, a place with every field that names it emptied, a weather area cut down
 * to the map or gone when nothing of it is left, a siege target, a sea landing whose ship or shore is
 * cut off, the porters' flag, and the siege whose stronghold is. The add-on that keeps no row goes
 * off. A place the old map did not hold moves on wherever it lands, counted in `strayPlaces`.
 */
export function movedScript(
  script: ScriptDocument,
  from: CellSize,
  frame: ResizeFrame,
  shift: NodeShift,
): { readonly script: ScriptDocument; readonly lost: ScriptLosses; readonly strayPlaces: number } {
  /** Where a node moves to, or null where the frame cuts it off. */
  const move = (hx: number, hy: number) => {
    const at = shift(hx, hy);
    return mapHoldsNode(frame, at.hx, at.hy) ? at : null;
  };
  const cut = new Set<string>();
  const units = script.units.map((unit) => {
    const at = move(unit.hx, unit.hy);
    if (at === null) cut.add(unit.id);
    return at === null ? unit : { ...unit, ...at };
  });
  // A place the old map did not hold already moves on, wherever it lands.
  const cutPlaces = new Set<Place['id']>();
  let strayPlaces = 0;
  const places = script.places.map((place) => {
    const at = shift(place.hx, place.hy);
    if (!mapHoldsNode(from, place.hx, place.hy)) strayPlaces++;
    else if (!mapHoldsNode(frame, at.hx, at.hy)) cutPlaces.add(place.id);
    return { ...place, ...at };
  });
  const index = scriptIndex({ script });
  const placeLosses = script.places
    .filter((place) => cutPlaces.has(place.id))
    .map((place): PlaceLoss => {
      const uses = index.usesOf(place.id);
      const rules = new Set(uses.flatMap((use) => (use.where === 'line' ? [use.rule] : [])));
      return { place, rules: [...rules], planFields: uses.filter((use) => use.where === 'computer').length };
    });
  const lostUnits = script.units.filter((unit) => cut.has(unit.id));
  const { links } = removalEffects(script, cut);
  const traded = tradedGroupsLeft(script, cut);
  const offers = script.groups.reduce(
    (sum, group) =>
      sum + (group.kind === 'buildings' && traded.has(group.id) ? (group.trades?.length ?? 0) : 0),
    0,
  );
  const weather = movedWeather(script, from, frame);
  const modules = movedModules(script.modules, move);
  const moved: ScriptDocument = { ...weather.script, units, places, modules: modules.modules };
  const kept = withoutPlaces(withoutUnitsAndTrades(moved, cut), cutPlaces).script;
  return {
    script: kept,
    lost: {
      units: lostUnits,
      links,
      offers,
      places: placeLosses,
      weather: weather.lost,
      siege: modules.siege,
    },
    strayPlaces,
  };
}

/**
 * One side of a weather area on one axis moved by `shift` nodes from a map of `nodes` to one of `next`:
 * an edge at or past the old map's edge stays as far past the new one, as the original stores a
 * whole-map area one node past its last; an edge within the map moves and is cut down to it. Null for
 * an area that held no node of the old map on this axis or holds none of the new one.
 */
function movedSpan(
  [min, max]: readonly [number, number],
  shift: number,
  nodes: number,
  next: number,
): { readonly min: number; readonly max: number; readonly cut: boolean } | null {
  const [last, nextLast] = [nodes - 1, next - 1];
  // The nodes of the old map the area covers, where they land.
  const [first, end] = [Math.max(min, 0) + shift, Math.min(max, last) + shift];
  if (first > end || end < 0 || first > nextLast) return null;
  return {
    min: min <= 0 ? min : Math.max(first, 0),
    max: max >= last ? max - last + nextLast : Math.min(end, nextLast),
    cut: first < 0 || end > nextLast,
  };
}

/** The script's weather areas moved as the map moves under them: an area the frame cuts is cut down to
 *  the map, an area none of which is left goes. */
function movedWeather(
  script: ScriptDocument,
  from: CellSize,
  frame: ResizeFrame,
): { readonly script: ScriptDocument; readonly lost: ScriptLosses['weather'] } {
  let clipped = 0;
  const gone: number[] = [];
  const weather = script.start.weather.map((area, at) => {
    const x = movedSpan(
      [area.min.hx, area.max.hx],
      frame.west * HALF_CELLS_PER_CELL,
      from.width * HALF_CELLS_PER_CELL,
      frame.width * HALF_CELLS_PER_CELL,
    );
    const y = movedSpan(
      [area.min.hy, area.max.hy],
      frame.north * HALF_CELLS_PER_CELL,
      from.height * HALF_CELLS_PER_CELL,
      frame.height * HALF_CELLS_PER_CELL,
    );
    if (x === null || y === null) {
      gone.push(at);
      return area;
    }
    if (x.cut || y.cut) clipped++;
    return { ...area, min: { hx: x.min, hy: y.min }, max: { hx: x.max, hy: y.max } };
  });
  let next: ScriptDocument = { ...script, start: { ...script.start, weather } };
  // From the last, so each index still names its area.
  for (const at of gone.reverse()) next = withoutWeatherArea(next, at);
  return { script: next, lost: { clipped, removed: gone.length } };
}

/** Where a node moves to, or null where the frame cuts it off. */
type NodeMove = (hx: number, hy: number) => { readonly hx: number; readonly hy: number } | null;

/** The add-ons' points moved, and what the frame cuts off taken out. */
function movedModules(
  modules: Modules,
  move: NodeMove,
): { readonly modules: Modules; readonly siege: SiegeLoss | null } {
  const { siege, ...others } = modules;
  const sieged = siege === undefined ? null : movedSiege(siege, move);
  return {
    modules: { ...others, ...(sieged?.siege == null ? {} : { siege: sieged.siege }) },
    siege: sieged?.lost ?? null,
  };
}

function movedSiege(
  siege: Siege,
  move: NodeMove,
): { readonly siege: Siege | null; readonly lost: SiegeLoss | null } {
  const at = (node: { readonly hx: number; readonly hy: number }) => move(node.hx, node.hy);
  const stronghold = at(siege.stronghold.at);
  let [targetsCut, landingsCut] = [0, 0];
  const targets = siege.attacks.targets.flatMap((target) => {
    const march = at(target.at);
    if (march === null) {
      targetsCut++;
      return [];
    }
    const landings = (target.landings ?? []).flatMap((landing) => {
      const shore = at(landing.at);
      const sea = at(landing.spawn);
      if (shore === null || sea === null) {
        landingsCut++;
        return [];
      }
      return [{ spawn: sea, at: shore }];
    });
    const { landings: _, ...rest } = target;
    return [{ ...rest, at: march, ...(landings.length === 0 ? {} : { landings }) }];
  });
  const flag = siege.porters === undefined ? undefined : at(siege.porters.at);
  const portersCut = flag === null;
  const off = stronghold === null || targets.length === 0;
  const changed = off || targetsCut > 0 || landingsCut > 0 || portersCut;
  const lost = changed ? { off, targets: targetsCut, landings: landingsCut, porters: portersCut } : null;
  if (off || stronghold === null) return { siege: null, lost };
  const { porters, ...rest } = siege;
  return {
    siege: {
      ...rest,
      stronghold: { ...siege.stronghold, at: stronghold },
      attacks: { ...siege.attacks, targets },
      ...(porters === undefined || flag == null ? {} : { porters: { ...porters, at: flag } }),
    },
    lost,
  };
}

/** The intended marks of the editor's document on the cells of the scope `subMap` at their moved
 *  cells; a mark on a cell the frame cuts off goes, and the count of those. */
export function movedMarks(
  editor: EditorDocument,
  subMap: SubMapId | null,
  from: CellSize,
  frame: ResizeFrame,
): { readonly editor: EditorDocument; readonly removed: number } {
  let [removed, changed] = [0, false];
  const intended = editor.intended.flatMap((mark) => {
    const { target } = mark;
    if (target.kind !== 'cell' || (mark.subMap ?? null) !== subMap) return [mark];
    if (target.cell >= from.width * from.height) return [mark];
    const at = movedCell(target.cell, from, frame);
    changed = true;
    if (at === null) {
      removed++;
      return [];
    }
    return [{ ...mark, target: { kind: 'cell' as const, cell: at } }];
  });
  return { editor: changed ? { ...editor, intended } : editor, removed };
}
