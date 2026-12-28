import {
  campaignPicture,
  drawnRoute,
  type PicturePlace,
  routeStretches,
  stretchPlace,
} from '@open-northland/client-shell/campaign/picture';
import { type CampaignDocument, MAX_ROUTE_PLACES, missionPlace } from '@open-northland/map-format';
import { button, element, setChildren, setTip, write } from '@open-northland/ui/parts/dom';
import { LEFT_BUTTON } from '../controls/pointer-buttons.js';
import type { EditorMessages } from '../i18n/index.js';

/** How far an arrow key moves a point, as a fraction of the picture: an editor design value. */
const KEY_STEP = 0.005;
const ARROWS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -KEY_STEP, y: 0 },
  ArrowRight: { x: KEY_STEP, y: 0 },
  ArrowUp: { x: 0, y: -KEY_STEP },
  ArrowDown: { x: 0, y: KEY_STEP },
};
/** How far, in screen pixels, a press may slip and still be a click: an editor design value. */
const CLICK_SLIP = 3;
const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);
const PERCENT = 100;
const FALLBACK_ASPECT = 1;
const DRAGGING = 'is-dragging';

type Mission = CampaignDocument['missions'][number];
/** Where a mission stands and the places its route leads through, in fractions of the picture's sides. */
type Stop = { place: PicturePlace; way: PicturePlace[] };

/** What the author did on the picture, in fractions of its sides, told once they let go. */
export interface PictureMapChanges {
  moved(map: string, place: PicturePlace): void;
  /** The route into mission `map` now leads through `way`. */
  routed(map: string, way: readonly PicturePlace[]): void;
}

/** The campaign's picture with its missions and the bends of their routes as points to drag. */
export interface PictureMap {
  readonly element: HTMLElement;
  /** Shows `background`, under `frame` when it is a bare picture. */
  picture(background: string, frame: string | null): void;
  /** Shows the missions in play order, named by `name`. */
  missions(missions: readonly Mission[], name: (mission: Mission) => string): void;
}

const inside = (fraction: number): number => Math.min(1, Math.max(0, fraction));

