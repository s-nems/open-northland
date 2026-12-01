import type { ModuleContentKind, ModulePath } from '../map-modules/fit.js';
import type { Modules } from './modules.js';

/** A half-cell node a document's modules name, at the path of the field that holds it. */
export interface ModuleNode {
  readonly path: ModulePath;
  readonly hx: number;
  readonly hy: number;
}

/** Every map node the modules name. */
export function moduleNodes(modules: Modules): ModuleNode[] {
  const { siege } = modules;
  if (siege === undefined) return [];
  const { stronghold, attacks, porters } = siege;
  return [
    { path: ['siege', 'stronghold', 'at'], ...stronghold.at },
    ...attacks.targets.flatMap((target, at): ModuleNode[] => {
      const path = ['siege', 'attacks', 'targets', at];
      return [
        { path: [...path, 'at'], ...target.at },
        ...(target.landings ?? []).flatMap((landing, ship): ModuleNode[] => [
          { path: [...path, 'landings', ship, 'spawn'], ...landing.spawn },
          { path: [...path, 'landings', ship, 'at'], ...landing.at },
        ]),
      ];
    }),
    ...(porters === undefined ? [] : [{ path: ['siege', 'porters', 'at'], ...porters.at }]),
  ];
}

/** Every seat the modules name. */
export function moduleSeats(modules: Modules): { readonly path: ModulePath; readonly seat: number }[] {
  const { siege, gearSchedule, deathDrops } = modules;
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
    ...(deathDrops?.withheldSeats ?? []).map((seat, at) => ({
      path: ['deathDrops', 'withheldSeats', at],
      seat,
    })),
  ];
}

/** Every content slug the modules name, with the kind of content it names. */
export function moduleSlugs(
  modules: Modules,
): { readonly path: ModulePath; readonly kind: ModuleContentKind; readonly slug: string }[] {
  const { siege, gearSchedule } = modules;
  const one = (kind: ModuleContentKind, slug: string, ...path: ModulePath) => ({ path, kind, slug });
  return [
    ...(siege === undefined
      ? []
      : [
          one('buildings', siege.stronghold.houseType, 'siege', 'stronghold', 'houseType'),
          one('tribes', siege.tribe, 'siege', 'tribe'),
          ...siege.jobMix.map((share, at) => one('jobs', share.job, 'siege', 'jobMix', at, 'job')),
          ...(siege.towerGarrison?.posts ?? []).map((post, at) =>
            one('jobs', post.job, 'siege', 'towerGarrison', 'posts', at, 'job'),
          ),
          ...(siege.landings === undefined
            ? []
            : [one('vehicles', siege.landings.vehicleType, 'siege', 'landings', 'vehicleType')]),
          ...(siege.porters === undefined
            ? []
            : [one('vehicles', siege.porters.vehicleType, 'siege', 'porters', 'vehicleType')]),
        ]),
    ...(gearSchedule?.steps ?? []).flatMap((step, at) => [
      ...(step.grants ?? []).flatMap((grant, row) =>
        grant.goods.map((good, index) =>
          one('goods', good, 'gearSchedule', 'steps', at, 'grants', row, 'goods', index),
        ),
      ),
      ...(step.weaponUpgrades ?? []).flatMap((upgrade, row) => [
        one('goods', upgrade.from, 'gearSchedule', 'steps', at, 'weaponUpgrades', row, 'from'),
        one('goods', upgrade.to, 'gearSchedule', 'steps', at, 'weaponUpgrades', row, 'to'),
      ]),
    ]),
  ];
}
