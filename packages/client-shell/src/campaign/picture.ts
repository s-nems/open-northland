import './picture.css';

const SVG = 'http://www.w3.org/2000/svg';
/** The drawing width of a route, in which its dashes are measured; its height follows the picture. */
const ROUTE_WIDTH = 524;
/** Approximates the dotted paths of the original campaign maps, measured by eye off their pictures. */
const DASH_LENGTH = 5;
const DASH_GAP = 7;
const DASH_WIDTH = 2.6;
const EDGE_WIDTH = 4.6;
/** How far a route bows out from the straight line, as a share of its length. */
const BOW = 0.14;
/** How near a route may come to a mission it does not join before it bows to its other side, as a share of
 *  the picture's width: a mission's point and a gap beside it. */
const POINT_CLEARANCE = 0.05;
const CLEARANCE_SAMPLES = 24;

/** A place on a campaign's picture as fractions of its sides. */
export interface PicturePlace {
  readonly x: number;
  readonly y: number;
}

/** A campaign's picture: `frame` lays the game's frame over a bare one, null for a picture that brings
 *  its own. `sized` gets the sides' ratio, width by height, once the picture is known. */
export function campaignPicture(
  background: string,
  frame: string | null,
  sized: (aspect: number) => void,
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'campaign-picture';
  const image = (className: string, url: string): HTMLImageElement => {
    const picture = document.createElement('img');
    picture.className = className;
    picture.alt = '';
    picture.draggable = false;
    if (url !== '') picture.src = url;
    return picture;
  };
  const whole = image('campaign-picture__whole', frame ?? background);
  if (frame !== null) root.append(image('campaign-picture__bare', background));
  const measure = (): void => {
    if (whole.naturalWidth > 0 && whole.naturalHeight > 0) sized(whole.naturalWidth / whole.naturalHeight);
  };
  whole.addEventListener('load', measure);
  measure();
  root.append(whole);
  return root;
}

/** The point a route on a picture `width` by `height` bends towards, on the side `turn` names. */
function bowed(from: PicturePlace, to: PicturePlace, width: number, height: number, turn: 1 | -1) {
  const [ax, ay, bx, by] = [from.x * width, from.y * height, to.x * width, to.y * height];
  return { x: (ax + bx) / 2 - (by - ay) * BOW * turn, y: (ay + by) / 2 + (bx - ax) * BOW * turn };
}

/** The path from one place to another on a picture `width` by `height`, bowed to the side `turn` names. */
export function routePath(
  from: PicturePlace,
  to: PicturePlace,
  width: number,
  height: number,
  turn: 1 | -1,
): string {
  const bend = bowed(from, to, width, height, turn);
  const at = (x: number, y: number): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
  return `M${at(from.x * width, from.y * height)}Q${at(bend.x, bend.y)} ${at(to.x * width, to.y * height)}`;
}

/** The side the route from `places[leg]` to the next place bows to: they alternate, unless that leads the
 *  route over another of the places and the other side keeps clearer of them. */
export function routeTurn(places: readonly PicturePlace[], leg: number, aspect: number): 1 | -1 {
  const usual = leg % 2 === 0 ? 1 : -1;
  const other = usual === 1 ? -1 : 1;
  const from = places[leg];
  const to = places[leg + 1];
  if (from === undefined || to === undefined) return usual;
  const height = 1 / aspect;
  const clearance = (turn: 1 | -1): number => {
    const bend = bowed(from, to, 1, height, turn);
    let nearest = Number.POSITIVE_INFINITY;
    for (let sample = 1; sample < CLEARANCE_SAMPLES; sample++) {
      const t = sample / CLEARANCE_SAMPLES;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
      const x = a * from.x + b * bend.x + c * to.x;
      const y = (a * from.y + c * to.y) * height + b * bend.y;
      for (const [index, place] of places.entries()) {
        if (index === leg || index === leg + 1) continue;
        nearest = Math.min(nearest, Math.hypot(place.x - x, place.y * height - y));
      }
    }
    return nearest;
  };
  const kept = clearance(usual);
  return kept < POINT_CLEARANCE && clearance(other) > kept ? other : usual;
}

let drawnRoutes = 0;

/** The dashed route between two places, for a campaign whose picture brings none; `turn` is its side
 *  ({@link routeTurn}), and `reveal` draws it in from its start. */
export function drawnRoute(
  from: PicturePlace,
  to: PicturePlace,
  { aspect, turn, reveal }: { readonly aspect: number; readonly turn: 1 | -1; readonly reveal: boolean },
): SVGSVGElement {
  const height = ROUTE_WIDTH / aspect;
  const path = routePath(from, to, ROUTE_WIDTH, height, turn);
  const line = (className: string, width: number): SVGPathElement => {
    const drawn = document.createElementNS(SVG, 'path');
    drawn.setAttribute('class', className);
    drawn.setAttribute('d', path);
    drawn.setAttribute('stroke-width', String(width));
    return drawn;
  };
  const dashed = (className: string, width: number): SVGPathElement => {
    const drawn = line(className, width);
    drawn.setAttribute('stroke-dasharray', `${DASH_LENGTH} ${DASH_GAP}`);
    return drawn;
  };
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('class', reveal ? 'campaign-route is-revealing' : 'campaign-route');
  root.setAttribute('viewBox', `0 0 ${ROUTE_WIDTH} ${height}`);
  root.setAttribute('preserveAspectRatio', 'none');
  root.setAttribute('aria-hidden', 'true');
  const dashes = [dashed('campaign-route__edge', EDGE_WIDTH), dashed('campaign-route__dash', DASH_WIDTH)];
  if (!reveal) {
    root.append(...dashes);
    return root;
  }
  const mask = document.createElementNS(SVG, 'mask');
  mask.id = `campaign-route-${++drawnRoutes}`;
  mask.setAttribute('maskUnits', 'userSpaceOnUse');
  const uncovered = line('campaign-route__reveal', EDGE_WIDTH * 2);
  uncovered.setAttribute('pathLength', '1');
  mask.append(uncovered);
  const shown = document.createElementNS(SVG, 'g');
  shown.setAttribute('mask', `url(#${mask.id})`);
  shown.append(...dashes);
  root.append(mask, shown);
  return root;
}
