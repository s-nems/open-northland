import { hexDistanceBetween, NAMED_SEAT_PLAYER } from '@open-northland/data';
import {
  firstNode,
  groupMembers,
  placeAtStart,
  placeSize,
  type ScriptIndex,
  usedThings,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type Group,
  idNumber,
  isPointOrArea,
  type NodePlace,
  type Place,
  type Route,
  type RuleId,
  type ScriptDocument,
  type Unit,
} from '@open-northland/map-format';
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../i18n/index.js';
import type { NodeGrid, NodeRange } from '../layers/range.js';
import type { MapNames } from '../reading/names.js';
import { shownLabel } from '../reading/names.js';
import type { BannerPick, MapPick } from '../shell/map/armed.js';
import { type MapPlace, nodePlace, placeAround, type ShowPlace } from '../shell/map/show-on-map.js';
import { areaRuns, runsBox, squareRuns } from './coverage.js';
import { type MapMarks, type MemberMark, NO_MARKS, type PlaceMark, type RouteMark } from './layer.js';
import type { PlanPreview } from './plan-marks.js';

/** The map the Reguły stage draws its marks on and picks places and members from. */
export interface RulesMap {
  /** Show `marks` in place of the ones shown before. */
  show(marks: MapMarks): void;
  /** Draw `mark`, a place picked, typed or drawn now, apart from the others; null for none. */
  preview(mark: PlaceMark | RouteMark | null): void;
  /** Draw `plan`, one the author rests on elsewhere, in place of the plans picked; null for none. */
  previewPlan(plan: PlanPreview | null): void;
  /** Bring node `(hx, hy)` into view where the map does not show it. */
  reveal(hx: number, hy: number): void;
  /** Bring the nodes of `box` wholly into view where the map does not show them, zooming out as far as
   *  the view's range allows when they do not fit. */
  fit(box: NodeRange): void;
  /** Whether the view shows any node of `box`. */
  shows(box: NodeRange): boolean;
  /** Hold the view as it stands; what it gives brings that view back. */
  keepView(): () => void;
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  showPlace: ShowPlace;
  /** Arm the map for `pick`, ending any pick armed before. */
  arm(pick: MapPick): void;
  /** The node of the landscape object drawn under the pointer at `(clientX, clientY)`; null for none. */
  objectAt(clientX: number, clientY: number): Tile | null;
  /** End the armed pick as cancelled. */
  cancel(): void;
  /** End the armed pick once its owner is done with it, without calling it cancelled. */
  release(): void;
  /** The colour the map gives an owner. */
  ownerColour(player: number): number;
}

/** A pick of the stage: `keeps` says whether it stays armed through a change of the script it did not
 *  make itself, an undo or a redo; without it, any such change ends it. */
export interface GuardedPick extends BannerPick {
  readonly keeps?: () => boolean;
}

/** The map as the stage's picks use it: a pick lasts while the rule, the tab and the script it was armed
 *  for stay, unless the pick made the change itself or keeps through it. */
export interface GuardedMap extends RulesMap {
  arm(pick: GuardedPick): void;
  /** Run `change`, an edit the armed pick makes, which keeps it armed. */
  own(change: () => void): void;
  /** Cancel the armed pick once what it was armed for changed. */
  check(): void;
}

/**
 * `map` with its picks bound to the script and to `context` (the open rule, the tab, the thing chosen):
 * a pick armed for one rule's line never lands in another rule, in a line that moved, or in a group an
 * undo took away.
 */
