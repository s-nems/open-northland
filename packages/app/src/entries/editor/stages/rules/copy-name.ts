import type { CopyName } from '@open-northland/editor/rules';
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
 * carry yet. A copy's copy is named after the rule it came from, never „Fala (kopia) (kopia)”.
 */
export function copyName(words: CopyTemplates): CopyName {
  const copies = [templatePattern(words.copyName), templatePattern(words.copyNumbered)];
  return (label, taken) => {
    const name =
      copies.map((pattern) => pattern.exec(label)?.[1]).find((base) => base !== undefined) ?? label;
    const first = formatMessage(words.copyName, { name });
    if (!taken.has(first)) return first;
    for (let number = FIRST_NUMBERED; ; number += 1) {
      const next = formatMessage(words.copyNumbered, { name, number });
      if (!taken.has(next)) return next;
    }
  };
}

/** What `template` reads as a whole name, the name it was made from caught first. */
function templatePattern(template: string): RegExp {
  const pieces = template.split(/(\{name\}|\{number\})/).map((piece) => {
    if (piece === '{name}') return '(.+)';
    if (piece === '{number}') return '\\d+';
    return piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(`^${pieces.join('')}$`, 'su');
}
