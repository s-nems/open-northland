import type { CatalogueText, MapContent } from '../../model/index.js';
import type { Finding } from '../checker.js';
import type { FixPlace } from '../fix.js';
import type { EditorCheckId } from '../ids.js';
import { fixAt } from '../places.js';
import type { ProblemSubject } from '../subject.js';

/** The main map's subject `thing`. */
export const mainSubject = (thing: ProblemSubject['thing']): ProblemSubject => ({ subMap: null, thing });

/** The whole map as a subject. */
export const MAP_SUBJECT: ProblemSubject = mainSubject({ kind: 'map' });

/** A finding of editor check `check` with the sentence `key` under `check.problems` and the control
 *  that shows `to`, or fills its field when `fills`. */
export function finding(
  map: MapContent,
  check: EditorCheckId,
  subject: ProblemSubject,
  message: { readonly key: string; readonly params?: CatalogueText['params'] },
  to: FixPlace | null,
  fills = false,
): Finding {
  return {
    check,
    subject,
    message: { key: `check.problems.${message.key}`, params: message.params ?? {} },
    fix: to === null ? null : fixAt(map, subject.subMap, to, fills),
  };
}
