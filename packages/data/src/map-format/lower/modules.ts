import { MAP_MODULE_REVISION, type MapModules, type MapNotice } from '../../map-modules/schema.js';
import { idNumber } from '../ids.js';
import type { ScriptDocument } from '../script.js';

type Modules = ScriptDocument['modules'];
type Notice = { readonly title: string; readonly detail?: string | undefined };

function notice(value: Notice | undefined): { notice?: MapNotice } {
  if (value === undefined) return {};
  const detail = value.detail === undefined ? {} : { detail: idNumber(value.detail) };
  return { notice: { title: idNumber(value.title), ...detail } };
}

function lowerSiege(siege: NonNullable<Modules['siege']>): NonNullable<MapModules['siege']> {
  const { attacks, landings, ...rest } = siege;
  const { notice: attackNotice, launches, ...schedule } = attacks;
  return {
    version: MAP_MODULE_REVISION,
    ...rest,
    attacks: {
      ...schedule,
      launches: launches.map(({ notice: told, ...launch }) => ({ ...launch, ...notice(told) })),
      ...notice(attackNotice),
    },
    ...(landings === undefined
      ? {}
      : { landings: (({ notice: told, ...kept }) => ({ ...kept, ...notice(told) }))(landings) }),
  };
}

/**
 * A document's modules as the game runs them: each with this build's revision, every notice line as
 * the number of its text id. Undefined for a document without a module.
 */
export function lowerModules(modules: Modules): MapModules | undefined {
  const { siege, gearSchedule, deathDrops } = modules;
  const version = MAP_MODULE_REVISION;
  const lowered: MapModules = {
    ...(siege === undefined ? {} : { siege: lowerSiege(siege) }),
    ...(gearSchedule === undefined
      ? {}
      : {
          gearSchedule: {
            version,
            seats: gearSchedule.seats,
            steps: gearSchedule.steps.map(({ notice: told, ...step }) => ({ ...step, ...notice(told) })),
          },
        }),
    ...(deathDrops === undefined ? {} : { deathDrops: { version, withheldSeats: deathDrops.withheldSeats } }),
  };
  return Object.keys(lowered).length === 0 ? undefined : lowered;
}
