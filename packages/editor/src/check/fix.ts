import type { Language, Seat, SubMapId } from '@open-northland/data';
import type {
  AreaId,
  GroupId,
  PageId,
  PointId,
  RuleId,
  ScriptDocument,
  SquareId,
  TextId,
  UnitId,
} from '@open-northland/map-format';
import type { CatalogueText, StageId } from '../model/index.js';
import type { ProblemSubject } from './subject.js';

/** An add-on of the Mechaniki tab: a module of the script. */
export type AddonName = keyof ScriptDocument['modules'];

/**
 * The control a finding's fix lands on. A rule, a group, a place, a seat and a unit are of the finding's
 * scope (`subject.subMap`), which a stage edits once the view shows it; a text and a page name their
 * scope, since the Texts stage lists every scope's.
 */
export type FixPlace =
  | {
      readonly kind: 'rule';
      readonly rule: RuleId;
      /** The line whose field fixes it, when one does. */
      readonly line?: { readonly list: 'conditions' | 'actions'; readonly index: number };
    }
  | { readonly kind: 'ending' }
  | { readonly kind: 'addon'; readonly addon: AddonName }
  | { readonly kind: 'group'; readonly group: GroupId }
  | { readonly kind: 'place'; readonly place: PointId | AreaId | SquareId }
  | { readonly kind: 'seat'; readonly seat: Seat }
  /** A field of the seat's computer plan, by its path in the plan. */
  | { readonly kind: 'plan'; readonly seat: Seat; readonly path: readonly (string | number)[] }
  | { readonly kind: 'players' }
  /** A unit on the map, which Obiekty shows selected. */
  | { readonly kind: 'unit'; readonly unit: UnitId }
  | { readonly kind: 'text'; readonly subMap: SubMapId | null; readonly text: TextId }
  | { readonly kind: 'page'; readonly subMap: SubMapId | null; readonly page: PageId }
  /** The table of „Teksty reguł” with only the texts `language` misses, the first of them focused. */
  | { readonly kind: 'missingTexts'; readonly language: Language }
  | { readonly kind: 'description' }
  /** What the map is a mode of, on „Mapa”. */
  | { readonly kind: 'mode' }
  | { readonly kind: 'file'; readonly asset: string }
  /** The finding's place on the map in the stage that edits it. */
  | { readonly kind: 'map'; readonly stage: 'terrain' | 'objects' };

/** The stage that shows the control `to` names. */
export function stageOfFix(to: FixPlace): StageId {
  switch (to.kind) {
    case 'rule':
    case 'ending':
    case 'addon':
    case 'group':
    case 'place':
      return 'rules';
    case 'seat':
    case 'plan':
    case 'players':
      return 'players';
    case 'text':
    case 'page':
    case 'missingTexts':
    case 'description':
    case 'mode':
    case 'file':
      return 'texts';
    case 'unit':
      return 'objects';
    case 'map':
      return to.stage;
  }
}

/** The control that leads to a finding's fix, named after the fix („Postaw start gracza 3”). */
export interface Fix {
  readonly label: CatalogueText;
  readonly to: FixPlace;
}

/**
 * The scope the view must show to reach the fix of a finding about `subject`, while it shows `shown`:
 * the finding's own, or undefined where the view shown reaches it, as the Texts stage reaches every
 * scope's texts and pages.
 */
export function scopeToShow(
  subject: ProblemSubject,
  fix: Fix | null,
  shown: SubMapId | null,
): SubMapId | null | undefined {
  if (subject.subMap === shown) return undefined;
  return fix !== null && stageOfFix(fix.to) === 'texts' ? undefined : subject.subMap;
}
