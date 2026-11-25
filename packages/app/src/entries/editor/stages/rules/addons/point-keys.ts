/** The keys of the siege form's points, which name each point's control and mark the points the form
 *  filled in that the author has not set yet. */
export const KEEP_POINT = 'keepPoint';
export const PORTER_POINT = 'porterPoint';
export const marchKey = (target: number): string => `targets.${target}.march`;
export const landingsKey = (target: number): string => `landings-${target}`;
export const landingKey = (target: number, row: number, side: 'sea' | 'shore'): string =>
  `${landingsKey(target)}.${row}.${side}`;

const MARCH = /^targets\.(\d+)\.march$/;
const LANDING = /^landings-(\d+)\.(\d+)\.(sea|shore)$/;

/** `keys` after target `target` was deleted: its points go, and each later target's move up one. */
export function afterTargetDeleted(keys: ReadonlySet<string>, target: number): Set<string> {
  const next = new Set<string>();
  for (const key of keys) {
    const march = MARCH.exec(key);
    const landing = LANDING.exec(key);
    const owner = Number(march?.[1] ?? landing?.[1] ?? Number.NaN);
    if (Number.isNaN(owner) || owner < target) next.add(key);
    else if (owner > target && march !== null) next.add(marchKey(owner - 1));
    else if (owner > target && landing !== null)
      next.add(landingKey(owner - 1, Number(landing[2]), landing[3] === 'sea' ? 'sea' : 'shore'));
  }
  return next;
}

/** `keys` after landing `row` of target `target` was deleted: its points go, and each later landing's
 *  move up one. */
export function afterLandingDeleted(keys: ReadonlySet<string>, target: number, row: number): Set<string> {
  const next = new Set<string>();
  for (const key of keys) {
    const landing = LANDING.exec(key);
    if (landing === null || Number(landing[1]) !== target || Number(landing[2]) < row) {
      next.add(key);
      continue;
    }
    const at = Number(landing[2]);
    if (at > row) next.add(landingKey(target, at - 1, landing[3] === 'sea' ? 'sea' : 'shore'));
  }
  return next;
}

/** `keys` after row `row` of `table` was deleted, where a key names a row as `<table>.<row>.<rest>`: its
 *  keys go, and each later row's move up one. */
export function afterRowDeleted(keys: ReadonlySet<string>, table: string, row: number): Set<string> {
  const prefix = `${table}.`;
  const next = new Set<string>();
  for (const key of keys) {
    const [at, ...rest] = key.startsWith(prefix) ? key.slice(prefix.length).split('.') : [];
    const index = Number(at);
    if (at === undefined || !Number.isInteger(index) || index < row) next.add(key);
    else if (index > row) next.add([table, index - 1, ...rest].join('.'));
  }
  return next;
}
