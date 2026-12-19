import type { SubMapId } from '@open-northland/data';
import type {
  AreaId,
  FolderId,
  GroupId,
  PageId,
  PointId,
  RouteId,
  RuleId,
  SignalId,
  SquareId,
  TextId,
  TributeId,
  UnitId,
} from '@open-northland/map-format';

/** A rule, folder, place, group, unit, tribute, signal, text or page id of MAP-FORMAT.md "Identifiers". */
type SubjectId =
  | RuleId
  | FolderId
  | PointId
  | AreaId
  | SquareId
  | RouteId
  | GroupId
  | UnitId
  | TributeId
  | SignalId
  | TextId
  | PageId;

/** What a problem is about: the place it jumps to and, with its check id, the key of an intended mark. */
export interface ProblemSubject {
  /** `null` is the main map. */
  readonly subMap: SubMapId | null;
  readonly thing:
    | { readonly kind: 'map' }
    | { readonly kind: 'seat'; readonly seat: number }
    | { readonly kind: 'cell'; readonly cell: number }
    | { readonly kind: 'id'; readonly id: SubjectId }
    /** 16 lowercase hex digits; assets are map-wide, so the key ignores `subMap`. */
    | { readonly kind: 'asset'; readonly asset: string };
}

/** One key per subject, `<scope>/<id>` with the scope empty for the main map, which tells findings
 *  about the same thing apart from the others. */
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
    case 'asset':
      return `/${thing.asset}`;
  }
}
