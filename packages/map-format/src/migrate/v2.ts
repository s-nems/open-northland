import type { FormatStep, StepScope } from './steps.js';

const FROM = 1;
/** The id prefix of a route, the fewest nodes one holds, and the id form of the points a format 1
 *  patrol names. */
const ROUTE_PREFIX = 'rt';
const ROUTE_NODES_MIN = 2;
const ROUTE_ID = /^rt([1-9][0-9]*)$/;

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The node of each point of `places`, by id. */
function pointNodes(places: readonly unknown[]): Map<unknown, { hx: number; hy: number }> {
  const nodes = new Map<unknown, { hx: number; hy: number }>();
  for (const place of places) {
    if (!isRecord(place) || place.kind !== 'point') continue;
    const { hx, hy } = place;
    if (typeof hx === 'number' && typeof hy === 'number') nodes.set(place.id, { hx, hy });
  }
  return nodes;
}

/**
 * A script whose `patrol` tasks name a route in place of their `points`: each round becomes a route of
 * its own through the nodes its points stood on, in order, and the points stay. A round that names
 * fewer than two points still standing gets no route, as it named too few points before.
 */
function patrolRoutes(script: Json): Json {
  const { places, computer } = script;
  if (!Array.isArray(places) || !Array.isArray(computer)) return script;
  const nodes = pointNodes(places);
  let taken = 0;
  for (const place of places) {
    const number = isRecord(place) && typeof place.id === 'string' ? ROUTE_ID.exec(place.id)?.[1] : undefined;
    if (number !== undefined) taken = Math.max(taken, Number(number));
  }
  const routes: Json[] = [];
  const lifted = computer.map((seat: unknown) => {
    if (!isRecord(seat) || !Array.isArray(seat.tasks)) return seat;
    const tasks = seat.tasks.map((task: unknown) => {
      if (!isRecord(task) || task.kind !== 'patrol' || !Array.isArray(task.points)) return task;
      const { points, ...rest } = task;
      const round = points.flatMap((point: unknown) => {
        const node = nodes.get(point);
        return node === undefined ? [] : [{ ...node }];
      });
      if (round.length < ROUTE_NODES_MIN) return { ...rest, route: null };
      const id = `${ROUTE_PREFIX}${++taken}`;
      routes.push({ id, kind: 'route', nodes: round });
      return { ...rest, route: id };
    });
    return { ...seat, tasks };
  });
  return { ...script, places: [...places, ...routes], computer: lifted };
}

/** The kind of the line that sends a group, the field its point stood in and the one it stands in. */
const SEND_KIND = 'sendGroup';
const SENT_TO_BEFORE = 'point';
const SENT_TO = 'destination';

/**
 * `value` with every line that sends a group naming where in the field that takes a point or a route.
 * Lines are found wherever they stand, since only a line holds the kind.
 */
function sentTo(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sentTo);
  if (!isRecord(value)) return value;
  const renames = value.kind === SEND_KIND && SENT_TO_BEFORE in value && !(SENT_TO in value);
  return Object.fromEntries(
    Object.entries(value).map(([name, held]) => [
      renames && name === SENT_TO_BEFORE ? SENT_TO : name,
      sentTo(held),
    ]),
  );
}

/** A format 1 script as format 2 holds it, but for its header. */
function liftScript(script: Json): Json {
  const lifted = sentTo(patrolRoutes(script));
  return isRecord(lifted) ? lifted : script;
}

/** Format 2 adds to format 1 (MAP-FORMAT.md "Version" lists what), turns a patrol's points into a
 *  route and stores the point a group is sent to as its `destination`. A header that names another
 *  format is left for the parse stage to refuse. */
function liftScope(scope: StepScope): StepScope {
  return Object.fromEntries(
    Object.entries(scope).map(([name, document]) => {
      if (!isRecord(document) || !isRecord(document.header) || document.header.format !== FROM)
        return [name, document];
      const lifted = name === 'script' ? liftScript(document) : document;
      return [name, { ...lifted, header: { ...document.header, format: FROM + 1 } }];
    }),
  );
}

export const V2_STEP: FormatStep = {
  from: FROM,
  lift: ({ main, subMaps }) => ({
    main: liftScope(main),
    subMaps: new Map([...subMaps].map(([id, scope]) => [id, liftScope(scope)])),
  }),
};
