import { type ComputerSeat, conditionSlot, type SignalSlots } from '@open-northland/data/map-format';
import { isPlanCondition } from '@open-northland/editor/players';
import {
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  sentenceText,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { lineKey } from '../../rules/opened/line-view.js';
import type { LineList } from '../../rules/opened/lines.js';
import { GAP, type RuleReading } from '../../rules/reading.js';
import { choiceList } from '../../rules/slots/choice-list.js';
import type { PlanFocus } from './focus.js';
import { type PlanLinks, type PlanReading, type PlanUser, USES_MARK, userName, usersOf } from './rows.js';
import { openPlanWindow } from './window.js';

export interface PlanLinksDeps {
  readonly words: EditorMessages;
  readonly reading: RuleReading;
  readonly scale: () => number;
  /** The plan shown, as the script holds it, or blank. */
  readonly plan: () => ComputerSeat;
  readonly names: () => PlanNames;
  readonly planReading: () => PlanReading;
  readonly signals: () => SignalSlots;
  readonly focus: PlanFocus;
  /** The open tab's pane, which keeps the keyboard where a way back finds no control. */
  readonly area: () => HTMLElement;
  /** Leave the trail `label` in the status bar, whose way back `back` runs here. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
}

/** Where a line of the plan leads: to the condition it waits for, and from a condition to the lines
 *  that use it. */
export interface PlanLineLinks {
  readonly links: PlanLinks;
  /** The window of the lines that use a condition, while it is open. */
  listing(): EditorDialog | null;
  /** Close the uses' window for a pick, which hands the keyboard on itself. */
  close(): void;
}

export function createPlanLinks(deps: PlanLinksDeps): PlanLineLinks {
  const { words, reading, focus } = deps;
  const own = words.players.plan;
  const hud = messages().hud;

  /** Go to line `at` of `list`, named `label`, leaving the trail back to control `from`, `fromName`. */
  const goTo = (list: LineList, at: number, label: string, from: string, fromName: string): void => {
    focus.jump(list, at);
    deps.trail(label, {
      label: formatMessage(words.shell.trailBack, { stage: fromName }),
      run: () => {
        if (!focus.control(from)) deps.area().focus();
      },
    });
  };
  /** The window of the lines that use a condition, open from its mark. */
  let listing: EditorDialog | null = null;
  const closeListing = (): void => {
    const open = listing;
    listing = null;
    open?.close();
  };
  /** What leads from condition `index` to the rows that use it: its mark's key and its own name. */
  const usesOf = (index: number, current: ComputerSeat) => {
    const row = current.conditions[index];
    const slot = row === undefined ? undefined : conditionSlot(row, deps.signals());
    return slot === undefined
      ? null
      : {
          slot,
          from: lineKey('conditions', index, `mark:${USES_MARK}`),
          name: deps.names().condition(slot) ?? GAP,
        };
  };
  const goToUser = (index: number, user: PlanUser): void => {
    const current = deps.plan();
    const uses = usesOf(index, current);
    if (uses === null) return;
    goTo(user.list, user.index, userName(current, user, deps.planReading()), uses.from, uses.name);
  };
  const links: PlanLinks = {
    condition(slot, line, field) {
      const current = deps.plan();
      const signals = deps.signals();
      const at = current.conditions.findIndex((row) => conditionSlot(row, signals) === slot);
      if (at < 0) return;
      const from = userName(current, { list: line.list, index: line.index }, deps.planReading());
      goTo(
        'conditions',
        at,
        deps.names().condition(slot) ?? GAP,
        lineKey(line.list, line.index, `lead:${field}`),
        from,
      );
    },
    user: goToUser,
    users(index) {
      closeListing();
      const current = deps.plan();
      const uses = usesOf(index, current);
      if (uses === null) return;
      const named = deps.names();
      const read = deps.planReading();
      const sentenceOf = ({ list, index: at }: PlanUser): string => {
        const user = list === 'conditions' ? current.conditions[at] : current.tasks[at];
        if (user === undefined) return '';
        return sentenceText(
          isPlanCondition(user)
            ? planConditionSentence(user, current.seat, reading.context, named)
            : planTaskSentence(user, current.seat, reading.context, named),
          GAP,
        );
      };
      const entries = usersOf(current, uses.slot).map((user) => ({
        label: userName(current, user, read),
        detail: sentenceOf(user),
        chosen: false,
        pick: () => {
          closeListing();
          goToUser(index, user);
        },
      }));
      listing = openPlanWindow({
        title: own.usersTitle,
        subtitle: `${uses.name}: ${sentenceOf({ list: 'conditions', index })}`,
        wide: true,
        list: choiceList(entries, words.rules.slots, own.usersTitle),
        buttons: [],
        scale: deps.scale(),
        closeLabel: hud.shell.close,
        closed: () => {
          if (listing === null) return;
          listing = null;
          focus.control(uses.from);
        },
      });
    },
  };
  return { links, listing: () => listing, close: closeListing };
}
