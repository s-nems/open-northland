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

/** The path from one place to another on a picture `width` by `height`, bowed to the side `turn` names. */
export function routePath(
  from: PicturePlace,
  to: PicturePlace,
  width: number,
  height: number,
  turn: 1 | -1,
): string {
  const [ax, ay, bx, by] = [from.x * width, from.y * height, to.x * width, to.y * height];
  const middleX = (ax + bx) / 2 - (by - ay) * BOW * turn;
  const middleY = (ay + by) / 2 + (bx - ax) * BOW * turn;
  const at = (value: number): string => value.toFixed(1);
  return `M${at(ax)} ${at(ay)}Q${at(middleX)} ${at(middleY)} ${at(bx)} ${at(by)}`;
}

let drawnRoutes = 0;

/** The dashed route between two places, for a campaign whose picture brings none; `turn` alternates from
 *  route to route, and `reveal` draws it in from its start. */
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
