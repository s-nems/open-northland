import './picture.css';

const SVG = 'http://www.w3.org/2000/svg';
/** The drawing width of a route, in which its dashes are measured; its height follows the picture. */
const ROUTE_WIDTH = 524;
/** Approximates the dotted paths of the original campaign maps, measured by eye off their pictures. */
const DASH_LENGTH = 5;
const DASH_GAP = 7;
const DASH_WIDTH = 2.6;
const EDGE_WIDTH = 4.6;
/** How far a route without places of its own bows out from the straight line, as a share of its length. */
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

/** A mission on the picture; `way` holds the places the route from the one before leads through. */
export interface RouteStop extends PicturePlace {
  readonly way?: readonly PicturePlace[] | undefined;
}
/** A cubic curve from its first place to its last. */
export type RouteStretch = readonly [PicturePlace, PicturePlace, PicturePlace, PicturePlace];

const between = (a: PicturePlace, b: PicturePlace, share: number): PicturePlace => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
});

/** The place at `share` of the stretch. */
export function stretchPlace([a, b, c, d]: RouteStretch, share: number): PicturePlace {
  const [ab, bc, cd] = [between(a, b, share), between(b, c, share), between(c, d, share)];
  return between(between(ab, bc, share), between(bc, cd, share), share);
}

/** One bow from `from` to `to` on the side `turn` names; heights are counted in widths. */
function bow(from: PicturePlace, to: PicturePlace, turn: 1 | -1): RouteStretch {
  const bend = {
    x: (from.x + to.x) / 2 - (to.y - from.y) * BOW * turn,
    y: (from.y + to.y) / 2 + (to.x - from.x) * BOW * turn,
  };
  return [from, between(from, bend, 2 / 3), between(to, bend, 2 / 3), to];
}

/** The bow of the route into `stops[leg + 1]`: the sides alternate, unless that leads the route over
 *  another mission and the other side keeps clearer of them. */
function clearBow(stops: readonly PicturePlace[], leg: number, from: PicturePlace, to: PicturePlace) {
  const others = stops.filter((_, index) => index !== leg && index !== leg + 1);
  const clearance = (route: RouteStretch): number => {
    let nearest = Number.POSITIVE_INFINITY;
    for (let sample = 1; sample < CLEARANCE_SAMPLES; sample++) {
      const at = stretchPlace(route, sample / CLEARANCE_SAMPLES);
      for (const { x, y } of others) nearest = Math.min(nearest, Math.hypot(x - at.x, y - at.y));
    }
    return nearest;
  };
  const turn = leg % 2 === 0 ? 1 : -1;
  const usual = bow(from, to, turn);
  const kept = clearance(usual);
  if (kept >= POINT_CLEARANCE) return usual;
  const other = bow(from, to, turn === 1 ? -1 : 1);
  return clearance(other) > kept ? other : usual;
}

/** A smooth line through `places`: at each inner one it runs along the line between its neighbours. */
function through(places: readonly PicturePlace[]): RouteStretch[] {
  const heading = (index: number): PicturePlace => {
    const before = places[Math.max(0, index - 1)];
    const after = places[Math.min(places.length - 1, index + 1)];
    if (before === undefined || after === undefined) return { x: 0, y: 0 };
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    return { x: (after.x - before.x) / length, y: (after.y - before.y) / length };
  };
  return places.slice(1).flatMap((to, index) => {
    const from = places[index];
    if (from === undefined) return [];
    const reach = Math.hypot(to.x - from.x, to.y - from.y) / 3;
    const [out, home] = [heading(index), heading(index + 1)];
    return [
      [
        from,
        { x: from.x + out.x * reach, y: from.y + out.y * reach },
        { x: to.x - home.x * reach, y: to.y - home.y * reach },
        to,
      ] as const,
    ];
  });
}

/** The route from `stops[leg]` to the next mission on a picture whose sides are as `aspect`, width by
 *  height, in fractions of its sides: through its `way`, a stretch to each place, or in one bow. */
export function routeStretches(
  stops: readonly RouteStop[],
  leg: number,
  aspect: number,
): readonly RouteStretch[] {
  // A curve is shaped as it is seen, with both sides counted in widths.
  const seen = ({ x, y }: PicturePlace): PicturePlace => ({ x, y: y / aspect });
  const placed = ({ x, y }: PicturePlace): PicturePlace => ({ x, y: y * aspect });
  const from = stops[leg];
  const to = stops[leg + 1];
  if (from === undefined || to === undefined) return [];
  const route =
    to.way === undefined || to.way.length === 0
      ? [clearBow(stops.map(seen), leg, seen(from), seen(to))]
      : through([from, ...to.way, to].map(seen));
  return route.map(([a, b, c, d]) => [placed(a), placed(b), placed(c), placed(d)] as const);
}

let drawnRoutes = 0;

/** The dashed route along `stretches`, for a campaign whose picture brings none; `reveal` draws it in from
 *  its start. */
export function drawnRoute(
  stretches: readonly RouteStretch[],
  { aspect, reveal }: { readonly aspect: number; readonly reveal: boolean },
): SVGSVGElement {
  const height = ROUTE_WIDTH / aspect;
  const at = ({ x, y }: PicturePlace): string => `${(x * ROUTE_WIDTH).toFixed(1)} ${(y * height).toFixed(1)}`;
  const path = stretches
    .map(
      ([from, out, home, to], index) =>
        `${index === 0 ? `M${at(from)}` : ''}C${at(out)} ${at(home)} ${at(to)}`,
    )
    .join('');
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
