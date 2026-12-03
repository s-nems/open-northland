import {
  type LabelRefusal,
  type PlanUse,
  rulesNaming,
  type ScriptIndex,
  SIGNAL_ROLES,
  signalLines,
  signalWaits,
  type ThingLine,
} from '@open-northland/editor/rules';
import { idNumber, type RuleId, type ScriptDocument, type SignalId } from '@open-northland/map-format';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { noteLine } from '../../../controls/note.js';
import type { RuleReading } from '../../../reading/reading.js';
import { shownMapText } from '../../../shell/map-text.js';
import { createThingHead } from '../things/head.js';
import { createUsesView, lackLine, thingList } from '../things/uses.js';

type Signal = ScriptDocument['signals'][number];

export interface SignalFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly rename: (id: SignalId, typed: string) => LabelRefusal | null;
  readonly delete: (id: SignalId) => void;
  readonly open: (line: ThingLine) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  readonly showAll: (signal: Signal) => void;
  /** Add a rule that sends `signal`. */
  readonly addSending: (signal: Signal) => void;
}

export interface SignalForm {
  readonly element: HTMLElement;
  show(signal: Signal): void;
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/**
 * A signal's form: its name and number, what a signal does, the lines of the rules that send it and
 * withdraw it, each a link, and the conditions of the computers' plans that wait for it, each a link
 * into its plan, saying whether it holds from the start and whether a rule the game plays sends the
 * signal to that seat.
 */
export function createSignalForm(deps: SignalFormDeps): SignalForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const { values } = words.vocabulary;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  let shown: Signal | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
  });
  const lead = element('p', 'editor-note editor-thing__lead');
  write(lead, own.signalLead);
  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });
  const waits = element('section', 'editor-thing__waits');
  const waitsHeading = element('h4', 'on-section');
  write(waitsHeading, own.waits);
  let waitList: HTMLElement = element('ul', 'editor-thing__list');
  const noWaits = noteLine(own.noWaits);
  waits.append(waitsHeading, waitList, noWaits);
  const unsent = lackLine(own.unsent, own.addSendingRule, () => {
    if (shown !== null) deps.addSending(shown);
  });
  root.append(head.element, lead, uses.element, unsent.element, waits);

  return {
    element: root,
    show(signal) {
      shown = signal;
      const slot = idNumber(signal.id);
      head.show({
        field: own.signalName,
        label: signal.label,
        unnamed: words.slots.signalUnnamed,
        number: formatMessage(words.slots.slot, { slot }),
        about: formatMessage(own.aboutSignal, { slot }),
      });
      const { lines, sentTo } = signalLines(index, signal.id);
      uses.show(
        SIGNAL_ROLES.map((role) => ({ title: own.signalRoles[role], lines: lines.get(role) ?? [] })),
        rulesNaming(index, signal.id),
        own.unusedSignal,
      );
      unsent.show((lines.get('sends')?.length ?? 0) === 0);
      const waiting = signalWaits(deps.script(), signal.id);
      const drawn = thingList(
        waiting,
        (wait) => {
          const item = element('li', 'editor-thing__use');
          const where = { seat: reading.names.seatText(wait.seat), slot };
          // The line leads into the plan, on the condition that waits.
          const line = button('editor-thing__link');
          line.addEventListener('click', () =>
            deps.openPlan({ seat: wait.seat, path: ['conditions', wait.index, 'signal'] }, () =>
              line.focus(),
            ),
          );
          write(
            line,
            wait.label === undefined
              ? formatMessage(own.wait, where)
              : formatMessage(own.waitNamed, {
                  ...where,
                  name: formatMessage(values.quoted, { text: shownMapText(wait.label) }),
                }),
          );
          item.append(line);
          const asides = [
            ...(wait.raisedAtStart ? [own.raisedAtStart] : []),
            ...(sentTo.has(wait.seat) ? [] : [own.notSent]),
          ];
          if (asides.length > 0) {
            const aside = element('small', '');
            write(aside, asides.join(values.list));
            item.append(aside);
          }
          return item;
        },
        words.list.delete.andMore,
      );
      waitList.replaceWith(drawn);
      waitList = drawn;
      setHidden(noWaits, waiting.length > 0);
    },
    focusName: () => head.focusName(),
    focusRule: (rule) => uses.focusRule(rule),
  };
}
