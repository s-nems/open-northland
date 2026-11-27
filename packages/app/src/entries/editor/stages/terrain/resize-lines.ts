import type { Place, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import type { CellSize, ResizeAnchor, ResizeFrame } from '@open-northland/editor/model';
import type { ObjectCategory } from '@open-northland/editor/objects';
import { type HeadquartersTest, headquartersOf } from '@open-northland/editor/players';
import { scriptIndex } from '@open-northland/editor/rules';
import type { ResizeLosses } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { shownMapText } from '../../shell/map-text.js';
import { seatColourName } from '../../shell/seat-ink.js';

type ResizeWords = EditorMessages['terrain']['resize'];

/** The places and the rules of one place the list names before it counts the rest: editor design values. */
const LISTED_PLACES = 8;
const LISTED_RULES = 3;

const counted = (forms: PluralForms, count: number, values: Readonly<Record<string, string | number>> = {}) =>
  formatMessage(pluralForm(count, forms, bcp47Tag()), { count, ...values });

/** What each side of a map of `current` cells gains and loses in `frame`: „Dochodzi: …”, „Ubywa: …”. */
export function sideLines(words: ResizeWords, current: CellSize, frame: ResizeFrame): string[] {
  const sides = [
    ['west', frame.west, words.columns],
    ['east', frame.width - current.width - frame.west, words.columns],
    ['north', frame.north, words.rows],
    ['south', frame.height - current.height - frame.north, words.rows],
  ] as const;
  const listed = (grows: boolean) =>
    sides
      .filter(([, amount]) => (grows ? amount > 0 : amount < 0))
      .map(([side, amount, forms]) =>
        formatMessage(words.sides[side], { amount: counted(forms, Math.abs(amount)) }),
      )
      .join(words.joiner);
  const gains = listed(true);
  const loses = listed(false);
  return [
    ...(gains === '' ? [] : [formatMessage(words.gains, { list: gains })]),
    ...(loses === '' ? [] : [formatMessage(words.loses, { list: loses })]),
  ];
}

/** Whether the north took its rows in pairs and gave the odd one to the south. */
export function rowsMovedOver(current: CellSize, frame: ResizeFrame, anchor: ResizeAnchor): boolean {
  if (anchor.includes('n')) return false;
  const grown = frame.height - current.height;
  return (anchor.includes('s') ? grown : Math.trunc(grown / 2)) !== frame.north;
}

/** What the lines of a crop's losses read. */
export interface LostLinesDeps {
  readonly words: EditorMessages;
  /** The script the losses were read from, which names the seats, the starts and the rules. */
  readonly script: ScriptDocument;
  readonly categoryOf: (name: string) => ObjectCategory;
  readonly isHeadquarters: HeadquartersTest;
}

/** Everything `lost` holds, one line per kind with its count, a seat whose start goes first and the cut
 *  places with the rules that name them. */
export function lostLines(deps: LostLinesDeps, lost: ResizeLosses): string[] {
  const { words, script } = deps;
  const { lines } = words.terrain.resize;
  const count = (what: string, amount: number) =>
    amount > 0 ? [formatMessage(lines.count, { what, count: amount })] : [];
  const categories = new Map<string, number>();
  for (const [name, amount] of lost.objects) {
    const label = words.objects.categories[deps.categoryOf(name)].label;
    categories.set(label, (categories.get(label) ?? 0) + amount);
  }
  const units = new Map<keyof typeof lines.units, number>();
  for (const unit of lost.units) units.set(unit.kind, (units.get(unit.kind) ?? 0) + 1);
  const lostIds = new Set(lost.units.map((unit) => unit.id));
  const starts = script.seats.flatMap((entry) => {
    const headquarters = headquartersOf(script.units, entry.seat, deps.isHeadquarters);
    return headquarters !== undefined && lostIds.has(headquarters.id)
      ? [formatMessage(lines.start, { seat: entry.seat, name: seatColourName(entry.colour) })]
      : [];
  });
  const { siege } = lost;
  return [
    ...starts,
    ...[...categories].flatMap(([label, amount]) => count(label, amount)),
    ...count(lines.owned, lost.owned),
    ...count(lines.shoals, lost.shoals),
    ...[...units].flatMap(([kind, amount]) => count(lines.units[kind], amount)),
    ...count(lines.links, lost.links),
    ...placeLines(words.terrain.resize, script, lost.places),
    ...count(lines.weatherRemoved, lost.weather.removed),
    ...count(lines.weatherClipped, lost.weather.clipped),
    ...(siege?.off === true ? [lines.siegeOff] : []),
    ...(siege !== null && !siege.off
      ? [
          ...count(lines.siegeTargets, siege.targets),
          ...count(lines.siegeLandings, siege.landings),
          ...(siege.porters ? [lines.siegePorters] : []),
        ]
      : []),
    ...(lost.heroes?.off === true ? [lines.heroesOff] : count(lines.heroes, lost.heroes?.removed ?? 0)),
    ...count(lines.roads, lost.roads),
    ...count(lines.tinted, lost.tinted),
    ...count(lines.handFixed, lost.handFixed),
    ...count(lines.startPositions, lost.startPositions),
    ...count(lines.marks, lost.marks),
  ];
}

/** A line for each cut place, at most {@link LISTED_PLACES}, then how many more. */
function placeLines(words: ResizeWords, script: ScriptDocument, places: ResizeLosses['places']): string[] {
  const { lines } = words;
  const index = scriptIndex({ script });
  const ruleName = (id: RuleId): string => {
    const at = index.rule(id);
    const number = (at?.run ?? 0) + 1;
    const label = at?.rule.label;
    return label === undefined
      ? formatMessage(lines.ruleNumber, { number })
      : formatMessage(lines.rule, { number, label: shownMapText(label) });
  };
  const placeName = (place: Place): string =>
    formatMessage(lines.place[place.kind], { name: shownMapText(place.label ?? place.id) });
  const items = places.slice(0, LISTED_PLACES).flatMap(({ place, rules, planFields }) => {
    const name = placeName(place);
    const named = rules.slice(0, LISTED_RULES).map(ruleName);
    if (rules.length > LISTED_RULES)
      named.push(formatMessage(lines.moreRules, { count: rules.length - LISTED_RULES }));
    const used =
      rules.length > 0
        ? [counted(lines.placeUsed, rules.length, { place: name, rules: named.join(words.joiner) })]
        : [];
    const planned = planFields > 0 ? [counted(lines.placePlan, planFields, { place: name })] : [];
    return used.length + planned.length === 0
      ? [formatMessage(lines.placeUnused, { place: name })]
      : [...used, ...planned];
  });
  const rest = places.length - LISTED_PLACES;
  return rest > 0 ? [...items, counted(lines.morePlaces, rest)] : items;
}
