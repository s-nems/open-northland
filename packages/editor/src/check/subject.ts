/** A sub-map id; `null` is the main map. */
export type SubMapId = `s${number}`;

/** A rule, place, group, unit, text or page id of FORMAT.md "Identifiers". */
export type SubjectId = `${'r' | 'p' | 'a' | 'sq' | 'g' | 'u' | 't' | 'pg'}${number}`;

/** What a problem is about: the place it jumps to and, with its check id, the key of an intended mark. */
export interface ProblemSubject {
  readonly subMap: SubMapId | null;
  readonly thing:
    | { readonly kind: 'map' }
    | { readonly kind: 'seat'; readonly seat: number }
    | { readonly kind: 'cell'; readonly cell: number }
    | { readonly kind: 'id'; readonly id: SubjectId };
}

/** The `intended[].subject` form of FORMAT.md "Meta document": `<scope>/<id>`, scope empty for the main map. */
export function subjectKey(subject: ProblemSubject): string {
  const scope = subject.subMap ?? '';
  const { thing } = subject;
  switch (thing.kind) {
    case 'map':
      return `${scope}/map`;
    case 'seat':
      return `${scope}/seat${thing.seat}`;
    case 'cell':
      return `${scope}/cell${thing.cell}`;
    case 'id':
      return `${scope}/${thing.id}`;
  }
}
