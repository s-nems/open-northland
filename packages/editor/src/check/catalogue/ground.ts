import {
  type FootprintCell,
  GROUND_LAND,
  GROUND_WATER,
  type GroundLattice,
  HALF_CELLS_PER_CELL,
} from '@open-northland/data';
import { NO_CONTINENT, nodeContinents } from '@open-northland/map-format';
import { cellOfNode, type MapContent, standsOnLand } from '../../model/index.js';
import type { BuildingHouse } from '../../objects/building-house.js';
import { offsetNode } from '../../players/placing.js';
import { headquartersOf } from '../../players/start-units.js';
import type { HeadquartersTest } from '../../players/starts.js';
import type { Finding } from '../checker.js';
import { finding, mainSubject } from './finding.js';

/** The main map's ground as its checks read it: its lattice of node kinds (`groundLatticeOf`) and the
 *  continents of some of its nodes, which a holder keeps for the nodes asked last. */
export interface MapGround {
  readonly lattice: GroundLattice;
  /** The continent of each of `nodes` (lattice indices) as `nodeContinents` numbers them. */
  continentsOf(nodes: readonly number[]): Uint32Array;
  /** The nodes asked last and their continents, null before the first. */
  readonly asked: AskedContinents | null;
}

export interface AskedContinents {
  readonly nodes: readonly number[];
  readonly continents: Uint32Array;
}

/** What the game's load tests against water of a house record: its anchor and its door, anchor-relative,
 *  null for one without a door. */
export interface HouseWater {
  readonly door: FootprintCell | null;
}

/** {@link HouseWater} of `house`; null for a ship house, whose site the game lets stand on water, and
 *  for a house the content lacks. */
export type HouseWaterOf = (house: BuildingHouse) => HouseWater | null;

/** What the checks of the ground read of the content. */
export interface GroundContent {
  readonly isHeadquarters: HeadquartersTest;
  readonly houseWater: HouseWaterOf;
}

/** The ground of a `width x height`-cell terrain of `lattice`, taking over the continents asked of
 *  `alike`, a ground whose lattice holds the same node kinds. */
export function mapGround(
  lattice: GroundLattice,
  width: number,
  height: number,
  alike?: MapGround,
): MapGround {
  let asked = alike?.asked ?? null;
  return {
    lattice,
    continentsOf(nodes) {
      const same =
        asked?.nodes.length === nodes.length && nodes.every((node, at) => asked?.nodes[at] === node);
      if (!same || asked === null) {
        const continents = nodeContinents(
          lattice.kinds,
          width * HALF_CELLS_PER_CELL,
          height * HALF_CELLS_PER_CELL,
          nodes,
        );
        asked = { nodes: [...nodes], continents };
      }
      return asked.continents;
    },
    get asked() {
      return asked;
    },
  };
}

/**
 * The checks of the main map's ground: fish shoals off the water, units on ground they cannot stand
 * on, as a stroke can leave them, a building whose anchor or door stands in water, and starts of the
 * seats in use that stand on a land apart from the most of them, or on a scrap of land too small to be
 * one.
 */
export function groundFindings(map: MapContent, ground: MapGround, content: GroundContent): Finding[] {
  const { lattice } = ground;
  const { terrain, script } = map.main;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const kindAt = (hx: number, hy: number): number | undefined =>
    hx < 0 || hy < 0 || hx >= nodeWidth || hy >= nodeHeight ? undefined : lattice.kinds[hy * nodeWidth + hx];
  const findings: Finding[] = [];
  for (const shoal of terrain.fish) {
    if (kindAt(shoal.hx, shoal.hy) === GROUND_WATER) continue;
    const subject = mainSubject({ kind: 'cell', cell: cellOfNode(shoal.hx, shoal.hy, terrain.width) });
    const to = { kind: 'map', stage: 'objects' } as const;
    findings.push({
      ...finding(map, 'objects.fishOffWater', subject, { key: 'objects.fishOffWater' }, to),
      node: { hx: shoal.hx, hy: shoal.hy },
    });
  }
  for (const unit of script.units) {
    if (!standsOnLand(unit)) continue;
    const anchor = kindAt(unit.hx, unit.hy);
    // Original behavior: the game leaves out at load a map's house whose anchor or door lies in water,
    // a ship house excepted.
    const water = unit.kind === 'building' ? content.houseWater(unit) : null;
    const cell = water?.door ?? null;
    const door = cell === null ? null : offsetNode(unit, cell);
    const inWater =
      water !== null &&
      (anchor === GROUND_WATER || (door !== null && kindAt(door.hx, door.hy) === GROUND_WATER));
    if (!inWater && anchor === GROUND_LAND) continue;
    const check = inWater ? 'objects.houseInWater' : 'objects.unitOffLand';
    const to = { kind: 'unit', unit: unit.id } as const;
    const subject = mainSubject({ kind: 'id', id: unit.id });
    findings.push({
      ...finding(map, check, subject, { key: check }, to),
      node: { hx: unit.hx, hy: unit.hy },
    });
  }
  findings.push(...startsApart(map, ground, content.isHeadquarters));
  return findings;
}

/** A land holds most starts when it holds more than one in this many of them: more than half. */
const MAJORITY_OF = 2;

/** The starts of the seats in use on a land apart from the land that holds most of the starts, none
 *  where no land does, as on a map of an island for each player or each pair; a start on a scrap of
 *  land always. */
function startsApart(map: MapContent, ground: MapGround, isHeadquarters: HeadquartersTest): Finding[] {
  const { terrain, script } = map.main;
  const starts = script.seats.flatMap((entry) => {
    const headquarters =
      entry.control === 'none' ? undefined : headquartersOf(script.units, entry.seat, isHeadquarters);
    return headquarters === undefined ? [] : [{ seat: entry.seat, hx: headquarters.hx, hy: headquarters.hy }];
  });
  if (starts.length < 2) return [];
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const lands = ground.continentsOf(starts.map((start) => start.hy * nodeWidth + start.hx));
  const shared = new Map<number, number>();
  for (const land of lands) if (land !== NO_CONTINENT) shared.set(land, (shared.get(land) ?? 0) + 1);
  const [most, sharedBy] = [...shared].sort(([, a], [, b]) => b - a)[0] ?? [NO_CONTINENT, 0];
  const majority = sharedBy * MAJORITY_OF > starts.length ? most : null;
  return starts.flatMap(({ seat, hx, hy }, at): Finding[] => {
    const land = lands[at] ?? NO_CONTINENT;
    if (land === majority || (majority === null && land !== NO_CONTINENT)) return [];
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
