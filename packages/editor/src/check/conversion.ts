import type { MapDocuments } from '@open-northland/data/map-format';
import type {
  ChangeKind,
  DropReason,
  RawLineReason,
  ScriptLiftReport,
  UnparsedReason,
} from '@open-northland/map-import';
import type { CatalogueText } from '../model/message.js';
import type { Finding } from './checker.js';
import type { CheckId } from './ids.js';

/**
 * What a copy lacks of the original-format map it was converted from (UI.md "Loading an
 * original-format map", „Nie przeniesiono”): rows of its rules the game never reads and so left out,
 * units and their details the game skips, texts and briefing pages its rules name and the folder
 * lacks, and, for a folder or file that held the terrain alone, no script and no texts at all.
 */
export type ConversionLoss =
  | 'unreadRows'
  | 'skippedUnits'
  | 'droppedDetails'
  | 'missingTexts'
  | 'missingPages'
  | 'noScript'
  | 'noTexts';

/** What the conversion changed (UI.md „Zmieniono przy konwersji”): recordings now Ogg Opus, painted
 *  roads now roads of the match, and rules whose condition never holds stored as rules that never do. */
export type ConversionChange =
  | { readonly kind: 'recordings'; readonly count: number; readonly bytes: number }
  | { readonly kind: 'roads' }
  | { readonly kind: 'neverHolds'; readonly count: number };

/** One map's conversion, each kind once and only where it happened, in the order of the types. */
export interface ConversionNotes {
  readonly lost: readonly { readonly kind: ConversionLoss; readonly count: number }[];
  /** Script lines and rows the editor does not type, kept as the original wrote them (UI.md
   *  „Zachowano jako tekst”): the game reads them as before. 0 for none. */
  readonly keptAsText: number;
  readonly changed: readonly ConversionChange[];
}

/** What a „Warto sprawdzić” row of a conversion tells: a loss, or the lines kept as text. */
export type ConversionRowKind = ConversionLoss | 'keptAsText';

/** A raw line keeps what the editor cannot type, whatever its reason. */
const RAW_LINES: Readonly<Record<RawLineReason, ConversionRowKind>> = {
  unknownOpcode: 'keptAsText',
  nameUnresolved: 'keptAsText',
  playerNotASeat: 'keptAsText',
  ruleOutOfScript: 'keptAsText',
  stanceUnreadable: 'keptAsText',
  valueOutOfRange: 'keptAsText',
  groupOfOtherKind: 'keptAsText',
};
/** An unparsed row kept as written; null for one that loses nothing the author wrote. */
const UNPARSED: Readonly<Record<UnparsedReason, ConversionRowKind | null>> = {
  undecodedLine: null,
  seatPastSeats: 'keptAsText',
  nameWithoutRecord: 'keptAsText',
  valueOutOfRange: 'keptAsText',
  pairOfOneSeat: null,
  groupOfOtherKind: 'keptAsText',
  externalOfRepeatedSlot: 'keptAsText',
  labelTooLong: 'keptAsText',
  ruleHeaderOutOfRange: 'keptAsText',
};
/** A row left out; null for a row written twice, which is stored once. */
const DROPPED: Readonly<Record<DropReason, ConversionLoss | null>> = {
  nameOfUnlistedSeat: 'unreadRows',
  repeatedRow: null,
  repeatedConditionSlot: 'unreadRows',
  unitNameUnresolved: 'skippedUnits',
  unitOffMap: 'skippedUnits',
  buildingOnTakenNode: 'skippedUnits',
  unitOfNoSeat: 'skippedUnits',
  unitDetailUnresolved: 'droppedDetails',
  linkToNothing: 'droppedDetails',
  unreadLinePastCap: 'unreadRows',
  unreadTokensCut: 'unreadRows',
};
/** A change of form an author hears of; null for one that plays as the original did. */
const CHANGED: Readonly<Record<ChangeKind, 'neverHolds' | null>> = {
  tokenCount: null,
  wholeMap: null,
  legacyUnit: null,
  repeat: null,
  ruleNeverHolds: 'neverHolds',
  surplusConditionSlots: null,
  neverHolds: null,
  ownerless: null,
};

/** The check each kind of loss, and the lines kept as text last, is a „Warto sprawdzić” row of (UI.md
 *  "Sprawdzenie"), in the order the notes list them. */
const CONVERSION_CHECKS: Readonly<Record<ConversionRowKind, CheckId>> = {
  noScript: 'players.convertedNoScript',
  noTexts: 'texts.convertedNoTexts',
  unreadRows: 'rules.convertedUnread',
  skippedUnits: 'objects.convertedSkipped',
  droppedDetails: 'objects.convertedDetails',
  missingTexts: 'texts.convertedMissingTexts',
  missingPages: 'texts.convertedMissingPages',
  keptAsText: 'rules.convertedAsText',
};
const LOSS_ORDER = (Object.keys(CONVERSION_CHECKS) as ConversionRowKind[]).filter(
  (kind): kind is ConversionLoss => kind !== 'keptAsText',
);

/** Adds each reason's count of `counts` to what `table` counts it toward. */
function tally<Reason extends string>(
  into: Map<ConversionRowKind, number>,
  counts: Readonly<Partial<Record<Reason, number>>>,
  table: Readonly<Record<Reason, ConversionRowKind | null>>,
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
  const { script, strings, briefing, terrain } = map.main;
  const counted = new Map<ConversionRowKind, number>();
  const rules = script.folders.reduce((sum, folder) => sum + folder.rules.length, 0);
  if (script.seats.length === 0 && script.units.length === 0 && rules === 0) counted.set('noScript', 1);
  const records = Object.values(strings.texts);
  if (records.length === 0 && briefing.pages.length === 0) counted.set('noTexts', 1);
  tally(counted, report.rawLines, RAW_LINES);
  tally(counted, report.unparsed, UNPARSED);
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
  let neverHolds = 0;
  for (const [kind, count] of Object.entries(report.changed) as [ChangeKind, number | undefined][])
    if (CHANGED[kind] !== null) neverHolds += count ?? 0;
  if (neverHolds > 0) changed.push({ kind: 'neverHolds', count: neverHolds });

  return {
    lost: LOSS_ORDER.flatMap((kind) => {
      const count = counted.get(kind);
      return count === undefined ? [] : [{ kind, count }];
    }),
    keptAsText: counted.get('keptAsText') ?? 0,
    changed,
  };
}

/** The sentence of a loss, or of the lines kept as text: the editor catalogue's
 *  `check.conversion.<kind>` filled with its count. */
export function conversionText(kind: ConversionRowKind, count: number): CatalogueText {
  return { key: `check.conversion.${kind}`, params: { count } };
}

/** Each loss of `notes`, then its lines kept as text, as a „Warto sprawdzić” finding about the whole
 *  map. */
export function conversionFindings(notes: ConversionNotes): readonly Finding[] {
  const rows: readonly { readonly kind: ConversionRowKind; readonly count: number }[] = [
    ...notes.lost,
    ...(notes.keptAsText > 0 ? [{ kind: 'keptAsText' as const, count: notes.keptAsText }] : []),
  ];
  return rows.map(({ kind, count }) => ({
    check: CONVERSION_CHECKS[kind],
    subject: { subMap: null, thing: { kind: 'map' } },
    message: conversionText(kind, count),
    fix: null,
  }));
}
