import type { MapDocuments } from '@open-northland/map-format';
import type {
  ChangeKind,
  DropReason,
  LostReason,
  ResolvedLine,
  ScriptLiftReport,
} from '@open-northland/map-import';
import { copyLeavesOutSiege } from '../io/copy.js';
import type { MapModel } from '../model/index.js';
import type { CatalogueText } from '../model/message.js';
import type { Check, Finding } from './checker.js';
import type { EditorCheckId } from './ids.js';

/** What a copy lacks of the original-format map it was converted from. */
export type ConversionLoss =
  // Rule lines no editor line holds: an action the game cannot act on left out, a condition stored as
  // one always or never met.
  | 'resolvedLines'
  // Rows the game reads that the map format cannot hold.
  | 'lostRows'
  // Rows about its seats the game does nothing with, left out.
  | 'unreadSeatRows'
  // Units and their details the game skips.
  | 'skippedUnits'
  | 'droppedDetails'
  // Texts and briefing pages its rules name and the folder lacks.
  | 'missingTexts'
  | 'missingPages'
  // A folder or file that held the terrain alone.
  | 'noScript'
  | 'noTexts';

/** What the conversion changed: recordings now Ogg Opus, painted roads now roads of the match, rules
 *  whose condition never holds stored as rules that never do, counts whose matches now keep their
 *  groups, ends with a missing film stored as plain ends, computer times between two seconds stored
 *  as the nearer second, and a siege the copy left out. */
export type ConversionChange =
  | { readonly kind: 'recordings'; readonly count: number; readonly bytes: number }
  | { readonly kind: 'roads' | 'siegeLeftOut' }
  | { readonly kind: ToldChange; readonly count: number };
/** The changes of the script's lift an author hears of, by count. */
type ToldChange = 'neverHolds' | 'keptGroups' | 'filmlessEnd' | 'roundedTimes';

/** One map's conversion, each kind once and only where it happened, in the order of the types. */
export interface ConversionNotes {
  readonly lost: readonly { readonly kind: ConversionLoss; readonly count: number }[];
  /** The rule lines no line of the editor holds, each with what the conversion made of it; the first
   *  of them where the report names fewer than it counted. */
  readonly resolved: readonly ResolvedLine[];
  readonly changed: readonly ConversionChange[];
}

/** A row the game reads that the format cannot hold: each is a loss. */
const LOST: Readonly<Record<LostReason, ConversionLoss>> = {
  seatPastSeats: 'lostRows',
  nameWithoutRecord: 'lostRows',
  nameUnfaithful: 'lostRows',
  valueOutOfRange: 'lostRows',
  externalOfRepeatedSlot: 'lostRows',
  ruleHeaderOutOfRange: 'lostRows',
  allowRow: 'lostRows',
  goalOfNoGoods: 'lostRows',
  figureNotPlayed: 'lostRows',
  partialSoldierBan: 'lostRows',
};
/** A row left out; null for one that loses nothing the author meant: a line nothing reads, a row
 *  written twice, a pair of one seat. */
const DROPPED: Readonly<Record<DropReason, ConversionLoss | null>> = {
  undecodedLine: null,
  nameOfUnlistedSeat: 'unreadSeatRows',
  flagOfUnlistedSeat: 'unreadSeatRows',
  pairOfOneSeat: null,
  relationOfNoSeat: 'unreadSeatRows',
  banOfNothing: 'unreadSeatRows',
  repeatedRow: null,
  repeatedConditionSlot: 'unreadSeatRows',
  unitNameUnresolved: 'skippedUnits',
  houseInNoSet: 'skippedUnits',
  unitOffMap: 'skippedUnits',
  buildingOnTakenNode: 'skippedUnits',
  unitOfNoSeat: 'skippedUnits',
  unitNotOffered: 'skippedUnits',
  unitOfAnimalTribe: 'skippedUnits',
  unitJobNotAPerson: 'skippedUnits',
  monsterDetail: 'droppedDetails',
  unitDetailUnresolved: 'droppedDetails',
  linkToNothing: 'droppedDetails',
  repeatedRole: 'droppedDetails',
  linkOfNoRole: 'droppedDetails',
  linkUnfit: 'droppedDetails',
  builderLink: 'droppedDetails',
  unreadExperience: 'droppedDetails',
};
/** A change of form an author hears of; null for one that plays as the original did. */
const CHANGED: Readonly<Record<ChangeKind, ToldChange | null>> = {
  tokenCount: null,
  wholeMap: null,
  legacyUnit: null,
  repeat: null,
  ruleNeverHolds: 'neverHolds',
  neededOne: null,
  clampedValue: null,
  unsignedMask: null,
  namedForm: null,
  keptGroups: 'keptGroups',
  filmlessEnd: 'filmlessEnd',
  heldAtOnce: null,
  surplusConditionSlots: null,
  neverHolds: null,
  ownerless: null,
  roundedTime: 'roundedTimes',
  labelCut: null,
  grownAnimal: null,
};
const TOLD_ORDER: readonly ToldChange[] = ['neverHolds', 'keptGroups', 'filmlessEnd', 'roundedTimes'];

