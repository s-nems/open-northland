import {
  MAP_MODULE_REVISION,
  type MapModules,
  type MapNotice,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { idNumber } from '../ids.js';
import type { Modules } from '../modules/schema.js';
import type { LoweringNames } from './names.js';

type Notice = { readonly title: string; readonly description?: string | undefined };

function notice(value: Notice | undefined): { notice?: MapNotice } {
  if (value === undefined) return {};
  const detail = value.description === undefined ? {} : { detail: idNumber(value.description) };
  return { notice: { title: idNumber(value.title), ...detail } };
}

function lowerSiege(
  siege: NonNullable<Modules['siege']>,
  names: Pick<LoweringNames, 'figure'>,
): NonNullable<MapModules['siege']> {
  const { stronghold, attacks, guard, landings, porters, towerGarrison, tribe, soldierMix, ...rest } = siege;
  /** The soldier of the siege's people that fights with `weapon`, unarmed without one. */
  const soldier = (weapon: string | undefined, where: string): { job: string; weapon?: string } => {
    const played = names.figure(
      { tribe, profession: SOLDIER_PROFESSION, weapon },
      undefined,
      `modules.siege.${where}`,
    );
    return { job: played.job, ...(played.weapon === undefined ? {} : { weapon: played.weapon }) };
  };
  const { notice: attackNotice, launches, repeat, targets, ...schedule } = attacks;
  const { basePeople, stepPeople, maxPeople, ...pulse } = guard.refill;
  return {
    version: MAP_MODULE_REVISION,
    tribe,
    jobMix: soldierMix.map(({ weapon, weight }, at) => ({ ...soldier(weapon, `soldierMix.${at}`), weight })),
    ...rest,
    stronghold: {
      seat: stronghold.seat,
      building: stronghold.houseType,
      x: stronghold.at.hx,
      y: stronghold.at.hy,
      range: stronghold.range,
    },
    attacks: {
      ...schedule,
      launches: launches.map(({ notice: told, landPeople, ...launch }) => ({
        landMen: landPeople,
        ...launch,
        ...notice(told),
      })),
      repeat: {
        everySeconds: repeat.everySeconds,
        waves: repeat.waves.map(({ landPeople, ships }) => ({ landMen: landPeople, ships })),
      },
      targets: targets.map(({ seat, raider, at, landings: points }) => ({
        seat,
        raider,
        x: at.hx,
        y: at.hy,
        landings: (points ?? []).map(({ spawn, at: shore }) => ({
          spawnX: spawn.hx,
          spawnY: spawn.hy,
          x: shore.hx,
          y: shore.hy,
        })),
      })),
      ...notice(attackNotice),
    },
    guard: { ...guard, refill: { ...pulse, baseMen: basePeople, stepMen: stepPeople, maxMen: maxPeople } },
    ...(landings === undefined
      ? {}
      : {
          landings: {
            vehicle: landings.vehicleType,
            menPerShip: landings.peoplePerShip,
            revealNodes: landings.revealNodes,
            ...notice(landings.notice),
          },
        }),
    ...(porters === undefined
      ? {}
      : {
          porters: {
            count: porters.count,
            vehicle: porters.vehicleType,
            x: porters.at.hx,
            y: porters.at.hy,
            radius: porters.rangeNodes,
          },
        }),
    ...(towerGarrison === undefined
      ? {}
      : {
          towerGarrison: {
            slots: towerGarrison.posts.map(({ weapon, count }, at) => ({
              ...soldier(weapon, `towerGarrison.posts.${at}`),
              count,
            })),
          },
        }),
  };
}

/**
 * A document's modules as the game runs them: each with this build's revision and under the game's
 * field names, every notice line as the number of its text id, an absent list as an empty one, a
 * siege's soldiers as the soldier's job of its people and the weapon each holds. Undefined for a document without a
 * module.
 */
export function lowerModules(modules: Modules, names: Pick<LoweringNames, 'figure'>): MapModules | undefined {
  const { siege, gearSchedule, deathDrops } = modules;
  const version = MAP_MODULE_REVISION;
  const lowered: MapModules = {
    ...(siege === undefined ? {} : { siege: lowerSiege(siege, names) }),
    ...(gearSchedule === undefined
      ? {}
      : {
          gearSchedule: {
            version,
            seats: gearSchedule.seats,
            steps: gearSchedule.steps.map(({ notice: told, grants, weaponUpgrades, atSeconds }) => ({
              atSeconds,
              grants: grants ?? [],
              weaponUpgrades: weaponUpgrades ?? [],
              ...notice(told),
            })),
          },
        }),
    ...(deathDrops === undefined ? {} : { deathDrops: { version, withheldSeats: deathDrops.withheldSeats } }),
  };
  return Object.keys(lowered).length === 0 ? undefined : lowered;
}
