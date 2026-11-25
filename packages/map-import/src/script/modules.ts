import type { MapModules, MapNotice } from '@open-northland/data';
import type { ScriptDocument, TextId } from '@open-northland/data/map-format';

type Modules = ScriptDocument['modules'];
type Notice = { readonly title: TextId; readonly detail?: TextId };

/**
 * The folder's modules as the document holds them: without their revisions, and naming each notice
 * line and hero name by text id. `texts` is called with every text id they name.
 */
export function liftModules(modules: MapModules | undefined, texts: (id: TextId) => void): Modules {
  if (modules === undefined) return {};
  const text = (stringId: number): TextId => {
    const id: TextId = `t${stringId}`;
    texts(id);
    return id;
  };
  const notice = (value: MapNotice | undefined): { readonly notice?: Notice } =>
    value === undefined
      ? {}
      : {
          notice: {
            title: text(value.title),
            ...(value.detail === undefined ? {} : { detail: text(value.detail) }),
          },
        };
  const { siege, gearSchedule, heroes, deathDrops, demobilizedStart } = modules;
  return {
    ...(siege === undefined ? {} : { siege: liftSiege(siege, notice) }),
    ...(gearSchedule === undefined
      ? {}
      : {
          gearSchedule: {
            seats: gearSchedule.seats,
            steps: gearSchedule.steps.map(({ notice: told, ...step }) => ({ ...step, ...notice(told) })),
          },
        }),
    ...(heroes === undefined
      ? {}
      : {
          heroes: {
            placed: heroes.placed.map(({ nameStringId, ...hero }) => ({
              ...hero,
              ...(nameStringId === undefined ? {} : { name: text(nameStringId) }),
            })),
          },
        }),
    ...(deathDrops === undefined ? {} : { deathDrops: { withheldSeats: deathDrops.withheldSeats } }),
    ...(demobilizedStart === undefined ? {} : { demobilizedStart: {} }),
  };
}

function liftSiege(
  { version: _, attacks, landings, ...siege }: NonNullable<MapModules['siege']>,
  notice: (value: MapNotice | undefined) => { readonly notice?: Notice },
): NonNullable<Modules['siege']> {
  const { notice: attackNotice, launches, ...schedule } = attacks;
  return {
    ...siege,
    attacks: {
      ...schedule,
      launches: launches.map(({ notice: told, ...launch }) => ({ ...launch, ...notice(told) })),
      ...notice(attackNotice),
    },
    ...(landings === undefined
      ? {}
      : { landings: (({ notice: told, ...rest }) => ({ ...rest, ...notice(told) }))(landings) }),
  };
}
