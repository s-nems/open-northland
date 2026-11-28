import type { ScriptDocument } from '@open-northland/data/map-format';
import { switchModule } from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Control } from './fields.js';
import { type AddonForm, type AddonFormDeps, createAddonForm } from './form.js';
import { section } from './parts.js';

/** The module holds no field: its presence switches it on. */
type Demobilized = NonNullable<ScriptDocument['modules']['demobilizedStart']>;

/**
 * The „Start bez wojska” form (RULES.md section 7): its switch, and which seats the computer runs on
 * this map, whose soldiers the game makes civilians at match start (`sim` `map-escalation/demobilize.ts`).
 */
export function createDemobilizedForm(deps: AddonFormDeps): AddonForm {
  const words = deps.words.demobilizedStart;
  const { scope } = deps;
  return createAddonForm<Demobilized, never>(deps, {
    key: 'demobilizedStart',
    name: deps.words.kinds.demobilizedStart.name,
    note: deps.words.kinds.demobilizedStart.note,
    read: () => scope.script.modules.demobilizedStart,
    blank: () => ({}),
    watched: () => [scope.script.seats],
    switchOn: () => switchModule(scope.script, 'demobilizedStart', {}),
    switchOff: () => switchModule(scope.script, 'demobilizedStart', null),
    filled: () => [],
    refusal: () => '',
    sections: (ctx) => [
      {
        shape: () => '',
        build() {
          const root = section(words.sections.seats, words.sectionNotes.seats);
          const line = element('p', 'editor-note');
          ctx.control<Control<Demobilized>>({
            element: line,
            show() {
              const computer = ctx.script().seats.filter((entry) => entry.type === 'computer');
              const seats = computer
                .map((entry) => ctx.names.seatText(entry.seat))
                .join(deps.shell.listJoiner);
              write(
                line,
                computer.length === 0 ? words.noComputer : formatMessage(words.computerSeats, { seats }),
              );
            },
          });
          root.append(line);
          return root;
        },
      },
    ],
    writesTexts: false,
  });
}