export function guardPicks(
  map: RulesMap,
  script: () => ScriptDocument,
  context: () => readonly unknown[],
): GuardedMap {
  let armedFor: { readonly script: ScriptDocument; readonly context: readonly unknown[] } | null = null;
  let keeps: (() => boolean) | undefined;
  let owning = false;
  const same = (a: readonly unknown[], b: readonly unknown[]): boolean =>
    a.length === b.length && a.every((each, at) => each === b[at]);
  const snapshot = () => ({ script: script(), context: context() });
  const cancel = (): void => {
    armedFor = null;
    map.cancel();
  };
  return {
    show: (marks) => map.show(marks),
    preview: (mark) => map.preview(mark),
    previewPlan: (plan) => map.previewPlan(plan),
    reveal: (hx, hy) => map.reveal(hx, hy),
    fit: (box) => map.fit(box),
    shows: (box) => map.shows(box),
    keepView: () => map.keepView(),
    showPlace: (place) => map.showPlace(place),
    ownerColour: (player) => map.ownerColour(player),
    objectAt: (clientX, clientY) => map.objectAt(clientX, clientY),
    arm(pick) {
      const { enter } = pick;
      map.arm({
        ...pick,
        picked(at, size, press) {
          if (!pick.stays) armedFor = null;
          pick.picked(at, size, press);
        },
        ...(enter === undefined
          ? {}
          : {
              enter(at) {
                if (!pick.stays) armedFor = null;
                enter(at);
              },
            }),
        cancelled() {
          armedFor = null;
          pick.cancelled();
        },
      });
      keeps = pick.keeps;
      armedFor = snapshot();
    },
    cancel,
    release() {
      armedFor = null;
      map.release();
    },
    own(change) {
      owning = true;
      try {
        change();
      } finally {
        owning = false;
        if (armedFor !== null) armedFor = snapshot();
      }
    },
    check() {
      if (armedFor === null || owning) return;
      if (!same(armedFor.context, context())) cancel();
      else if (armedFor.script !== script()) {
        if (keeps?.() === true) armedFor = snapshot();
        else cancel();
      }
    },
  };
}

/** Node `(hx, hy)`, or the nearest node of the map for one off it, as a box of one node. */
function nodeBox(hx: number, hy: number, nodes: NodeGrid): NodeRange {
  const x = Math.min(nodes.width - 1, Math.max(0, hx));
  const y = Math.min(nodes.height - 1, Math.max(0, hy));
  return { x0: x, x1: x, y0: y, y1: y };
}

/** Bring node `(hx, hy)` into view, or the nearest node of the map for one off it. */
export function revealNode(map: Pick<RulesMap, 'reveal'>, nodes: NodeGrid, hx: number, hy: number): void {
  const { x0, y0 } = nodeBox(hx, hy, nodes);
  map.reveal(x0, y0);
}

/** A place's size and spot, as a mark draws it. */
type Spot = Pick<PlaceMark, 'kind' | 'hx' | 'hy' | 'size'>;

/** The nodes an area or a square of `spot` covers on the map; null for a point, or for one wholly off
 *  the map. */
function coveredBox(spot: Spot, nodes: NodeGrid): NodeRange | null {
  const centre = { hx: spot.hx, hy: spot.hy };
  if (spot.kind === 'area') return runsBox(areaRuns(centre, spot.size, nodes));
  if (spot.kind === 'square') return runsBox(squareRuns(centre, spot.size, nodes));
  return null;
}

const spotOf = (place: NodePlace): Spot => ({
  kind: place.kind,
  hx: place.hx,
  hy: place.hy,
  size: placeSize(place),
});

/** The box that holds the nodes of a route, each off the map at the nearest node of it. */
function routeBox(route: Pick<Route, 'nodes'>, nodes: NodeGrid): NodeRange {
  const boxes = route.nodes.map(({ hx, hy }) => nodeBox(hx, hy, nodes));
  return {
    x0: Math.min(...boxes.map((box) => box.x0)),
    x1: Math.max(...boxes.map((box) => box.x1)),
    y0: Math.min(...boxes.map((box) => box.y0)),
    y1: Math.max(...boxes.map((box) => box.y1)),
  };
}

/** The nodes `place` covers on the map, or the nearest node of the map for one off it; the nodes a
 *  route leads through and all between them. */
export function placeBox(place: Place, nodes: NodeGrid): NodeRange {
  if (place.kind === 'route') return routeBox(place, nodes);
  return coveredBox(spotOf(place), nodes) ?? nodeBox(place.hx, place.hy, nodes);
}

/** A place's mark as the view shows it: a point's node, or the nodes an area or a square covers. */
export function markPlace(spot: Spot, nodes: NodeGrid): MapPlace {
  const covered = coveredBox(spot, nodes);
  return covered === null
    ? nodePlace(spot.hx, spot.hy)
    : { kind: 'nodes', box: covered, centre: { hx: spot.hx, hy: spot.hy } };
}

