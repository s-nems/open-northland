import { isDeepStrictEqual } from 'node:util';

export type Path = readonly (string | number)[];

/** The coordinate pairs the format's documents hold a node in. */
const PAIRS = [
  ['hx', 'hy'],
  ['x', 'y'],
] as const;
/** Every node of `value`, found by its shape: an object holding a whole number under both keys of a
 *  coordinate pair, wherever it lies. */
export function nodesIn(
  value: unknown,
  path: Path = [],
): { readonly path: Path; readonly keys: readonly string[] }[] {
  if (Array.isArray(value)) return value.flatMap((item, at) => nodesIn(item, [...path, at]));
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Readonly<Record<string, unknown>>;
  const own = PAIRS.filter(([x, y]) => Number.isInteger(record[x]) && Number.isInteger(record[y])).map(
    (keys) => ({ path, keys }),
  );
  return [...own, ...Object.entries(record).flatMap(([key, inner]) => nodesIn(inner, [...path, key]))];
}

/** `path` with every list index as `#`, joined by dots. */
export const pathOf = (path: Path) => path.map((part) => (typeof part === 'number' ? '#' : part)).join('.');

/** The object or list at `path` of `root`. */
function valueAt(root: unknown, path: Path): Readonly<Record<string, number>> {
  let at: unknown = root;
  for (const part of path) at = (at as Readonly<Record<string | number, unknown>>)[part];
  return at as Readonly<Record<string, number>>;
}

/**
 * Whether `moved` is `before` with every node `nodesIn` finds moved by `(dx, dy)` and nothing else
 * changed: the path of the first node that is not, or of `''` when the rest differs; null when it is.
 */
export function movedApart(before: unknown, moved: unknown, dx: number, dy: number): string | null {
  const back = structuredClone(moved);
  for (const { path, keys } of nodesIn(before)) {
    const [x, y] = keys;
    if (x === undefined || y === undefined) throw new Error('a pair of keys');
    const node = valueAt(before, path);
    const there = valueAt(back, path) as Record<string, number>;
    if (there[x] !== (node[x] ?? 0) + dx || there[y] !== (node[y] ?? 0) + dy) return pathOf(path);
    there[x] = node[x] ?? 0;
    there[y] = node[y] ?? 0;
  }
  return isDeepStrictEqual(back, before) ? null : '';
}
