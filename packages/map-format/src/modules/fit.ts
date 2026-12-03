import type { ModuleContentKind, ModulePath } from '@open-northland/data';
import type { Modules } from './schema.js';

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

/** The kinds of content the modules name: no job, since a soldier is named by his weapon good. */
export type ModuleSlugKind = Exclude<ModuleContentKind, 'jobs'>;

/** Every content slug the modules name, with the kind of content it names. */
export function moduleSlugs(
  modules: Modules,
): { readonly path: ModulePath; readonly kind: ModuleSlugKind; readonly slug: string }[] {
  const { siege, gearSchedule } = modules;
  const one = (kind: ModuleSlugKind, slug: string, ...path: ModulePath) => ({ path, kind, slug });
  return [
    ...(siege === undefined
      ? []
      : [
          one('buildings', siege.stronghold.houseType, 'siege', 'stronghold', 'houseType'),
          one('tribes', siege.tribe, 'siege', 'tribe'),
          ...siege.soldierMix.flatMap((share, at) =>
            share.weapon === undefined
              ? []
              : [one('goods', share.weapon, 'siege', 'soldierMix', at, 'weapon')],
          ),
          ...(siege.towerGarrison?.posts ?? []).flatMap((post, at) =>
            post.weapon === undefined
              ? []
              : [one('goods', post.weapon, 'siege', 'towerGarrison', 'posts', at, 'weapon')],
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