export function mapPlaceOf(place: Place, nodes: NodeGrid): MapPlace {
  if (place.kind !== 'route') return markPlace(spotOf(place), nodes);
  return { kind: 'nodes', box: routeBox(place, nodes), centre: firstNode(place) };
}

/** How far from a place's centre, in hexes, a click on the map still lands on its mark, an editor
 *  design value: its diamond covers about one node either way. */
const MARK_REACH_HEXES = 1;

/** The unit kinds a dot marks round; the others are squares. */
const ROUND_KINDS: ReadonlySet<string> = new Set(['person', 'monster', 'animal']);

/** A place as its mark shows it: its size, and its name or, without one, where it lies. */
function placeMark(place: NodePlace, label: string, lit: boolean): PlaceMark {
  return { kind: place.kind, hx: place.hx, hy: place.hy, size: placeSize(place), label, lit };
}

/** A place's mark, a route's among them. */
function markOf(place: Place, label: string, lit: boolean): PlaceMark | RouteMark {
  return place.kind === 'route'
    ? { kind: 'route', nodes: place.nodes, label, lit }
    : placeMark(place, label, lit);
}

/** `marks` as the map takes them: the routes apart from the places that stand on one node. */
function sorted(marks: readonly (PlaceMark | RouteMark)[]): Pick<MapMarks, 'places' | 'routes'> {
  return {
    places: marks.filter((mark) => mark.kind !== 'route'),
    routes: marks.filter((mark) => mark.kind === 'route'),
  };
}

/** What the map shows in place of the open rule's places while another tab is open, or a recipe's form
 *  while no rule is: the places of the recipe's form, the place or the group chosen, or nothing. */
export type TabMarks =
  | { readonly kind: 'places'; readonly places: readonly (PlaceMark | RouteMark)[] }
  | { readonly kind: 'place'; readonly place: Place }
  | { readonly kind: 'group'; readonly group: Group }
  | { readonly kind: 'none' };

export interface RuleMarksDeps {
  readonly map: RulesMap;
  readonly index: ScriptIndex;
  readonly names: MapNames;
  readonly script: () => ScriptDocument;
  readonly words: EditorMessages['rules'];
  /** How a place without a name reads. */
  readonly where: (place: Place) => string;
  /** The map's lattice, which a place or member brought into view is held inside. */
  readonly nodes: NodeGrid;
}

/** What the map shows for the Reguły stage, kept up to date. */
export interface RuleMarks {
  /** Show the places and groups of rule `id`, none for null. */
  showRule(id: RuleId | null): void;
  /** Show rule `id`'s places and groups lit in place of what shows, while the author rests on it
   *  elsewhere; null shows what showed before. */
  hoverRule(id: RuleId | null): void;
  /** The place whose mark, drawn now, stands at node `(hx, hy)`; null for none. */
  placeAt(hx: number, hy: number): Place | null;
  /** Bring the first place or placed member rule `id` names into view, unless the view shows one of
   *  them already. */
  frameRule(id: RuleId): void;
  /** Show `mark` lit beside them: a place being picked or typed, a range being typed, a route being
   *  drawn; null for none. */
  preview(mark: PlaceMark | RouteMark | null): void;
  /** Light group `id`'s members while they are picked; null for none. */
  lightGroup(id: string | null): void;
  /** Light place or group `id`, which the author rests on in a list, apart from the rest; null, or an
   *  id of neither, for none. */
  peek(id: string | null): void;
  /** Bring place `id`, or group `id`'s first placed member, into view where the view does not show it. */
  bring(id: string): void;
  /** What shows `id` on the map as „Pokaż na mapie” does: a place framed, or the placed members of a
   *  group; null for any other value and for a group with none placed. */
  shower(id: unknown): (() => void) | null;
  /** Show `marks` in place of the rule's, or with null the rule's again. */
  showTab(marks: TabMarks | null): void;
}

