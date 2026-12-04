import { MAP_AI_COMBINED_CONDITIONS, MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import type { PlanRefusal } from '@open-northland/editor/players';
import {
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  PATROL_POINTS_MAX,
  PATROL_POINTS_MIN,
} from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';

/** Why the plan stayed as it was, in words: each cap the format sets named with its number, and a name
 *  another condition has. */
export function planRefusalText(
  words: EditorMessages['players']['plan']['refusals'],
  refusal: PlanRefusal,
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
    case 'combinedFull':
      return formatMessage(words.combinedFull, { count: MAP_AI_COMBINED_CONDITIONS });
    case 'combinedLast':
      return words[refusal.refused];
    case 'pointsFull':
      return formatMessage(words.pointsFull, { count: PATROL_POINTS_MAX });
    case 'pointsLast':
      return formatMessage(words.pointsLast, { count: PATROL_POINTS_MIN });
  }
}
