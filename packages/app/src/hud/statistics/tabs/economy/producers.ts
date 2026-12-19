import type { BuildingState, LiveBuilding } from '../../buildings.js';

/** Buildings the "Produces" list names one by one; more fold into one line per building type. */
export const PRODUCERS_LISTED_MOST = 6;

export interface ProducerRow {
  readonly building: LiveBuilding;
  /** The type's name, with the building's number among several of its type (`numbered`). */
  readonly name: string;
}

export interface ProducerGroup {
  readonly type: number;
  readonly name: string;
  readonly working: number;
  readonly rows: readonly ProducerRow[];
}

export type ProducerList =
  | { readonly kind: 'rows'; readonly rows: readonly ProducerRow[] }
  | { readonly kind: 'groups'; readonly groups: readonly ProducerGroup[] };

export function isStopped(state: BuildingState): boolean {
  return state.kind !== 'working' && state.kind !== 'site';
}

/** Stopped first, then sites, then the working ones. */
const STATE_RANK: Readonly<Record<BuildingState['kind'], number>> = {
  noWorker: 0,
  missingInput: 0,
  outputFull: 0,
  stopped: 0,
  site: 1,
  working: 2,
};

const byState = (a: ProducerRow, b: ProducerRow): number =>
  STATE_RANK[a.building.state.kind] - STATE_RANK[b.building.state.kind];

/**
 * The seat's producers of a good as the panel lists them: each building while there are few, else one
 * group per building type, the types with a stopped building first. `buildings` come ascending by id
 * within a type, which numbers them.
 */
export function producerList(
  buildings: readonly LiveBuilding[],
  typeName: (type: number) => string,
  numbered: (name: string, number: number) => string,
): ProducerList {
  const byType = new Map<number, LiveBuilding[]>();
  for (const building of buildings) {
    const list = byType.get(building.type);
    if (list === undefined) byType.set(building.type, [building]);
    else list.push(building);
  }
  const groups = [...byType].map(([type, members]): ProducerGroup => {
    const name = typeName(type);
    const rows = members.map((building, index) => ({
      building,
      name: members.length > 1 ? numbered(name, index + 1) : name,
    }));
    return {
      type,
      name,
      working: members.filter((b) => b.state.kind === 'working').length,
      rows: [...rows].sort(byState),
    };
  });
  if (buildings.length <= PRODUCERS_LISTED_MOST) {
    return { kind: 'rows', rows: groups.flatMap((group) => group.rows).sort(byState) };
  }
  const stopped = (group: ProducerGroup): number =>
    group.rows.some((row) => isStopped(row.building.state)) ? 0 : 1;
  return {
    kind: 'groups',
    groups: groups.sort((a, b) => stopped(a) - stopped(b) || b.rows.length - a.rows.length),
  };
}
