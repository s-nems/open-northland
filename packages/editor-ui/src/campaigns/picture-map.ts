import { campaignPicture, drawnRoute } from '@open-northland/client-shell/campaign/picture';
import { CAMPAIGN_PLACE_PARTS, type CampaignDocument } from '@open-northland/map-format';
import { button, element, setChildren, setTip, write } from '@open-northland/ui/parts/dom';
import { LEFT_BUTTON } from '../controls/pointer-buttons.js';

/** How far an arrow key moves a point, as a fraction of the picture: an editor design value. */
const KEY_STEP = 0.005;
const ARROWS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -KEY_STEP, y: 0 },
  ArrowRight: { x: KEY_STEP, y: 0 },
  ArrowUp: { x: 0, y: -KEY_STEP },
  ArrowDown: { x: 0, y: KEY_STEP },
};
const PERCENT = 100;
const FALLBACK_ASPECT = 1;

type Mission = CampaignDocument['missions'][number];
/** A place on the picture, in fractions of its sides. */
type Place = { readonly x: number; readonly y: number };

/** The campaign's picture with its missions as points to drag. */
export interface PictureMap {
  readonly element: HTMLElement;
  /** Shows `background`, under `frame` when it is a bare picture. */
  picture(background: string, frame: string | null): void;
  /** Shows the missions in play order, named by `name`. */
  missions(missions: readonly Mission[], name: (mission: Mission) => string): void;
}

const fractions = ({ x, y }: Mission): Place => ({
  x: x / CAMPAIGN_PLACE_PARTS,
  y: y / CAMPAIGN_PLACE_PARTS,
});

/** `moved` is told a point's new place, in fractions of the picture, when the author lets it go. */
export function createPictureMap(tip: string, moved: (map: string, place: Place) => void): PictureMap {
  const root = element('div', 'editor-campaigns__map');
  const holder = element('div', '');
  const routes = element('div', '');
  const points = element('div', '');
  root.append(holder, routes, points);
  let aspect = FALLBACK_ASPECT;
  let shown = '';
  /** Each mission's place as the author sees it, by map id in play order; a drag moves it ahead of the
   *  campaign. */
  const places = new Map<string, Place>();
  const pins = new Map<string, HTMLElement>();

  const drawRoutes = (): void => {
    const stops = [...places.values()];
    routes.replaceChildren(
      ...stops.slice(1).flatMap((to, index) => {
        const from = stops[index];
        // The turns alternate as the game draws them (campaign/map.ts of the menu).
        return from === undefined
          ? []
          : [drawnRoute(from, to, { aspect, turn: index % 2 === 0 ? 1 : -1, reveal: false })];
      }),
    );
  };
  const move = (map: string, { x, y }: Place): void => {
    const place = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    places.set(map, place);
    const point = pins.get(map);
    if (point === undefined) return;
    point.style.left = `${place.x * PERCENT}%`;
    point.style.top = `${place.y * PERCENT}%`;
  };

  const pointOf = (map: string): HTMLElement => {
    const point = button('editor-campaigns__point');
    point.dataset.mapId = map;
    /** Where the point stood when the press on it began. */
    let from: Place | undefined;
    point.addEventListener('pointerdown', (event) => {
      if (event.button !== LEFT_BUTTON) return;
      from = places.get(map);
      point.setPointerCapture(event.pointerId);
    });
    point.addEventListener('pointermove', (event) => {
      if (!point.hasPointerCapture(event.pointerId)) return;
      const box = root.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      move(map, { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
      drawRoutes();
    });
    point.addEventListener('lostpointercapture', () => {
      const at = places.get(map);
      if (at !== undefined && at !== from) moved(map, at);
    });
    point.addEventListener('keydown', (event) => {
      const step = ARROWS[event.key];
      const at = places.get(map);
      if (step === undefined || at === undefined) return;
      event.preventDefault();
      move(map, { x: at.x + step.x, y: at.y + step.y });
      moved(map, places.get(map) ?? at);
    });
    return point;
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
        }),
      );
    },
    missions(missions, name) {
      places.clear();
      const shownPins = missions.map((mission, index) => {
        const { map } = mission;
        const point = pins.get(map) ?? pointOf(map);
        pins.set(map, point);
        const title = name(mission);
        write(point, String(index + 1));
        point.setAttribute('aria-label', `${index + 1}. ${title}`);
        setTip(point, `${title}\n${tip}`);
        move(map, fractions(mission));
        return point;
      });
      // A point that stays keeps the keyboard and a press begun on it.
      setChildren(points, shownPins);
      for (const map of pins.keys()) if (!places.has(map)) pins.delete(map);
      drawRoutes();
    },
  };
}
