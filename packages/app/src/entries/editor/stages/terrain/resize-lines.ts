import type { Place, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import type { CellSize, ResizeAnchor, ResizeFrame } from '@open-northland/editor/model';
import type { ObjectCategory } from '@open-northland/editor/objects';
import { type HeadquartersTest, headquartersOf } from '@open-northland/editor/players';
import { scriptIndex } from '@open-northland/editor/rules';
import type { ResizeLosses, ResizeStrays } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { shownMapText } from '../../shell/map-text.js';
import { seatColourName } from '../../shell/seat-ink.js';

type ResizeWords = EditorMessages['terrain']['resize'];

/** The places and the rules of one place the list names before it counts the rest: editor design values. */
const LISTED_PLACES = 8;
const LISTED_RULES = 3;

const counted = (forms: PluralForms, count: number, values: Readonly<Record<string, string | number>> = {}) =>
  formatMessage(pluralForm(count, forms, bcp47Tag()), {
    count: new Intl.NumberFormat(bcp47Tag()).format(count),
    ...values,
  });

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

/** Everything `lost` holds, one line per kind with its count, in the order an author weighs them: the
 *  seats whose start goes, the units, the cut places with the rules that name them, the add-ons, the
 *  briefing's views, the weather, then the landscape and the marks. */
export function lostLines(deps: LostLinesDeps, lost: ResizeLosses): string[] {
  const { words, script } = deps;
  const { lines } = words.terrain.resize;
  const numbers = new Intl.NumberFormat(bcp47Tag());
  const count = (what: string, amount: number) =>
    amount > 0 ? [formatMessage(lines.count, { what, count: numbers.format(amount) })] : [];
  const categories = new Map<ObjectCategory, number>();
  for (const [name, amount] of lost.objects) {
    const category = deps.categoryOf(name);
    categories.set(category, (categories.get(category) ?? 0) + amount);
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
    ...[...units].flatMap(([kind, amount]) => count(lines.units[kind], amount)),
    ...count(lines.links, lost.links),
    ...count(lines.offers, lost.offers),
    ...placeLines(words.terrain.resize, script, lost.places),
    ...(siege?.off === true ? [lines.siegeOff] : []),
    ...(siege !== null && !siege.off
      ? [
          ...count(lines.siegeTargets, siege.targets),
          ...count(lines.siegeLandings, siege.landings),
          ...(siege.porters ? [lines.siegePorters] : []),
        ]
      : []),
    ...(lost.heroes?.off === true ? [lines.heroesOff] : count(lines.heroes, lost.heroes?.removed ?? 0)),
    ...(lost.views > 0 ? [counted(lines.views, lost.views)] : []),
    ...count(lines.weatherRemoved, lost.weather.removed),
    ...count(lines.weatherClipped, lost.weather.clipped),
    // In the count line's words, so a category reads as the running list does.
    ...[...categories].flatMap(([category, amount]) =>
      amount > 0 ? [counted(words.objects.count[category], amount)] : [],
    ),
    ...count(lines.owned, lost.owned),
    ...count(lines.shoals, lost.shoals),
    ...count(lines.roads, lost.roads),
    ...count(lines.tinted, lost.tinted),
    ...count(lines.handFixed, lost.handFixed),
    ...count(lines.startPositions, lost.startPositions),
    ...count(lines.marks, lost.marks),
  ];
}

/** What the fields a crop empties mean: the game refuses the map until they are filled in, and the
 *  rules with one wait under „Do uzupełnienia”. */
export function emptiedLines(words: ResizeWords, lost: ResizeLosses): string[] {
  const rules = lost.places.some((place) => place.rules.length > 0);
  if (!rules && !lost.places.some((place) => place.planFields > 0)) return [];
  return rules ? [words.emptied, words.emptiedRules] : [words.emptied];
}

/** What stood off the old map already and moves on with the map, a line a kind. */
export function strayLines(words: ResizeWords, strays: ResizeStrays): string[] {
  return [
    ...(strays.places > 0 ? [counted(words.strayPlaces, strays.places)] : []),
    ...(strays.views > 0 ? [counted(words.strayViews, strays.views)] : []),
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
    formatMessage(lines.place[place.kind], {
      name:
        place.label === undefined
          ? formatMessage(lines.unnamed, { x: place.hx, y: place.hy })
          : shownMapText(place.label),
    });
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
