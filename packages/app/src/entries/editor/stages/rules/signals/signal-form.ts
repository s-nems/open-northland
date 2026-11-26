import type { RuleId, ScriptDocument, SignalId } from '@open-northland/data/map-format';
import type { LabelRefusal, ScriptIndex } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { RuleReading } from '../reading.js';
import { createThingHead } from '../things/head.js';
import { rulesNaming, type ThingLine } from '../things/lines.js';
import { createUsesView, lackLine, thingList } from '../things/uses.js';
import { SIGNAL_ROLES, signalLines, signalWaits } from './links.js';

type Signal = ScriptDocument['signals'][number];

export interface SignalFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly rename: (id: SignalId, typed: string) => LabelRefusal | null;
  readonly delete: (id: SignalId) => void;
  readonly open: (line: ThingLine) => void;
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
 * A signal's form (RULES.md section 4 "Tributes and signals"): its name and number, what a signal does,
 * the lines of the rules that send it and withdraw it, each a link, and the conditions of the computers'
 * plans that wait for it, each saying whether it holds from the start and whether a rule the game plays
 * sends the signal to that seat.
 */
export function createSignalForm(deps: SignalFormDeps): SignalForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const { values } = words.vocabulary;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  let shown: Signal | null = null;
  const head = createThingHead({
    label: own.signalName,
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
  const noWaits = element('p', 'editor-note');
  write(noWaits, own.noWaits);
  const later = element('p', 'editor-note editor-addon__hint');
  write(later, own.waitsLater);
  waits.append(waitsHeading, waitList, noWaits, later);
  const unsent = lackLine(own.unsent, own.addSendingRule, () => {
    if (shown !== null) deps.addSending(shown);
  });
  root.append(head.element, lead, uses.element, unsent.element, waits);

  /** A seat as a sentence names it, or as one the map lacks. */
  const seatText = (seat: number): string => {
    const name = reading.names.seatName(seat);
    return name === undefined
      ? formatMessage(words.addons.form.missingSeat, { seat })
      : formatMessage(values.seat, { number: seat, name });
  };

  return {
    element: root,
    show(signal) {
      shown = signal;
      head.show({
        label: signal.label,
        unnamed: words.slots.signalUnnamed,
        number: formatMessage(words.slots.slot, { slot: signal.slot }),
        about: formatMessage(own.aboutSignal, { slot: signal.slot }),
      });
      const { lines, sentTo } = signalLines(index, signal.id);
      uses.show(
        SIGNAL_ROLES.map((role) => ({ title: own.signalRoles[role], lines: lines.get(role) ?? [] })),
        rulesNaming(index, signal.id),
        own.unusedSignal,
      );
      unsent.show((lines.get('sends')?.length ?? 0) === 0);
      const waiting = signalWaits(deps.script(), signal.slot);
      const drawn = thingList(
        waiting,
        (wait) => {
          const item = element('li', 'editor-thing__use');
          const where = { seat: seatText(wait.seat), slot: signal.slot };
          const line = element('span', '');
          write(
            line,
            wait.label === undefined
              ? formatMessage(own.wait, where)
              : formatMessage(own.waitNamed, {
                  ...where,
                  name: formatMessage(values.quoted, { text: wait.label }),
                }),
          );
          item.append(line);
          const asides = [
            ...(wait.raised ? [own.raisedAtStart] : []),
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