export function createPictureMap(words: EditorMessages['campaigns'], changes: PictureMapChanges): PictureMap {
  const root = element('div', 'editor-campaigns__map');
  const holder = element('div', '');
  const routes = element('div', '');
  const bends = element('div', '');
  const points = element('div', '');
  root.append(holder, routes, bends, points);
  let aspect = FALLBACK_ASPECT;
  let shown = '';
  /** Each mission as the author sees it, by map id in play order; a drag moves it ahead of the campaign. */
  const stops = new Map<string, Stop>();
  const pins = new Map<string, HTMLElement>();
  /** The pointer holding a point. What would draw the points anew waits until it lets go. */
  let holding: number | null = null;
  let waiting: (() => void) | null = null;

  const stretchesInto = (leg: number) =>
    routeStretches(
      [...stops.values()].map(({ place, way }) => ({ ...place, way })),
      leg,
      aspect,
    );
  const drawRoutes = (): void => {
    routes.replaceChildren(
      ...[...stops.keys()]
        .slice(1)
        .map((_, leg) => drawnRoute(stretchesInto(leg), { aspect, reveal: false })),
    );
  };
  const stand = (point: HTMLElement, { x, y }: PicturePlace): void => {
    point.style.left = `${x * PERCENT}%`;
    point.style.top = `${y * PERCENT}%`;
  };

  /** Lets the author drag `point`, or step it with the arrow keys. `follow` puts it at a place on the way,
   *  `done` is told once it was let go somewhere else. */
  const draggable = (
    point: HTMLElement,
    at: () => PicturePlace | undefined,
    follow: (place: PicturePlace) => void,
    done: () => void,
  ): void => {
    const lead = ({ x, y }: PicturePlace): void => {
      const place = { x: inside(x), y: inside(y) };
      follow(place);
      stand(point, place);
      drawRoutes();
    };
    let pressed = { x: 0, y: 0 };
    let dragged = false;
    point.addEventListener('pointerdown', (event) => {
      if (event.button !== LEFT_BUTTON || holding !== null) return;
      holding = event.pointerId;
      dragged = false;
      pressed = { x: event.clientX, y: event.clientY };
      point.setPointerCapture(event.pointerId);
    });
    point.addEventListener('pointermove', (event) => {
      if (!point.hasPointerCapture(event.pointerId)) return;
      const box = root.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const slip = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
      if (!dragged && slip <= CLICK_SLIP) return;
      dragged = true;
      root.classList.add(DRAGGING);
      lead({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    });
    point.addEventListener('lostpointercapture', (event) => {
      if (event.pointerId !== holding) return;
      holding = null;
      root.classList.remove(DRAGGING);
      const late = waiting;
      waiting = null;
      // A finished drag changes the campaign, which draws it whole.
      if (dragged) done();
      else late?.();
      dragged = false;
    });
    point.addEventListener('keydown', (event) => {
      const step = ARROWS[event.key];
      const from = at();
      if (step === undefined || from === undefined) return;
      event.preventDefault();
      lead({ x: from.x + step.x, y: from.y + step.y });
      done();
    });
  };

  const pointOf = (map: string): HTMLElement => {
    const point = button('editor-campaigns__point');
    point.dataset.mapId = map;
    draggable(
      point,
      () => stops.get(map)?.place,
      (place) => {
        const stop = stops.get(map);
        if (stop !== undefined) stop.place = place;
      },
      () => {
        const stop = stops.get(map);
        if (stop !== undefined) changes.moved(map, stop.place);
      },
    );
    return point;
  };

  /** A dot on the route into mission `map`: the place `index` of its way, or with `fresh` the middle of the
   *  stretch before that place, which a drag puts into the way. */
  const bendOf = (
    map: string,
    stop: Stop,
    index: number,
    stood: PicturePlace,
    fresh: boolean,
  ): HTMLElement => {
    const bend = button(`editor-campaigns__bend${fresh ? ' is-fresh' : ''}`);
    const tip = fresh ? words.bendTip : words.routeTip;
    let held = !fresh;
    if (!fresh) bend.dataset.bend = `${map} ${index}`;
    bend.setAttribute('aria-label', tip);
    setTip(bend, tip);
    stand(bend, stood);
    draggable(
      bend,
      () => (held ? stop.way[index] : stood),
      (place) => {
        stop.way.splice(index, held ? 1 : 0, place);
        held = true;
        bend.dataset.bend = `${map} ${index}`;
      },
      () => changes.routed(map, stop.way),
    );
    if (fresh) return bend;
    const remove = (): void => {
      pins.get(map)?.focus();
      changes.routed(
        map,
        stop.way.filter((_, at) => at !== index),
      );
    };
    bend.addEventListener('dblclick', remove);
    bend.addEventListener('keydown', (event) => {
      if (!REMOVE_KEYS.has(event.key)) return;
      event.preventDefault();
      remove();
    });
    return bend;
  };
  const drawBends = (): void => {
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && bends.contains(active) ? active.dataset.bend : undefined;
    bends.replaceChildren(
      ...[...stops].slice(1).flatMap(([map, stop], leg) => {
        const middles =
          stop.way.length >= MAX_ROUTE_PLACES
            ? []
            : stretchesInto(leg).map((stretch, index) =>
                bendOf(map, stop, index, stretchPlace(stretch, 1 / 2), true),
              );
        return [...middles, ...stop.way.map((place, index) => bendOf(map, stop, index, place, false))];
      }),
    );
    // The dots are made anew after every change; the keyboard stays on the one it moved.
    if (focused === undefined) return;
    [...bends.children]
      .find((bend): bend is HTMLElement => bend instanceof HTMLElement && bend.dataset.bend === focused)
      ?.focus();
  };

  const show = (missions: readonly Mission[], name: (mission: Mission) => string): void => {
    stops.clear();
    const shownPins = missions.map((mission, index) => {
      const { map } = mission;
      const { way = [], ...place } = missionPlace(mission);
      stops.set(map, { place, way });
      const point = pins.get(map) ?? pointOf(map);
      pins.set(map, point);
      const title = name(mission);
      write(point, String(index + 1));
      point.setAttribute('aria-label', `${index + 1}. ${title}`);
      setTip(point, `${title}\n${words.pointTip}`);
      stand(point, place);
      return point;
    });
    // A point that stays keeps the keyboard and a press begun on it.
    setChildren(points, shownPins);
    for (const map of pins.keys()) if (!stops.has(map)) pins.delete(map);
    drawRoutes();
    drawBends();
  };

  return {
    element: root,
    picture(background, frame) {
      const key = `${background}\n${frame ?? ''}`;
      if (key === shown) return;
      shown = key;
      holder.replaceChildren(
        campaignPicture(background, frame, (sides) => {
          aspect = sides;
          root.style.aspectRatio = String(sides);
          drawRoutes();
          if (holding === null) drawBends();
          else waiting ??= drawBends;
        }),
      );
    },
    missions(missions, name) {
      if (holding === null) show(missions, name);
      else waiting = () => show(missions, name);
    },
  };
}