/** The check each kind of loss is a „Warto sprawdzić” row of, in the order the notes list them. */
const CONVERSION_CHECKS: Readonly<Record<ConversionLoss, EditorCheckId>> = {
  noScript: 'players.convertedNoScript',
  noTexts: 'texts.convertedNoTexts',
  resolvedLines: 'rules.convertedLines',
  lostRows: 'rules.convertedLost',
  unreadSeatRows: 'players.convertedUnread',
  skippedUnits: 'objects.convertedSkipped',
  droppedDetails: 'objects.convertedDetails',
  missingTexts: 'texts.convertedMissingTexts',
  missingPages: 'texts.convertedMissingPages',
};
const LOSS_ORDER = Object.keys(CONVERSION_CHECKS) as ConversionLoss[];

/** Adds each reason's count of `counts` to what `table` counts it toward. */
function tally<Reason extends string>(
  into: Map<ConversionLoss, number>,
  counts: Readonly<Partial<Record<Reason, number>>>,
  table: Readonly<Record<Reason, ConversionLoss | null>>,
): void {
  for (const [reason, count] of Object.entries(counts) as [Reason, number | undefined][]) {
    const loss = table[reason];
    if (loss !== null && count !== undefined && count > 0) into.set(loss, (into.get(loss) ?? 0) + count);
  }
}

/**
 * The notes of a converted main map: `report` is how its script lifted, `map` the documents the
 * conversion wrote. A text record with no language is a text the rules name and the folder lacks; a
 * converted page with no language is a page they open and the folder lacks.
 */
export function conversionNotes(report: ScriptLiftReport, map: MapDocuments): ConversionNotes {
  const { script, texts, briefing, terrain } = map.main;
  const counted = new Map<ConversionLoss, number>();
  const rules = script.folders.reduce((sum, folder) => sum + folder.rules.length, 0);
  if (script.seats.length === 0 && script.units.length === 0 && rules === 0) counted.set('noScript', 1);
  const records = Object.values(texts.texts);
  if (records.length === 0 && briefing.pages.length === 0) counted.set('noTexts', 1);
  const resolved = Object.values(report.untypedLines).reduce((sum, count) => sum + count, 0);
  if (resolved > 0) counted.set('resolvedLines', resolved);
  tally(counted, report.lost, LOST);
  tally(counted, report.dropped, DROPPED);
  const missingTexts = records.filter((record) => Object.keys(record).length === 0).length;
  if (missingTexts > 0) counted.set('missingTexts', missingTexts);
  const missingPages = briefing.pages.filter(
    (page) => 'converted' in page && Object.keys(page.converted).length === 0,
  ).length;
  if (missingPages > 0) counted.set('missingPages', missingPages);

  const changed: ConversionChange[] = [];
  const recordings = map.meta.assets.filter((asset) => asset.type === 'audio/ogg');
  if (recordings.length > 0)
    changed.push({
      kind: 'recordings',
      count: recordings.length,
      bytes: recordings.reduce((sum, asset) => sum + asset.bytes, 0),
    });
  if (terrain.roads.nodes.length > 0) changed.push({ kind: 'roads' });
  if (copyLeavesOutSiege(map)) changed.push({ kind: 'siegeLeftOut' });
  const told = new Map<ToldChange, number>();
  for (const [kind, count] of Object.entries(report.changed) as [ChangeKind, number | undefined][]) {
    const as = CHANGED[kind];
    if (as !== null) told.set(as, (told.get(as) ?? 0) + (count ?? 0));
  }
  for (const kind of TOLD_ORDER) {
    const count = told.get(kind) ?? 0;
    if (count > 0) changed.push({ kind, count });
  }

  return {
    lost: LOSS_ORDER.flatMap((kind) => {
      const count = counted.get(kind);
      return count === undefined ? [] : [{ kind, count }];
    }),
    resolved: report.resolvedLines,
    changed,
  };
}

/** The sentence of a loss: the editor catalogue's `check.conversion.<kind>` filled with its count. */
export function conversionText(kind: ConversionLoss, count: number): CatalogueText {
  return { key: `check.conversion.${kind}`, params: { count } };
}

/** The losses of a map's conversion as a check of its problems: a „Warto sprawdzić” row about the
 *  whole map for each kind. It reads no part of the map, so it runs once and no edit reruns it. */
export function conversionCheck(notes: ConversionNotes): Check<MapModel> {
  const findings: readonly Finding[] = notes.lost.map(({ kind, count }) => ({
    check: CONVERSION_CHECKS[kind],
    subject: { subMap: null, thing: { kind: 'map' } },
    message: conversionText(kind, count),
    fix: null,
  }));
  return { ids: Object.values(CONVERSION_CHECKS), run: () => findings };
}
