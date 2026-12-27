import { campaignPicture, drawnRoute } from '@open-northland/client-shell/campaign/picture';
import { CAMPAIGN_PLACE_PARTS, type CampaignDocument } from '@open-northland/map-format';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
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

/** The campaign's picture with its missions as points to drag. */
export interface PictureMap {
  readonly element: HTMLElement;
  /** Shows `background`, under `frame` when it is a bare picture. */
  picture(background: string, frame: string | null): void;
  /** Shows the missions in play order, named by `name`. */
  missions(missions: readonly Mission[], name: (mission: Mission) => string): void;
}

const fractions = ({ x, y }: Mission): { x: number; y: number } => ({
  x: x / CAMPAIGN_PLACE_PARTS,
  y: y / CAMPAIGN_PLACE_PARTS,
});

/** `moved` is told a point's new place, in fractions of the picture, when the author lets it go. */
export function createPictureMap(
  tip: string,
  moved: (map: string, place: { readonly x: number; readonly y: number }) => void,
): PictureMap {
  const root = element('div', 'editor-campaigns__map');
  const holder = element('div', '');
  const routes = element('div', '');
  const points = element('div', '');
  root.append(holder, routes, points);
  let aspect = FALLBACK_ASPECT;
  let shown = '';
  let places: { x: number; y: number }[] = [];

  const drawRoutes = (): void =>
    routes.replaceChildren(
      ...places.slice(1).flatMap((to, index) => {
        const from = places[index];
        // The turns alternate as the game draws them (campaign/map.ts of the menu).
        return from === undefined
          ? []
          : [drawnRoute(from, to, { aspect, turn: index % 2 === 0 ? 1 : -1, reveal: false })];
      }),
    );
  const stand = (point: HTMLElement, { x, y }: { readonly x: number; readonly y: number }): void => {
    point.style.left = `${x * PERCENT}%`;
    point.style.top = `${y * PERCENT}%`;
  };

  const pointOf = (mission: Mission, index: number, name: string): HTMLElement => {
    const point = button('editor-campaigns__point');
    write(point, String(index + 1));
    point.dataset.mapId = mission.map;
    point.setAttribute('aria-label', `${index + 1}. ${name}`);
    setTip(point, `${name}\n${tip}`);
    stand(point, fractions(mission));
    const move = (place: { readonly x: number; readonly y: number }): void => {
      const kept = { x: Math.min(1, Math.max(0, place.x)), y: Math.min(1, Math.max(0, place.y)) };
      places[index] = kept;
      stand(point, kept);
      drawRoutes();
    };
    const place = (): { x: number; y: number } => places[index] ?? fractions(mission);
    point.addEventListener('pointerdown', (event) => {
      if (event.button !== LEFT_BUTTON) return;
      point.setPointerCapture(event.pointerId);
    });
    point.addEventListener('pointermove', (event) => {
      if (!point.hasPointerCapture(event.pointerId)) return;
      const box = root.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      move({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    });
    point.addEventListener('lostpointercapture', () => {
      const at = place();
      const from = fractions(mission);
      if (at.x !== from.x || at.y !== from.y) moved(mission.map, at);
    });
    point.addEventListener('keydown', (event) => {
      const step = ARROWS[event.key];
      if (step === undefined) return;
      event.preventDefault();
      const { x, y } = place();
      move({ x: x + step.x, y: y + step.y });
      moved(mission.map, place());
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
      const held = document.activeElement;
      const focused = held instanceof HTMLElement && points.contains(held) ? held.dataset.mapId : undefined;
      places = missions.map(fractions);
      points.replaceChildren(...missions.map((mission, index) => pointOf(mission, index, name(mission))));
      drawRoutes();
      if (focused !== undefined)
        points.querySelector<HTMLElement>(`[data-map-id="${CSS.escape(focused)}"]`)?.focus();
    },
  };
}
