import { hexDistanceBetween } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { Camera, ElevationField, WorldRenderer } from '@open-northland/render';
import { overlayPostsWithin, signpostOverlayIndex } from '@open-northland/render/data';
import {
  components,
  type NodeGridAnswer,
  positionOfNode,
  type ReachArea,
  type SignpostReachPost,
  type SignpostReachView,
  type WorldSnapshot,
} from '@open-northland/sim';
import { createLastAnswerCache } from '@open-northland/world/session/last-answer-cache';
import { type NodeGridProbe, nodeGridProbe, sameGridAnswer } from '@open-northland/world/session/probe-views';
import {
  createSignpostMapOverlay,
  type SignpostMapOverlay,
} from '@open-northland/world-view/map-overlays/signposts';
import type { MapOverlayControls } from '@open-northland/world-view/map-overlays/toolbar';
import type { Tile } from '@open-northland/world-view/picking';
import { makeSignpostOverlaySource } from '@open-northland/world-view/placement/overlay';
import { Container } from 'pixi.js';
import type { ShownWorld } from './drawn-world.js';
import type { EditorWorldHost } from './world/index.js';

/** The entity id and the network the held signpost stands as in its own overlay: no world entity and
 *  no network of the game has a negative number. */
const HELD_POST_ID = -1;
const HELD_NETWORK = -1;
/** The held signpost's reach, in the pale of the game's placement rim, so it parts from the networks
 *  of its seat's colour it is laid among. */
const HELD_REACH = 0xfff4d0;

/** What the game tells its player of the node a held signpost is over: whether a player of the seat
 *  could raise one there, undefined while the answer is on its way, and the hex distance of the seat's
 *  nearest signpost when it stands closer than the game's spacing, else null. */
export interface SignpostSpot {
  readonly fits: boolean | undefined;
  readonly near: number | null;
}

/** A signpost held for `seat` over node `at`, null off the map. */
export interface HeldSignpost {
  readonly seat: number;
  readonly at: Tile | null;
}

/**
 * The game's signpost overlay on the editor's map: „Drogowskazy” shows every seat's networks, and a held
 * signpost its seat's, the ground where a player of the seat could not raise one dimmed as the game's
 * placement dims it, and its own reach round the node it is over. A seat's networks take the seat's
 * colour. The world the view shows answers through its worker, as a match's host answers its view, and
 * each drawing is the game's own, bounded by the screen as the game bounds it.
 */
export interface SignpostAids {
  /** „Drogowskazy” on the view bar. */
  showAll(on: boolean): void;
  /** Hold a signpost, or put it down with null: what the game tells a player of the node it is over,
   *  null while none is held or it is off the map. */
  hold(held: HeldSignpost | null): SignpostSpot | null;
  /** Calls `listener` once an answer the held signpost's spot reads lands; the returned function stops
   *  it. */
  listen(listener: () => void): () => void;
  /** Draw the frame; `shown` false hides it all, as the clean view does. */
  frame(shown: boolean): void;
  dispose(): void;
}

export interface SignpostAidsDeps {
  readonly renderer: Pick<WorldRenderer, 'addViewMarks' | 'updatePlacementOverlay'>;
  /** The screen the camera looks through, in px. */
  readonly screen: { readonly width: number; readonly height: number };
  readonly camera: () => Camera;
  readonly world: () => ShownWorld;
  readonly host: Pick<EditorWorldHost, 'ask' | 'buildOf' | 'expectQuestions'>;
  /** The map in cells. */
  readonly mapSize: { readonly width: number; readonly height: number };
  readonly elevation: ElevationField;
  readonly ownerColour: (seat: number) => number;
}

/** A seat's networks as the game's overlay reads them, which reads only the posts' reach. */
function reachView(seat: number, build: number, posts: readonly SignpostReachPost[]): SignpostReachView {
  return { key: String(build), player: seat, posts, doors: new Map(), settlements: [] };
}

/** The held signpost as a world of its own, which the game's overlay draws as a standing post. */
function heldWorld(seat: number, at: Tile): WorldSnapshot {
  const parts = {
    Position: positionOfNode(at.col, at.row),
    Owner: { player: seat },
    Signpost: { links: [] },
  };
  return { tick: 0, entities: [{ id: HELD_POST_ID, components: parts }], events: [] };
}

const sameNode = (a: Tile | null, b: Tile | null): boolean => a?.col === b?.col && a?.row === b?.row;
const NO_SEATS: ReadonlySet<number> = new Set();

