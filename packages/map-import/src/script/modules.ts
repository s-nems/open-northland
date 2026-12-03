import { type MapModules, type MapNotice, SOLDIER_PROFESSION } from '@open-northland/data';
import type { ScriptDocument, TextId } from '@open-northland/map-format';
import type { ScriptNames } from './names.js';
import { ScriptRefused } from './report.js';
import { textIdOf } from './values.js';

type Modules = ScriptDocument['modules'];
type Notice = { readonly title: TextId; readonly description?: TextId };

/**
 * The folder's modules as the document holds them: without their revisions, under the format's field
 * names, an empty list left out, a siege's soldier by his weapon, and naming each notice line by text
 * id. `texts` is called with every text id they name. Throws `ScriptRefused` for a siege job that is
 * no soldier of the siege's tribe.
 */
export function liftModules(
  modules: MapModules | undefined,
  names: Pick<ScriptNames, 'people'>,
  texts: (id: TextId) => void,
): Modules {
  if (modules === undefined) return {};
  const text = (stringId: number): TextId => {
    const id = textIdOf(stringId);
    // MapNotice holds its ids to the format's range.
    if (id === undefined) throw new Error(`notice string ${stringId} has no text id`);
    texts(id);
    return id;
  };
  const notice = (value: MapNotice | undefined): { readonly notice?: Notice } =>
    value === undefined
      ? {}
      : {
          notice: {
            title: text(value.title),
            ...(value.detail === undefined ? {} : { description: text(value.detail) }),
          },
        };
  const { siege, gearSchedule, deathDrops } = modules;
  return {
    ...(siege === undefined ? {} : { siege: liftSiege(siege, names, notice) }),
    ...(gearSchedule === undefined
      ? {}
      : {
          gearSchedule: {
            seats: gearSchedule.seats,
            steps: gearSchedule.steps.map(({ notice: told, atSeconds, grants, weaponUpgrades }) => ({
              atSeconds,
              ...notice(told),
              ...(grants.length === 0 ? {} : { grants }),
              ...(weaponUpgrades.length === 0 ? {} : { weaponUpgrades }),
            })),
          },
        }),
    ...(deathDrops === undefined ? {} : { deathDrops: { withheldSeats: deathDrops.withheldSeats } }),
  };
}

function liftSiege(
  siege: NonNullable<MapModules['siege']>,
  names: Pick<ScriptNames, 'people'>,
  notice: (value: MapNotice | undefined) => { readonly notice?: Notice },
): NonNullable<Modules['siege']> {
  const { version: _, stronghold, attacks, guard, landings, porters, towerGarrison, jobMix, ...rest } = siege;
  /** The weapon the siege's soldier of job `job` fights with; none for the unarmed one. */
  const armed = (job: string): { readonly weapon?: string } => {
    const soldier = names.people.named({ tribe: siege.tribe, job }, undefined);
    if ('miss' in soldier || 'species' in soldier || soldier.profession !== SOLDIER_PROFESSION)
      throw new ScriptRefused(`the siege names ${job}, which is no soldier of ${siege.tribe}`);
    return soldier.weapon === undefined ? {} : { weapon: soldier.weapon };
  };
  const { notice: attackNotice, launches, repeat, targets, ...schedule } = attacks;
  const { baseMen, stepMen, maxMen, ...pulse } = guard.refill;
  return {
    ...rest,
    soldierMix: jobMix.map(({ job, weight }) => ({ ...armed(job), weight })),
    stronghold: {
      seat: stronghold.seat,
      houseType: stronghold.building,
      at: { hx: stronghold.x, hy: stronghold.y },
      range: stronghold.range,
    },
    attacks: {
      ...schedule,
      launches: launches.map(({ notice: told, landMen, ...launch }) => ({
        landPeople: landMen,
        ...launch,
        ...notice(told),
      })),
      repeat: {
        everySeconds: repeat.everySeconds,
        waves: repeat.waves.map(({ landMen, ships }) => ({ landPeople: landMen, ships })),
      },
      targets: targets.map(({ seat, raider, x, y, landings: points }) => ({
        seat,
        raider,
        at: { hx: x, hy: y },
        ...(points.length === 0
          ? {}
          : {
              landings: points.map((point) => ({
                spawn: { hx: point.spawnX, hy: point.spawnY },
                at: { hx: point.x, hy: point.y },
              })),
            }),
      })),
      ...notice(attackNotice),
    },
    guard: { ...guard, refill: { ...pulse, basePeople: baseMen, stepPeople: stepMen, maxPeople: maxMen } },
    ...(landings === undefined
      ? {}
      : {
          landings: {
            vehicleType: landings.vehicle,
            peoplePerShip: landings.menPerShip,
            ...notice(landings.notice),
            revealNodes: landings.revealNodes,
          },
        }),
    ...(porters === undefined
      ? {}
      : {
          porters: {
            count: porters.count,
            vehicleType: porters.vehicle,
            at: { hx: porters.x, hy: porters.y },
            rangeNodes: porters.radius,
          },
        }),
    ...(towerGarrison === undefined
      ? {}
      : {
          towerGarrison: {
            posts: towerGarrison.slots.map(({ job, count }) => ({ ...armed(job), count })),
          },
        }),
  };
}
