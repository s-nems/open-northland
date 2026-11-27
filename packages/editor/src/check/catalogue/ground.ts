import { GROUND_LAND, GROUND_WATER, type GroundLattice, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { continentLabels, NO_CONTINENT } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { headquartersOf } from '../../players/start-units.js';
import type { HeadquartersTest } from '../../players/starts.js';
import type { Finding } from '../checker.js';
import { finding, mainSubject } from './finding.js';

/** The units that stand on land: a vehicle may be a ship. */
const ON_LAND: ReadonlySet<string> = new Set(['person', 'animal', 'building', 'signpost']);

/** The cell that holds node `(hx, hy)` of a map `width` cells wide: an odd row's nodes sit half a
 *  cell on. */
function cellOf(hx: number, hy: number, width: number): number {
  const row = Math.floor(hy / HALF_CELLS_PER_CELL);
  return row * width + Math.floor((hx - (row % HALF_CELLS_PER_CELL)) / HALF_CELLS_PER_CELL);
}

/** The main map's ground as its checks read it: its lattice of node kinds (`groundLatticeOf`) and the
 *  continents of its nodes, each a pass over the whole map that a holder makes once a terrain. */
export interface MapGround {
  readonly lattice: GroundLattice;
  continents(): Uint32Array;
}

/** The ground of a `width x height`-cell terrain of `lattice`, its continents made once asked for. */
export function mapGround(lattice: GroundLattice, width: number, height: number): MapGround {
  let labels: Uint32Array | null = null;
  return {
    lattice,
    continents: () =>
      (labels ??= continentLabels(lattice.kinds, width * HALF_CELLS_PER_CELL, height * HALF_CELLS_PER_CELL)),
  };
}

/**
 * The checks of the main map's ground: fish shoals off the water, units on ground they cannot stand
 * on, as a stroke can leave them, and starts of the seats in use that stand on a land apart from the
 * most of them, or on a scrap of land too small to be one.
 */
export function groundFindings(
  map: MapContent,
  ground: MapGround,
  isHeadquarters: HeadquartersTest,
): Finding[] {
  const { lattice } = ground;
  const { terrain, script } = map.main;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const kindAt = (hx: number, hy: number): number | undefined => lattice.kinds[hy * nodeWidth + hx];
  const findings: Finding[] = [];
  for (const shoal of terrain.fish) {
    if (kindAt(shoal.hx, shoal.hy) === GROUND_WATER) continue;
    const subject = mainSubject({ kind: 'cell', cell: cellOf(shoal.hx, shoal.hy, terrain.width) });
    const to = { kind: 'map', stage: 'objects' } as const;
    findings.push({
      ...finding(map, 'objects.fishOffWater', subject, { key: 'objects.fishOffWater' }, to),
      node: { hx: shoal.hx, hy: shoal.hy },
    });
  }
  for (const unit of script.units) {
    // A crew rides its vehicle, a ship on the water.
    const aboard = unit.kind === 'person' && unit.crews !== undefined;
    if (!ON_LAND.has(unit.kind) || aboard || kindAt(unit.hx, unit.hy) === GROUND_LAND) continue;
    const to = { kind: 'unit', unit: unit.id, stage: unit.seat === 'wild' ? 'objects' : 'players' } as const;
    const subject = mainSubject({ kind: 'id', id: unit.id });
    findings.push({
      ...finding(map, 'objects.unitOffLand', subject, { key: 'objects.unitOffLand' }, to),
      node: { hx: unit.hx, hy: unit.hy },
    });
  }
  findings.push(...startsApart(map, ground, isHeadquarters));
  return findings;
}

/** The starts of the seats in use on a land apart from the land most starts share. */
function startsApart(map: MapContent, ground: MapGround, isHeadquarters: HeadquartersTest): Finding[] {
  const { terrain, script } = map.main;
  const starts = script.seats.flatMap((entry) => {
    const headquarters =
      entry.type === 'none' ? undefined : headquartersOf(script.units, entry.seat, isHeadquarters);
    return headquarters === undefined ? [] : [{ seat: entry.seat, hx: headquarters.hx, hy: headquarters.hy }];
  });
  if (starts.length < 2) return [];
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const labels = ground.continents();
  const landOf = (start: { readonly hx: number; readonly hy: number }) =>
    labels[start.hy * nodeWidth + start.hx] ?? NO_CONTINENT;
  const shared = new Map<number, number>();
  for (const start of starts) {
    const land = landOf(start);
    if (land !== NO_CONTINENT) shared.set(land, (shared.get(land) ?? 0) + 1);
  }
  const most = [...shared].sort(([, a], [, b]) => b - a)[0]?.[0] ?? NO_CONTINENT;
  return starts.flatMap(({ seat, hx, hy }): Finding[] => {
    const land = landOf({ hx, hy });
    if (land === most) return [];
    const key = land === NO_CONTINENT ? 'players.startOnScrap' : 'players.startApart';
    const subject = mainSubject({ kind: 'seat', seat });
    return [
      {
        ...finding(map, 'players.unreachableStart', subject, { key }, { kind: 'seat', seat }),
        node: { hx, hy },
      },
    ];
  });
}
