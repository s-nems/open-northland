import type { CellSize, ResizeAnchor, ResizeFrame } from '@open-northland/editor/model';
import type { ObjectCategory } from '@open-northland/editor/objects';
import { type HeadquartersTest, headquartersOf } from '@open-northland/editor/players';
import { scriptIndex } from '@open-northland/editor/rules';
import type { ResizeLosses, ResizeStrays } from '@open-northland/editor/terrain';
import type { Place, RuleId, ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage, formatNumber, type PluralForms } from '../../../i18n/index.js';
import { ruleName } from '../../reading/names.js';
import { shownMapText } from '../../shell/map-text.js';
import { seatColourName } from '../../shell/seat-ink.js';

type ResizeWords = EditorMessages['terrain']['resize'];

/** The places and the rules of one place the list names before it counts the rest: editor design values. */
const LISTED_PLACES = 8;
const LISTED_RULES = 3;

const counted = (forms: PluralForms, count: number, values: Readonly<Record<string, string | number>> = {}) =>
  countText(forms, count, bcp47Tag(), { count: formatNumber(count), ...values });

/** What each side of a map of `current` cells gains and loses in `frame`: „Dochodzi: …”, „Ubywa: …”. */
export function sideLines(all: EditorMessages, current: CellSize, frame: ResizeFrame): string[] {
  const words = all.terrain.resize;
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
      .join(all.shell.listJoiner);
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
  const count = (what: string, amount: number) =>
    amount > 0 ? [formatMessage(lines.count, { what, count: formatNumber(amount) })] : [];
  const categories = new Map<ObjectCategory, number>();
  for (const [name, amount] of lost.objects) {
    const category = deps.categoryOf(name);
    categories.set(category, (categories.get(category) ?? 0) + amount);
  }
  const units = new Map<keyof typeof lines.units, number>();
  for (const unit of lost.units) {
    // A monster is counted among the people.
    const kind = unit.kind === 'monster' ? 'person' : unit.kind;
    units.set(kind, (units.get(kind) ?? 0) + 1);
  }
  const lostIds = new Set(lost.units.map((unit) => unit.id));
  const starts = script.seats.flatMap((entry) => {
    const headquarters = headquartersOf(script.units, entry.seat, deps.isHeadquarters);
    return headquarters !== undefined && lostIds.has(headquarters.id)
      ? [formatMessage(lines.start, { seat: entry.seat, name: seatColourName(entry.color) })]
      : [];
  });
  const { siege } = lost;
  return [
    ...starts,
    ...[...units].flatMap(([kind, amount]) => count(lines.units[kind], amount)),
    ...count(lines.links, lost.links),
    ...count(lines.offers, lost.offers),
    ...placeLines(words, script, lost.places),
    ...(siege?.off === true ? [lines.siegeOff] : []),
    ...(siege !== null && !siege.off
      ? [
          ...count(lines.siegeTargets, siege.targets),
          ...count(lines.siegeLandings, siege.landings),
          ...(siege.porters ? [lines.siegePorters] : []),
        ]
      : []),
    ...(lost.views > 0 ? [counted(lines.views, lost.views)] : []),
    ...(lost.mapViews > 0 ? [counted(lines.mapViews, lost.mapViews)] : []),
    ...count(lines.weatherRemoved, lost.weather.removed),
    ...count(lines.weatherClipped, lost.weather.clipped),
    ...[...categories].flatMap(([category, amount]) => count(lines.categories[category], amount)),
    ...count(lines.owned, lost.owned),
    ...count(lines.shoals, lost.shoals),
    ...count(lines.roads, lost.roads),
    ...count(lines.tinted, lost.tinted),
    ...count(lines.handFixed, lost.handFixed),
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
    ...(strays.mapViews > 0 ? [counted(words.strayMapViews, strays.mapViews)] : []),
  ];
}

/** A line for each cut place, at most {@link LISTED_PLACES}, then how many more. */
function placeLines(words: EditorMessages, script: ScriptDocument, places: ResizeLosses['places']): string[] {
  const { lines } = words.terrain.resize;
  const index = scriptIndex({ script });
  const ruleNameOf = (id: RuleId): string => {
    const at = index.rule(id);
    return ruleName(words.rules.list, (at?.run ?? 0) + 1, at?.rule.label);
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
    const named = rules.slice(0, LISTED_RULES).map(ruleNameOf);
    if (rules.length > LISTED_RULES)
      named.push(formatMessage(lines.moreRules, { count: rules.length - LISTED_RULES }));
    const used =
      rules.length > 0
        ? [counted(lines.placeUsed, rules.length, { place: name, rules: named.join(words.shell.listJoiner) })]
        : [];
    const planned = planFields > 0 ? [counted(lines.placePlan, planFields, { place: name })] : [];
    return used.length + planned.length === 0
      ? [formatMessage(lines.placeUnused, { place: name })]
      : [...used, ...planned];
  });
  const rest = places.length - LISTED_PLACES;
  return rest > 0 ? [...items, counted(lines.morePlaces, rest)] : items;
}
