import { MAP_DEATH_DROPS_BOUNDS } from '@open-northland/data';
import {
  blankDeathDrops,
  type DeathDrops,
  type SeatListRefusal,
  setWithheldSeat,
  switchDeathDrops,
} from '@open-northland/editor/rules';
import { formatMessage } from '../../../../../i18n/index.js';
import { type AddonForm, type AddonFormDeps, createAddonForm } from './form.js';
import { seatToggles } from './lists.js';
import { section } from './parts.js';

/**
 * The „Łupy po poległych” form (RULES.md section 7): the seats whose fallen drop nothing. The game's
 * death handling reads it (`sim` `lifecycle/death.ts`).
 */
export function createDropsForm(deps: AddonFormDeps & { readonly openPlayers: () => void }): AddonForm {
  const words = deps.words.deathDrops;
  const scope = deps.model.main;
  return createAddonForm<DeathDrops, SeatListRefusal>(deps, {
    key: 'deathDrops',
    name: deps.words.kinds.deathDrops.name,
    note: deps.words.kinds.deathDrops.note,
    read: () => scope.script.modules.deathDrops,
    blank: () => blankDeathDrops(scope.script),
    watched: () => [scope.script.seats],
    switchOn: (drops) => switchDeathDrops(scope.script, drops),
    switchOff: () => switchDeathDrops(scope.script, null),
    filled: () => [],
    refusal: (refused, params) =>
      formatMessage(words.refusals[refused], { max: MAP_DEATH_DROPS_BOUNDS.seats, ...params }),
    sections: (ctx) => [
      {
        shape: (_drops, on) => String(on),
        build() {
          const root = section(words.sections.seats, words.sectionNotes.seats);
          root.append(
            seatToggles(ctx, {
              key: 'seats',
              label: words.fields.seats,
              read: (drops) => drops.withheldSeats,
              least: { count: MAP_DEATH_DROPS_BOUNDS.minEntries, why: words.refusals.last },
              write: (seat, on, note) => ctx.commit(setWithheldSeat(ctx.script(), seat, on), note),
            }),
          );
          return root;
        },
      },
    ],
    needs: { text: words.needsSeats, action: { label: deps.words.form.toPlayers, run: deps.openPlayers } },
    writesTexts: false,
  });
}