export function createSignpostAids(deps: SignpostAidsDeps): SignpostAids {
  const { host, mapSize, elevation } = deps;
  // The game's overlay places itself in screen px by the camera. Among the world's marks, over the
  // sprites and under the editor's own marks, it is drawn in world px, so this layer takes the camera
  // back out.
  const layer = new Container();
  deps.renderer.addViewMarks(layer);
  const overlay = (
    state: MapOverlayControls,
    reach: (seat: number) => SignpostReachView | null,
    colour: () => number,
  ): SignpostMapOverlay =>
    createSignpostMapOverlay(layer, state, mapSize, elevation, reach, () => [], colour);
  let all = false;
  let held: HeldSignpost | null = null;
  let frames = 0;
  /** The number of the build the view shows, which every answer about it names. */
  const shownBuild = (): number | undefined => host.buildOf(deps.world().world);

  /** Each seat's networks: the build shown when they were last asked for, and the newest answer. */
  const networks = new Map<
    number,
    { asked: number | undefined; landed: { readonly build: number; readonly view: SignpostReachView } | null }
  >();
  const networksOf = (seat: number): SignpostReachView | null => {
    const build = shownBuild();
    let entry = networks.get(seat);
    if (entry === undefined || entry.asked !== build) {
      const asking = { asked: build, landed: entry?.landed ?? null };
      networks.set(seat, asking);
      entry = asking;
      host.ask({ about: 'networks', seat }).then(
        ({ build: answered, answer }) => {
          if (answered !== null && answer !== null && (asking.landed?.build ?? answered) <= answered)
            asking.landed = { build: answered, view: reachView(seat, answered, answer) };
        },
        (error: unknown) =>
          diag.warn('content', "the editor world's signposts went unanswered", { error: String(error) }),
      );
    }
    // An answer of another build names other entities.
    const { landed } = entry;
    return landed !== null && landed.build === build ? landed.view : null;
  };
  const seatOverlays = new Map<
    number,
    { readonly state: MapOverlayControls; readonly drawn: SignpostMapOverlay }
  >();
  /** Make `seat`'s overlay the first time it shows, in the seat's colour. */
  const seatOverlay = (seat: number): void => {
    if (seatOverlays.has(seat)) return;
    const state: MapOverlayControls = { active: null };
    seatOverlays.set(seat, { state, drawn: overlay(state, networksOf, () => deps.ownerColour(seat)) });
  };
  /** The seats owning a signpost in a snapshot, read once per snapshot. */
  let seatsFrom: { readonly snapshot: WorldSnapshot; readonly seats: ReadonlySet<number> } | null = null;
  const seatsOf = (snapshot: WorldSnapshot): ReadonlySet<number> => {
    if (seatsFrom?.snapshot !== snapshot) {
      const seats = new Set<number>();
      for (const post of signpostOverlayIndex(snapshot).posts.values()) seats.add(post.player);
      seatsFrom = { snapshot, seats };
    }
    return seatsFrom.seats;
  };

  // Where a player of the held seat could raise a signpost, asked per area of the screen as a match's
  // placement asks its host; each answer's key names its build, so a later world's never reads as the same.
  const grids = createLastAnswerCache<NodeGridAnswer | null>({ tick: () => frames, same: sameGridAnswer });
  const erect = (seat: number): NodeGridProbe =>
    nodeGridProbe(
      grids,
      `s${seat}`,
      (area) =>
        host
          .ask({ about: 'erect', seat, area })
          .then(({ build, answer }) =>
            answer === null ? null : { ...answer, key: `${build}:${answer.key}` },
          ),
      () => String(shownBuild()),
    );
  const bands = new Map<number, ReturnType<typeof makeSignpostOverlaySource>>();
  const bandOf = (seat: number): ReturnType<typeof makeSignpostOverlaySource> => {
    let band = bands.get(seat);
    if (band === undefined) {
      band = makeSignpostOverlaySource(
        { signpost: () => erect(seat) },
        { fogView: () => null },
        mapSize,
        seat,
      );
      bands.set(seat, band);
    }
    return band;
  };
  let banded = false;

  // The held signpost's reach, asked per node it is over and drawn as the game draws a post's.
  let reachAsked: { readonly build: number | undefined; readonly at: Tile } | null = null;
  let reachLanded: { readonly at: Tile; readonly area: ReachArea } | null = null;
  let heldDrawn: {
    readonly area: ReachArea;
    readonly seat: number;
    readonly snapshot: WorldSnapshot;
  } | null = null;
  let heldReach: SignpostReachView | null = null;
  const heldState: MapOverlayControls = { active: null };
  const heldOverlay = overlay(
    heldState,
    () => heldReach,
    () => HELD_REACH,
  );
  const askReach = (at: Tile): void => {
    const build = shownBuild();
    if (reachAsked !== null && reachAsked.build === build && sameNode(reachAsked.at, at)) return;
    reachAsked = { build, at };
    host.ask({ about: 'reachAt', hx: at.col, hy: at.row }).then(
      ({ answer }) => {
        if (answer !== null) reachLanded = { at, area: answer };
      },
      (error: unknown) =>
        diag.warn('content', "the editor world's signpost reach went unanswered", { error: String(error) }),
    );
  };

  /** The hex distance of the seat's signpost nearest `at` closer than the game's spacing; null for none. */
  const nearest = (seat: number, at: Tile): number | null => {
    const spacing = components.SIGNPOST_SPACING_NODES;
    const index = signpostOverlayIndex(deps.world().snapshot);
    const box = {
      minX: at.col - spacing,
      maxX: at.col + spacing,
      minY: at.row - spacing,
      maxY: at.row + spacing,
    };
    let near: number | null = null;
    for (const post of overlayPostsWithin(index, seat, box)) {
      const distance = hexDistanceBetween(post.hx, post.hy, at.col, at.row);
      if (distance < spacing && (near === null || distance < near)) near = distance;
    }
    return near;
  };

  /** Questions come while a signpost is held, or while „Drogowskazy” shows a map that has any. */
  const tellUse = (): void =>
    host.expectQuestions(held !== null || (all && seatsOf(deps.world().snapshot).size > 0));

  const listeners = new Set<() => void>();
  let heardVersion = grids.version;

  return {
    showAll(on) {
      all = on;
    },
    hold(next) {
      held = next;
      tellUse();
      if (next === null || next.at === null) return null;
      askReach(next.at);
      const fits = erect(next.seat).at(next.at.col, next.at.row);
      return { fits: fits === null ? undefined : fits, near: nearest(next.seat, next.at) };
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    frame(shown) {
      frames += 1;
      tellUse();
      const camera = deps.camera();
      const zoom = camera.scale ?? 1;
      layer.scale.set(1 / zoom);
      layer.position.set(-camera.offsetX / zoom, -camera.offsetY / zoom);
      const { snapshot } = deps.world();
      const owning = all ? seatsOf(snapshot) : NO_SEATS;
      for (const seat of owning) seatOverlay(seat);
      if (held !== null) seatOverlay(held.seat);
      for (const [seat, { state, drawn }] of seatOverlays) {
        state.active = shown && (owning.has(seat) || held?.seat === seat) ? 'signposts' : null;
        drawn.update(snapshot, camera, deps.screen, seat, null);
      }
      // The ground the held seat could not raise a signpost on, as the game's placement dims it.
      const band =
        shown && held !== null ? bandOf(held.seat)(camera, deps.screen.width, deps.screen.height) : null;
      if (band !== null || banded) deps.renderer.updatePlacementOverlay(band);
      banded = band !== null;
      // The held signpost's reach once the answer for the node it is over landed.
      const at = held?.at ?? null;
      const reach =
        held !== null && at !== null && sameNode(reachLanded?.at ?? null, at) ? reachLanded : null;
      if (
        held !== null &&
        reach !== null &&
        (heldDrawn?.area !== reach.area || heldDrawn.seat !== held.seat)
      ) {
        heldDrawn = { area: reach.area, seat: held.seat, snapshot: heldWorld(held.seat, reach.at) };
        heldReach = reachView(held.seat, HELD_NETWORK, [
          { id: HELD_POST_ID, group: HELD_NETWORK, area: reach.area },
        ]);
      }
      heldState.active = shown && reach !== null ? 'signposts' : null;
      if (heldDrawn !== null)
        heldOverlay.update(heldDrawn.snapshot, camera, deps.screen, heldDrawn.seat, null);
      // The spot's verdict follows the ground's answers as they land.
      if (grids.version !== heardVersion) {
        heardVersion = grids.version;
        if (held !== null) for (const listener of listeners) listener();
      }
    },
    dispose() {
      listeners.clear();
      grids.dispose();
      for (const { drawn } of seatOverlays.values()) drawn.dispose();
      heldOverlay.dispose();
      if (banded) deps.renderer.updatePlacementOverlay(null);
      layer.destroy();
    },
  };
}
