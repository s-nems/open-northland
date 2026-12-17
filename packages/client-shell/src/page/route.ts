/** `checkout` names a mode a checkout adds through the app's `src/custom/routes.ts`. */
export type RouteId =
  | 'checkout'
  | 'shot'
  | 'scene'
  | 'anim'
  | 'icons'
  | 'sounds'
  | 'relay'
  | 'editor'
  | 'map'
  | 'menu';

/** The app's mode table names a query's route; until it is installed every query names the menu. */
let nameRoute: (params: URLSearchParams) => RouteId = () => 'menu';

/** The app installs its mode table's namer before anything that records a route can run. */
export function installRouteNamer(namer: (params: URLSearchParams) => RouteId): void {
  nameRoute = namer;
}

/** The route `params` selects, as the app's mode table names it. */
export function routeIdOf(params: URLSearchParams): RouteId {
  return nameRoute(params);
}
