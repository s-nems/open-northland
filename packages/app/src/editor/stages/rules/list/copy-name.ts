import type { CopyName } from '@open-northland/editor/rules';
import { copiedFrom } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';

/** The number of the second copy of a rule: the first carries none. */
const FIRST_NUMBERED = 2;

/** The templates of a copy's name: „{name} (kopia)”, then „{name} (kopia {number})”. */
export interface CopyTemplates {
  readonly copyName: string;
  readonly copyNumbered: string;
}

/**
 * The name of a rule's copy: „Fala (kopia)”, else „Fala (kopia 2)” and on, the first a rule does not
 * carry yet, a copy's copy named after the rule it came from.
 */
export function copyName(words: CopyTemplates): CopyName {
  return (label, taken) => {
    const name = copiedFrom([words.copyName, words.copyNumbered], label);
    const first = formatMessage(words.copyName, { name });
    if (!taken.has(first)) return first;
    for (let number = FIRST_NUMBERED; ; number += 1) {
      const next = formatMessage(words.copyNumbered, { name, number });
      if (!taken.has(next)) return next;
    }
  };
}
