import {
  addRouteNode,
  moveRouteNode,
  type NewPlace,
  type RouteRefusal,
  removeRouteNode,
  routeOf,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type RouteId,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { Tile } from '@open-northland/world-view/picking';
import type { RouteMark } from '../marks/layer.js';
import { type RouteHit, type RouteSpot, routeHit } from '../marks/route-hit.js';
import type { GuardedPick } from '../marks/rule-marks.js';
import type { MapPickDeps, PlaceTexts } from './map-picks.js';
import { openNameDialog } from './name-dialog.js';

/** The nodes a route tool works on, and what each gesture does to them: null once done, or why not. */
interface RouteNodes {
  nodes(): readonly RouteSpot[];
  moved(index: number, node: RouteSpot): void;
  added(index: number, node: RouteSpot): RouteRefusal | null;
  removed(index: number): RouteRefusal | null;
  /** A click on the last node without a drag: the drawing is done. Absent where a click there does
   *  nothing. */
  readonly finished?: () => void;
}

/** The node the author holds: one of the route's moved, or a new one put in at `index`. */
interface Grab {
  readonly index: number;
  readonly fresh: boolean;
  /** Where the press landed, which a release on the same node makes a click. */
  readonly pressed: RouteSpot;
}

const spotOf = (at: Tile): RouteSpot => ({ hx: at.col, hy: at.row });
const sameSpot = (a: RouteSpot, b: RouteSpot): boolean => a.hx === b.hx && a.hy === b.hy;

/**
 * The gestures of a route on the armed map, for a route being drawn and one being edited alike: a press
 * on a node takes it and the release puts it down, a press on a leg puts a node in there, a press on
 * open ground adds one at the end, and Alt with a click on a node takes it away. The route follows the
 * pointer as its mark while a node is held.
 */
function routeGestures(
  deps: MapPickDeps,
  label: string,
  route: RouteNodes,
  /** Whether the gestures rest, as while a dialog names the route. */
  rests: () => boolean = () => false,
): Pick<GuardedPick, 'drag' | 'dragging' | 'dropped' | 'picked' | 'hovering' | 'mouse'> & { draw(): void } {
  const words = deps.words.route;
  let grab: Grab | null = null;
  /** The node under the pointer, the last one on the map. */
  let over: RouteSpot | null = null;
  const refuse = (refused: RouteRefusal | null): void => {
    if (refused === 'routeFull') deps.toast(formatMessage(words.full, { count: ROUTE_NODES_MAX }));
    if (refused === 'routeShort') deps.toast(formatMessage(words.short, { count: ROUTE_NODES_MIN }));
  };
  const hitAt = (at: RouteSpot): RouteHit | null => routeHit(route.nodes(), at);
  /** The route as it would stand were the held node put down where the pointer is. */
  const held = (): { readonly nodes: readonly RouteSpot[]; readonly index: number | null } => {
    const nodes = route.nodes();
    if (grab === null || over === null) {
      const hit = over === null ? null : hitAt(over);
      return { nodes, index: hit?.kind === 'node' ? hit.index : null };
    }
    const { index, fresh, pressed } = grab;
    if (fresh) return { nodes: [...nodes.slice(0, index), over, ...nodes.slice(index)], index };
    // A press may land beside the node it takes, which stays until the pointer leaves that spot.
    const moved = sameSpot(over, pressed) ? undefined : over;
    return { nodes: nodes.map((each, at) => (at === index ? (moved ?? each) : each)), index };
  };
  const draw = (): void => {
    const { nodes, index } = held();
    const mark: RouteMark = { kind: 'route', nodes, label, lit: true, held: index };
    deps.marks.preview(nodes.length === 0 ? null : mark);
  };
  const hint = (): string => {
    const nodes = route.nodes();
    if (nodes.length === 0) return words.hover.first;
    const hit = over === null ? null : hitAt(over);
    if (hit?.kind === 'node') {
      const ends = route.finished !== undefined && hit.index === nodes.length - 1;
      return formatMessage(ends ? words.hover.last : words.hover.node, { number: hit.index + 1 });
    }
    if (hit?.kind === 'leg')
      return formatMessage(words.hover.leg, { from: hit.after + 1, to: hit.after + 2 });
    return words.hover.add;
  };
  return {
    mouse: words.hover.add,
    // A drag of any length is a gesture of its own, so the release always lands.
    drag: 'range',
    dragging(at) {
      if (grab !== null || rests()) return;
      const pressed = spotOf(at);
      const hit = hitAt(pressed);
      const index = hit === null ? route.nodes().length : hit.kind === 'node' ? hit.index : hit.after + 1;
      grab = { index, fresh: hit?.kind !== 'node', pressed };
      over = pressed;
      draw();
    },
    dropped() {
      grab = null;
      draw();
    },
    picked(at, _size, press) {
      const taken = grab;
      grab = null;
      if (taken === null) return;
      const to = over ?? spotOf(at);
      const clicked = sameSpot(to, taken.pressed);
      if (taken.fresh) refuse(route.added(taken.index, to));
      else if (clicked && press.alt) refuse(route.removed(taken.index));
      else if (clicked && taken.index === route.nodes().length - 1 && route.finished !== undefined)
        route.finished();
      else if (!clicked) route.moved(taken.index, to);
      draw();
    },
    hovering(at, offMap) {
      if (rests()) return null;
      if (at !== null && !offMap) over = spotOf(at);
      else if (grab === null) over = null;
      draw();
      return hint();
    },
    draw,
  };
}

/**
 * „Narysuj na mapie nową trasę”: the map arms and every click adds a node, which a drag
 * moves and Alt with a click takes away again. Enter, „Zakończ trasę” or a click on the last node, as
 * the second click of a double click is, ends the drawing, and a dialog names the route; Esc in the
 * dialog goes back to the drawing. A drawing the author leaves any other way (Esc on the map, the right
 * button, another pick, another rule) goes to `made` as left, under the name proposed or, were that
 * taken meanwhile, the first free one; a toast says so where `made` kept it, which a recipe's field and
 * a computer plan's row do not. One of too few points leaves nothing made. `made` makes the route and
 * answers whether it kept it; `ended` follows once the pick ended either way.
 */
export function pickRoute(
  deps: MapPickDeps,
  texts: PlaceTexts,
  made: (place: NewPlace, name: string, left: boolean) => boolean,
  ended: () => void,
  keepsView = false,
): void {
  const { words } = deps;
  let nodes: RouteSpot[] = [];
  let naming: { close(): void } | null = null;
  const drawn = (): boolean => nodes.length >= ROUTE_NODES_MIN;
  const make = (name: string, left: boolean): boolean => {
    const kept = made({ kind: 'route', nodes: nodes.map(({ hx, hy }) => ({ hx, hy })) }, name, left);
    ended();
    return kept;
  };
  const keptName = (): string => {
    let name = texts.proposed;
    for (let number = 1; deps.taken('route', name); number += 1)
      name = formatMessage(words.proposedPlaces.route, { number });
    return name;
  };
  const finish = (): void => {
    if (naming !== null) return;
    if (!drawn()) {
      deps.toast(formatMessage(words.route.short, { count: ROUTE_NODES_MIN }));
      return;
    }
    let named = false;
    naming = openNameDialog({
      title: words.nameTitles.route,
      label: words.nameLabel,
      proposed: texts.proposed,
      confirm: words.adds.route,
      cancel: words.cancel,
      scale: deps.scale(),
      taken: (name) => deps.taken('route', name),
      words: { ...words.typed, taken: words.taken },
      named: (name) => {
        named = true;
        deps.marks.preview(null);
        // The pick is done before the route is made, which changes the script it was armed for.
        deps.map.release();
        make(name, false);
      },
      closed: () => {
        deps.dialog(null);
        if (!named) naming = null;
      },
    });
    deps.dialog(naming);
  };
  const gestures = routeGestures(
    deps,
    texts.proposed,
    {
      nodes: () => nodes,
      moved(index, node) {
        nodes = nodes.map((each, at) => (at === index ? node : each));
      },
      added(index, node) {
        if (nodes.length >= ROUTE_NODES_MAX) return 'routeFull';
        nodes = [...nodes.slice(0, index), node, ...nodes.slice(index)];
        return null;
      },
      removed(index) {
        nodes = nodes.filter((_, at) => at !== index);
        return null;
      },
      finished: finish,
    },
    () => naming !== null,
  );
  const { draw, ...pick } = gestures;
  deps.map.arm({
    ...pick,
    purpose: words.route.banner,
    detail: texts.detail,
    end: words.route.finish,
    // With too few points to finish, the button leaves the drawing as Esc does.
    done: () => (drawn() ? finish() : deps.map.cancel()),
    enter: finish,
    keepsView,
    stays: true,
    cancelled: () => {
      deps.marks.preview(null);
      naming?.close();
      if (!drawn()) {
        ended();
        return;
      }
      const name = keptName();
      if (make(name, true)) deps.toast(formatMessage(words.route.kept, { name }));
    },
  });
}

/** What an edit of a route on the map reads and writes beside the map. */
export interface RouteEditDeps {
  readonly script: () => ScriptDocument;
  /** Commit an edit of the script as one undo step. */
  readonly commit: (edit: ScriptEdit) => void;
  readonly ended: () => void;
}

/**
 * „Edytuj na mapie” of route `id`, named `label`: the map stays armed until „Zakończ” or
 * Esc, and each gesture is one undo step. The edit goes on through undo and redo of its own steps and
 * ends on any other change of the script, or once the route is gone.
 */
export function editRoute(
  deps: MapPickDeps,
  id: RouteId,
  label: string,
  texts: Pick<PlaceTexts, 'purpose' | 'detail'>,
  editing: RouteEditDeps,
): void {
  /** The scripts this edit has stood on, the one it was armed on first. */
  const session = new Set<ScriptDocument>([editing.script()]);
  const commit = (edit: ScriptEdit): void => {
    deps.map.own(() => editing.commit(edit));
    session.add(editing.script());
  };
  const held = (): boolean => editing.script().places.some((place) => place.id === id);
  const { draw, ...pick } = routeGestures(deps, label, {
    nodes: () => (held() ? routeOf(editing.script(), id).nodes : []),
    moved(index, node) {
      commit(moveRouteNode(editing.script(), id, index, node));
    },
    added(index, node) {
      const edit = addRouteNode(editing.script(), id, index, node);
      if (edit.refused === null) commit(edit);
      return edit.refused;
    },
    removed(index) {
      const edit = removeRouteNode(editing.script(), id, index);
      if (edit.refused === null) commit(edit);
      return edit.refused;
    },
  });
  deps.map.arm({
    ...pick,
    purpose: texts.purpose,
    detail: texts.detail,
    end: deps.words.endPick,
    stays: true,
    continuous: true,
    keeps: () => {
      const kept = held() && session.has(editing.script());
      // An undo or a redo moved the route under the mark drawn of it.
      if (kept) draw();
      return kept;
    },
    cancelled: () => {
      deps.marks.preview(null);
      editing.ended();
    },
  });
  draw();
}
