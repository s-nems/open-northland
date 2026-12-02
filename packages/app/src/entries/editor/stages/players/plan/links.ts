import { type ComputerSeat, conditionSlot } from '@open-northland/data/map-format';
import { isPlanCondition } from '@open-northland/editor/players';
import { planConditionSentence, planTaskSentence, sentenceText } from '@open-northland/editor/rules';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { lineKey } from '../../rules/opened/line-view.js';
import type { LineList } from '../../rules/opened/lines.js';
import { GAP } from '../../rules/reading.js';
import { choiceList } from '../../rules/slots/choice-list.js';
import type { PlanFocus } from './focus.js';
import { type PlanLinks, type PlanUser, USES_MARK, userName, usersOf } from './rows.js';
import type { ShownPlan } from './shown.js';
import type { PlanViewDeps } from './view.js';
import { openPlanWindow } from './window.js';

export interface PlanLinksDeps extends Pick<PlanViewDeps, 'ctx' | 'reading' | 'scale' | 'trail'> {
  readonly shown: ShownPlan;
  readonly focus: PlanFocus;
  readonly area: () => HTMLElement;
}

export interface PlanLineLinks {
  readonly links: PlanLinks;
  listing(): EditorDialog | null;
  /** Close the uses' window for a pick, which hands the keyboard on itself. */
  close(): void;
}

export function createPlanLinks(deps: PlanLinksDeps): PlanLineLinks {
  const { reading, focus, shown } = deps;
  const { words } = deps.ctx;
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
    const slot = row === undefined ? undefined : conditionSlot(row, shown.signals());
    return slot === undefined
      ? null
      : {
          slot,
          from: lineKey('conditions', index, `mark:${USES_MARK}`),
          name: shown.names().condition(slot) ?? GAP,
        };
  };
  const goToUser = (index: number, user: PlanUser): void => {
    const current = shown.plan();
    const uses = usesOf(index, current);
    if (uses === null) return;
    goTo(user.list, user.index, userName(current, user, shown.planReading()), uses.from, uses.name);
  };
  const links: PlanLinks = {
    condition(slot, line, field) {
      const current = shown.plan();
      const signals = shown.signals();
      const at = current.conditions.findIndex((row) => conditionSlot(row, signals) === slot);
      if (at < 0) return;
      const from = userName(current, { list: line.list, index: line.index }, shown.planReading());
      goTo(
        'conditions',
        at,
        shown.names().condition(slot) ?? GAP,
        lineKey(line.list, line.index, `lead:${field}`),
        from,
      );
    },
    user: goToUser,
    users(index) {
      closeListing();
      const current = shown.plan();
      const uses = usesOf(index, current);
      if (uses === null) return;
      const named = shown.names();
      const read = shown.planReading();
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
