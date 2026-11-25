import { HALF_CELLS_PER_CELL } from '../schema/maps/terrain/file.js';
import type { MapModules } from './schema.js';

/** Where a value lies within a map's modules. */
export type ModulePath = readonly (string | number)[];

interface Node {
  readonly x: number;
  readonly y: number;
}

/** The module fields the fit check reads, which the IR's modules and a map document's share. */
export interface FittedModules {
  readonly siege?:
    | {
        readonly stronghold: Node & { readonly seat: number; readonly building: string };
        readonly tribe: string;
        readonly jobMix: readonly { readonly job: string }[];
        readonly attacks: {
          readonly targets: readonly (Node & {
            readonly seat: number;
            readonly raider: number;
            readonly landings: readonly (Node & { readonly spawnX: number; readonly spawnY: number })[];
          })[];
        };
        readonly landings?: { readonly vehicle: string } | undefined;
        readonly porters?: (Node & { readonly vehicle: string }) | undefined;
        readonly towerGarrison?: { readonly slots: readonly { readonly job: string }[] } | undefined;
      }
    | undefined;
  readonly gearSchedule?:
    | {
        readonly seats: readonly number[];
        readonly steps: readonly {
          readonly grants: readonly { readonly goods: readonly string[] }[];
          readonly weaponUpgrades: readonly { readonly from: string; readonly to: string }[];
        }[];
      }
    | undefined;
  readonly heroes?:
    | {
        readonly placed: readonly (Node & {
          readonly seat: number;
          readonly job: string;
          readonly tribe: string;
          readonly equipment: readonly string[];
        })[];
      }
    | undefined;
  readonly deathDrops?: { readonly withheldSeats: readonly number[] } | undefined;
}

/** A map's size in cells. */
export interface MapCells {
  readonly width: number;
  readonly height: number;
}

/** The content slugs a game knows, by kind. */
export interface MapModulesContentNames {
  readonly jobs: ReadonlySet<string>;
  readonly tribes: ReadonlySet<string>;
  readonly buildings: ReadonlySet<string>;
  readonly goods: ReadonlySet<string>;
  readonly vehicles: ReadonlySet<string>;
}

/** What the caller knows of the map and its content; null skips that check. */
export interface MapModulesKnown {
  /** The map's player seats. */
  readonly seats: ReadonlySet<number> | null;
  readonly names: MapModulesContentNames | null;
}

export type ModuleContentKind = keyof MapModulesContentNames;

/** A half-cell node the modules name, and what stands there. */
export interface ModulePoint extends Node {
  readonly path: ModulePath;
  readonly name: string;
}

/** Whether the half-cell node lies on a map of `size`. */
export const mapHoldsNode = (size: MapCells, hx: number, hy: number): boolean =>
  hx >= 0 && hy >= 0 && hx < size.width * HALF_CELLS_PER_CELL && hy < size.height * HALF_CELLS_PER_CELL;

/**
 * Throws when the modules do not fit the map they run on: a map point off the map, whose `size` is in
 * cells, a seat the map lacks, or a slug its content lacks. Each means the modules were written for
 * another version of the map or its content.
 */
export function assertMapModulesFitMap(modules: FittedModules, size: MapCells, known: MapModulesKnown): void {
  for (const { name, x, y } of mapModulePoints(modules)) {
    if (!mapHoldsNode(size, x, y))
      throw new Error(`map modules: the ${name} at (${x}, ${y}) lies off the map`);
  }
  const { seats, names } = known;
  if (seats !== null) {
    for (const { seat } of mapModuleSeats(modules)) {
      if (!seats.has(seat)) throw new Error(`map modules: the map has no seat ${seat}`);
    }
  }
  if (names !== null) {
    for (const { kind, slug } of mapModuleSlugs(modules)) {
      if (!names[kind].has(slug)) throw new Error(`map modules: the content lacks ${slug} among its ${kind}`);
    }
  }
}

/** Every id of the map's string table the modules name: their notices' lines and their heroes' names. */
export function mapModulesStringIds(modules: MapModules): number[] {
  const { siege, gearSchedule, heroes } = modules;
  const notices = [
    siege?.attacks.notice,
    ...(siege?.attacks.launches ?? []).map((launch) => launch.notice),
    siege?.landings?.notice,
    ...(gearSchedule?.steps ?? []).map((step) => step.notice),
  ];
  const ids = [
    ...notices.flatMap((notice) => (notice === undefined ? [] : [notice.title, notice.detail])),
    ...(heroes?.placed ?? []).map((hero) => hero.nameStringId),
  ];
  return [...new Set(ids.filter((id) => id !== undefined))];
}

