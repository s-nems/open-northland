import { MAP_AI_COMBINED_CONDITIONS, MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import { type ComputerSeat, MAX_LABEL_CHARS, MAX_LIST_ENTRIES } from '@open-northland/data/map-format';
import type { PlanRefusal } from '@open-northland/editor/players';
import type { PlanNames } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { GAP } from '../../rules/reading.js';

/** Why the plan stayed as it was, in words: each cap the format sets named with its number, a name
 *  another condition has, and the delays that count from a condition kept. */
export function planRefusalText(
  words: EditorMessages['players']['plan']['refusals'],
  refusal: PlanRefusal,
  plan: ComputerSeat,
  names: Pick<PlanNames, 'condition'>,
  joiner: string,
): string {
  switch (refusal.refused) {
    case 'slotsFull':
      return formatMessage(words.slotsFull, { count: MAP_AI_CONDITION_SLOTS });
    case 'tasksFull':
      return formatMessage(words.tasksFull, { count: MAX_LIST_ENTRIES });
    case 'nameTaken':
      return formatMessage(words.nameTaken, { name: refusal.name });
    case 'nameLong':
      return formatMessage(words.nameLong, { count: MAX_LABEL_CHARS });
    case 'countedFrom': {
      // Only a delay counts from another condition, and a delay holds a slot of its own.
      const slotOf = (at: number): number | undefined => {
        const row = plan.conditions[at];
        return row === undefined || row.kind === 'signalRaised' ? undefined : row.slot;
      };
      const list = refusal.by.map((at) => names.condition(slotOf(at) ?? -1) ?? GAP);
      return formatMessage(words.countedFrom, { names: list.join(joiner) });
    }
    case 'combinedFull':
      return formatMessage(words.combinedFull, { count: MAP_AI_COMBINED_CONDITIONS });
    case 'noSource':
    case 'combinedLast':
      return words[refusal.refused];
  }
}