/** The placed units of each group, read again only when the units change. */
export function membersByGroup(): (units: ScriptDocument['units']) => ReadonlyMap<string, readonly Unit[]> {
  let held: ScriptDocument['units'] | undefined;
  let byGroup: ReadonlyMap<string, readonly Unit[]> = new Map();
  return (units) => {
    if (units !== held) {
      held = units;
      byGroup = groupMembers(units);
    }
    return byGroup;
  };
}

/**
 * The open rule's places and the placed members of its groups on the map (a
 * selected rule draws its places at once, labelled with their names), and what a pick or a typed value
 * shows while it is made, which the map draws apart. The marks are made again only when the rule, the
 * script, the lit group or the form's points changed.
 */
export function createRuleMarks(deps: RuleMarksDeps): RuleMarks {
  let rule: RuleId | null = null;
  let hovered: RuleId | null = null;
  /** The places with their own mark drawn now. */
  let drawnPlaces: readonly Place[] = [];
  let lit: string | null = null;
  /** The group the author rests on in a list, lit over `lit`. */
  let peeked: string | null = null;
  let tab: TabMarks | null = null;
  let drawnFrom: readonly unknown[] = [];
  const membersOf = membersByGroup();
  const groupName = (group: Group): string =>
    shownLabel(group.label) ?? formatMessage(deps.words.slots.groupNumber, { number: idNumber(group.id) });

  /** The member each group's name stands on, kept while it stays a member so the name does not jump as
   *  members come and go. */
  const named = new Map<string, string>();
  /** The placed members of `groups`, those of `litGroup` lit. */
  const members = (groups: readonly Group[], litGroup: string | null): MemberMark[] => {
    const byGroup = membersOf(deps.script().units);
    return groups.flatMap((group) => {
      const placed = byGroup.get(group.id) ?? [];
      const held = named.get(group.id);
      const holder = placed.some((unit) => unit.id === held) ? held : placed[0]?.id;
      if (holder !== undefined) named.set(group.id, holder);
      return placed.map((unit) => ({
        hx: unit.hx,
        hy: unit.hy,
        round: ROUND_KINDS.has(unit.kind),
        colour: deps.map.ownerColour(unit.seat === 'wild' ? NAMED_SEAT_PLAYER : unit.seat),
        label: unit.id === holder ? groupName(group) : null,
        lit: group.id === litGroup,
      }));
    });
  };

  /** A place as it stands when the map starts, which is where it is drawn. */
  const standing = (place: Place): Place => placeAtStart(place, deps.script().units);
  const placeLabel = (place: Place): string => shownLabel(place.label) ?? deps.where(place);
  /** The marks of a chosen place: its own, and one on each node a seat has of its own in a place each
   *  seat has one of, named after the seat. */
  const placeMarks = (place: Place): (PlaceMark | RouteMark)[] => {
    const label = placeLabel(place);
    const own = markOf(standing(place), label, true);
    if (!isPointOrArea(place) || place.perSeat !== true || place.follows !== undefined) return [own];
    return [
      own,
      ...(place.seatNodes ?? []).map(({ seat, hx, hy }) =>
        placeMark({ ...place, hx, hy }, `${label} · ${deps.names.seatText(seat)}`, true),
      ),
    ];
  };
  /** The marks of `shown`, a tab's own. */
  const tabMarks = (shown: TabMarks): MapMarks => {
    switch (shown.kind) {
      case 'places':
        return shown.places.length === 0 ? NO_MARKS : { ...sorted(shown.places), members: [] };
      case 'place':
        return { ...sorted(placeMarks(shown.place)), members: [] };
      case 'group':
        return { places: [], routes: [], members: members([shown.group], shown.group.id) };
      case 'none':
        return NO_MARKS;
    }
  };

  /** What a tab's marks are drawn from, the same while a tab shows the same thing anew. */
  const tabSource = (shown: TabMarks | null): unknown => {
    switch (shown?.kind) {
      case undefined:
        return null;
      case 'places':
        return shown.places;
      case 'place':
        return shown.place;
      case 'group':
        return shown.group;
      case 'none':
        return shown.kind;
    }
  };

  const draw = (): void => {
    const hovering = hovered !== null && deps.index.rule(hovered) !== undefined ? hovered : null;
    const from = [rule, deps.script(), peeked ?? lit, tabSource(tab), hovering];
    if (from.every((each, at) => each === drawnFrom[at])) return;
    drawnFrom = from;
    if (tab !== null && hovering === null) {
      drawnPlaces = tab.kind === 'place' ? [standing(tab.place)] : [];
      deps.map.show(tabMarks(tab));
      return;
    }
    const shownRule = hovering ?? rule;
    const places: (PlaceMark | RouteMark)[] = [];
    const named: Place[] = [];
    const groups: Group[] = [];
    const things =
      shownRule === null || deps.index.rule(shownRule) === undefined
        ? []
        : usedThings(deps.index, deps.names, shownRule);
    for (const thing of things) {
      if (thing.kind === 'group') groups.push(thing.group);
      else {
        places.push(markOf(standing(thing.place), placeLabel(thing.place), hovering !== null));
        named.push(standing(thing.place));
      }
    }
    drawnPlaces = named;
    const lighting = peeked ?? lit;
    const litGroup = lighting === null ? undefined : deps.names.group(lighting);
    if (litGroup !== undefined && !groups.includes(litGroup)) groups.push(litGroup);
    const shown = groups.length === 0 ? [] : members(groups, lighting);
    deps.map.show(
      places.length === 0 && shown.length === 0 ? NO_MARKS : { ...sorted(places), members: shown },
    );
  };

  return {
    showRule(id) {
      rule = id;
      draw();
    },
    hoverRule(id) {
      hovered = id;
      draw();
    },
    placeAt(hx, hy) {
      let nearest: { readonly place: Place; readonly hexes: number } | null = null;
      for (const place of drawnPlaces) {
        for (const node of place.kind === 'route' ? place.nodes : [place]) {
          const hexes = hexDistanceBetween(node.hx, node.hy, hx, hy);
          if (hexes <= MARK_REACH_HEXES && (nearest === null || hexes < nearest.hexes))
            nearest = { place, hexes };
        }
      }
      return nearest?.place ?? null;
    },
    frameRule(id) {
      if (deps.index.rule(id) === undefined) return;
      const byGroup = membersOf(deps.script().units);
      const boxes = usedThings(deps.index, deps.names, id).flatMap((thing) =>
        thing.kind === 'place'
          ? [placeBox(standing(thing.place), deps.nodes)]
          : (byGroup.get(thing.group.id) ?? []).map((unit) => nodeBox(unit.hx, unit.hy, deps.nodes)),
      );
      // The marks of a rule can lie all over the map: one in view is enough, else the first its lines
      // name stands for them.
      const [first] = boxes;
      if (first !== undefined && !boxes.some((box) => deps.map.shows(box))) deps.map.fit(first);
    },
    preview: (mark) => deps.map.preview(mark),
    lightGroup(id) {
      lit = id;
      draw();
    },
    peek(id) {
      const place = id === null ? undefined : deps.names.place(id);
      const group = id === null ? undefined : deps.names.group(id);
      deps.map.preview(place === undefined ? null : markOf(standing(place), placeLabel(place), true));
      peeked = group?.id ?? null;
      draw();
    },
    bring(id) {
      const group = deps.names.group(id);
      const first = group === undefined ? undefined : membersOf(deps.script().units).get(group.id)?.[0];
      const place = deps.names.place(id);
      const at = place === undefined ? first : firstNode(standing(place));
      if (at !== undefined) revealNode(deps.map, deps.nodes, at.hx, at.hy);
    },
    showTab(marks) {
      tab = marks;
      draw();
    },
    shower(id) {
      if (typeof id !== 'string') return null;
      const place = deps.names.place(id);
      if (place !== undefined) return () => deps.map.showPlace(mapPlaceOf(standing(place), deps.nodes));
      const group = deps.names.group(id);
      const members = group === undefined ? undefined : membersOf(deps.script().units).get(group.id);
      const shown = members === undefined ? null : placeAround(members);
      return shown === null ? null : () => deps.map.showPlace(shown);
    },
  };
}