/** Every map point the modules name. */
export function mapModulePoints(modules: FittedModules): ModulePoint[] {
  const { siege, heroes } = modules;
  const placed = (heroes?.placed ?? []).map(
    (hero, at): ModulePoint => ({
      path: ['heroes', 'placed', at],
      name: `seat ${hero.seat}'s hero`,
      x: hero.x,
      y: hero.y,
    }),
  );
  if (siege === undefined) return placed;
  const { stronghold, attacks, porters } = siege;
  return [
    { path: ['siege', 'stronghold'], name: 'stronghold', x: stronghold.x, y: stronghold.y },
    ...attacks.targets.flatMap((target, at): ModulePoint[] => {
      const path = ['siege', 'attacks', 'targets', at];
      return [
        { path, name: `seat ${target.seat}'s target`, x: target.x, y: target.y },
        ...target.landings.flatMap((landing, ship): ModulePoint[] => [
          {
            path: [...path, 'landings', ship, 'spawnX'],
            name: `seat ${target.seat}'s landing ship`,
            x: landing.spawnX,
            y: landing.spawnY,
          },
          {
            path: [...path, 'landings', ship],
            name: `seat ${target.seat}'s landing shore`,
            x: landing.x,
            y: landing.y,
          },
        ]),
      ];
    }),
    ...placed,
    ...(porters === undefined
      ? []
      : [{ path: ['siege', 'porters'], name: "porters' flag", x: porters.x, y: porters.y }]),
  ];
}

/** Every seat the modules name. */
export function mapModuleSeats(
  modules: FittedModules,
): { readonly path: ModulePath; readonly seat: number }[] {
  const { siege, gearSchedule, heroes, deathDrops } = modules;
  return [
    ...(siege === undefined
      ? []
      : [
          { path: ['siege', 'stronghold', 'seat'], seat: siege.stronghold.seat },
          ...siege.attacks.targets.flatMap((target, at) => [
            { path: ['siege', 'attacks', 'targets', at, 'seat'], seat: target.seat },
            { path: ['siege', 'attacks', 'targets', at, 'raider'], seat: target.raider },
          ]),
        ]),
    ...(gearSchedule?.seats ?? []).map((seat, at) => ({ path: ['gearSchedule', 'seats', at], seat })),
    ...(heroes?.placed ?? []).map((hero, at) => ({
      path: ['heroes', 'placed', at, 'seat'],
      seat: hero.seat,
    })),
    ...(deathDrops?.withheldSeats ?? []).map((seat, at) => ({
      path: ['deathDrops', 'withheldSeats', at],
      seat,
    })),
  ];
}

/** Every content slug the modules name, with the kind of content it names. */
export function mapModuleSlugs(
  modules: FittedModules,
): { readonly path: ModulePath; readonly kind: ModuleContentKind; readonly slug: string }[] {
  const { siege, gearSchedule, heroes } = modules;
  const one = (kind: ModuleContentKind, slug: string, ...path: ModulePath) => ({ path, kind, slug });
  return [
    ...(siege === undefined
      ? []
      : [
          one('buildings', siege.stronghold.building, 'siege', 'stronghold', 'building'),
          one('tribes', siege.tribe, 'siege', 'tribe'),
          ...siege.jobMix.map((share, at) => one('jobs', share.job, 'siege', 'jobMix', at, 'job')),
          ...(siege.towerGarrison?.slots ?? []).map((slot, at) =>
            one('jobs', slot.job, 'siege', 'towerGarrison', 'slots', at, 'job'),
          ),
          ...(siege.landings === undefined
            ? []
            : [one('vehicles', siege.landings.vehicle, 'siege', 'landings', 'vehicle')]),
          ...(siege.porters === undefined
            ? []
            : [one('vehicles', siege.porters.vehicle, 'siege', 'porters', 'vehicle')]),
        ]),
    ...(gearSchedule?.steps ?? []).flatMap((step, at) => [
      ...step.grants.flatMap((grant, row) =>
        grant.goods.map((good, index) =>
          one('goods', good, 'gearSchedule', 'steps', at, 'grants', row, 'goods', index),
        ),
      ),
      ...step.weaponUpgrades.flatMap((upgrade, row) => [
        one('goods', upgrade.from, 'gearSchedule', 'steps', at, 'weaponUpgrades', row, 'from'),
        one('goods', upgrade.to, 'gearSchedule', 'steps', at, 'weaponUpgrades', row, 'to'),
      ]),
    ]),
    ...(heroes?.placed ?? []).flatMap((hero, at) => [
      one('jobs', hero.job, 'heroes', 'placed', at, 'job'),
      one('tribes', hero.tribe, 'heroes', 'placed', at, 'tribe'),
      ...hero.equipment.map((good, index) => one('goods', good, 'heroes', 'placed', at, 'equipment', index)),
    ]),
  ];
}
