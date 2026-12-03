import { CHEST_TYPE_NAMES, NAMED_SEAT_PLAYER } from '@open-northland/data';
import { type BuildingHouse, houseOf } from '@open-northland/editor/objects';
import {
  doneAtStart,
  GAP,
  goalSentence,
  isPeopleLine,
  resultSentence,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  sentenceText,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  idNumber,
  type Place,
  type ScriptDocument,
  storedIn,
  UNTAGGED_GROUPS,
} from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';
import { type ContentChoice, type ContentChoices, repeatedNames } from '../reading/choices.js';
import { shownLabel } from '../reading/names.js';
import type { RuleReading } from '../reading/reading.js';
import { askWords, tributeAsks } from '../reading/tribute-asks.js';
import { shownMapText } from '../shell/map-text.js';

/** An entry of a slot's list: its words, the value it writes and the further fields it writes with
 *  it, a building's set, variant and stage, and the heading of the section it stands under. */
export interface SlotChoice {
  readonly label: string;
  readonly section?: string;
  readonly detail?: string;
  /** Why the slot does not take this entry; absent where it does. */
  readonly refused?: string;
  /** A seat's lobby colour in CSS. */
  readonly swatch?: string;
  readonly value: unknown;
  readonly with?: Readonly<Record<string, unknown>>;
  /** The building the entry stands for, whose picture the list shows. */
  readonly house?: BuildingHouse;
}

/** What a slot's list reads: the shown scope's script and its index, its pages, the map's sub-maps
 *  with why a start of one would be refused, and the content. */
export interface ChoiceSource {
  readonly script: ScriptDocument;
  readonly index: ScriptIndex;
  readonly pages: readonly { readonly id: string; readonly label: string }[];
  readonly subMaps: readonly { readonly id: string; readonly refused?: string }[];
  readonly choices: ContentChoices;
  readonly reading: RuleReading;
  readonly words: EditorMessages['rules'];
}

const SEAT_FIELD = 'seat';
/** The characters of a rule's sentence its entry shows under the rule's title, an editor design
 *  value: enough to tell rules of one name apart on one line of the popover. */
const SENTENCE_START = 56;
const ELLIPSIS = '…';
/** The field that names the graphic of the chest whose contents a line names. */
const CHEST_OBJECT_FIELD = 'object';
/** What stands between the parts of an entry's detail. */
const DETAIL_GAP = ' · ';

/** The start of `sentence`: all of it within {@link SENTENCE_START} characters, else the whole words that
 *  fit, or the characters where it has no space, and an ellipsis. */
function sentenceStart(sentence: string): string {
  const characters = [...sentence];
  if (characters.length <= SENTENCE_START) return sentence;
  const head = characters.slice(0, SENTENCE_START).join('');
  const space = head.lastIndexOf(' ');
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}${ELLIPSIS}`;
}

/** A content list by name; a name two entries share shows the entry's own name in the content beside it. */
function content(list: readonly ContentChoice[]): SlotChoice[] {
  const repeated = repeatedNames(list);
  return list.map(({ slug, name }) => ({
    label: name,
    ...(repeated.has(name) ? { detail: slug } : {}),
    value: slug,
  }));
}

/** The jobs a line that gives people offers, each section under its heading. */
function peopleJobs(source: ChoiceSource): SlotChoice[] {
  const headings = source.words.slots.jobSections;
  return source.choices.peopleJobs.flatMap(({ section, jobs }) =>
    content(jobs).map((entry) => ({ ...entry, section: headings[section] })),
  );
}

/** Where a place lies, as a sentence names a place without a name: „10, 12 (zasięg 5 hexów)”. */
export function placeWhere(place: Place, source: Pick<ChoiceSource, 'reading' | 'words'>): string {
  const { values } = source.words.vocabulary;
  const { plural } = source.reading.context;
  const hexes = (count: number) => formatMessage(plural(count, values.hexes), { count });
  const at = { x: place.hx, y: place.hy };
  switch (place.kind) {
    case 'point':
      return formatMessage(values.point, at);
    case 'area':
      return formatMessage(values.area, { ...at, range: hexes(place.range) });
    case 'square':
      return formatMessage(values.square, { ...at, range: hexes(place.range) });
  }
}

function seats(source: ChoiceSource, form: 'wild' | 'every' | null): SlotChoice[] {
  const { words, reading } = source;
  const { values } = words.vocabulary;
  const seated = source.script.seats.map(({ seat, tribe, control }) => {
    const chip = reading.names.seatChip(seat);
    return {
      label: reading.names.seatText(seat),
      detail: [reading.names.content('tribe', tribe), words.slots.controls[control]].join(DETAIL_GAP),
      ...(chip === undefined ? {} : { swatch: chip.fill }),
      value: seat,
    };
  });
  if (form === null) return seated;
  const name = form === 'wild' ? values.wild : values.every;
  return [...seated, { label: formatMessage(values.seat, { number: NAMED_SEAT_PLAYER, name }), value: form }];
}

type PlacePick = Extract<SlotPick, { readonly kind: 'place' }>;
type GroupPick = Extract<SlotPick, { readonly kind: 'group' }>;

/** The places of a kind, then the named form the slot takes in a place's stead. */
function places(source: ChoiceSource, kind: Place['kind'], named: PlacePick['named']): SlotChoice[] {
  const listed: SlotChoice[] = source.script.places
    .filter((place) => place.kind === kind)
    .map((place) => {
      const where = placeWhere(place, source);
      return place.label === undefined
        ? { label: where, value: place.id }
        : { label: shownMapText(place.label), detail: where, value: place.id };
    });
  const { slots } = source.words;
  if (named === null) return listed;
  const label = { wholeMap: slots.wholeMap, clear: slots.clearMarker, anywhere: slots.anywhere }[named];
  return [...listed, { label, value: named }];
}

/** Each value of a closed choice as the sentence the line of `slot` reads with it in field `field`. */
function readings(
  source: ChoiceSource,
  { list, line }: SlotLine,
  field: string,
  values: readonly string[],
): SlotChoice[] {
  const { context } = source.reading;
  return values.map((value) => {
    // A field of the line's own, set to one of its values, keeps it a line of its kind.
    const read =
      list === 'conditions'
        ? goalSentence({ ...line, [field]: value } as ConditionLine, context)
        : resultSentence({ ...line, [field]: value } as ActionLine, context);
    return { label: sentenceText(read, GAP), value };
  });
}

/** Groups in the order of the numbers the game knows them by. */
export const byNumber = (a: { readonly id: string }, b: { readonly id: string }): number =>
  idNumber(a.id) - idNumber(b.id);

function groups(source: ChoiceSource, { groups: kinds, keep, noGroup, untagged }: GroupPick): SlotChoice[] {
  const { slots } = source.words;
  const members = new Map<string, number>();
  for (const unit of source.script.units) {
    if ('group' in unit && unit.group !== undefined)
      members.set(unit.group, (members.get(unit.group) ?? 0) + 1);
  }
  const listed = source.script.groups
    .filter((group) => kinds.includes(group.kind))
    .sort(byNumber)
    .map((group) => {
      const count = members.get(group.id) ?? 0;
      return {
        label: shownLabel(group.label) ?? formatMessage(slots.groupNumber, { number: idNumber(group.id) }),
        detail: count === 0 ? slots.emptyGroup : formatMessage(slots.members, { count }),
        value: group.id,
      };
    });
  const unnumbered = untagged
    ? kinds.map((kind) => ({
        label: slots[UNTAGGED_GROUPS[kind]],
        detail: slots.untaggedNote,
        value: UNTAGGED_GROUPS[kind],
      }))
    : [];
  // A count that may keep its matches' groups takes them out of their groups at none.
  const none = noGroup === null ? [] : [{ label: keep ? slots.leaveGroups : slots.noGroup, value: noGroup }];
  return [...listed, ...unnumbered, ...none, ...(keep ? [{ label: slots.keep, value: 'keep' }] : [])];
}

/** The looks of the building set of the tribe `seat` plays and of the sets every nation shares, every
 *  look without a seat, under their set's name; each writes the set, variant and stage beside its house
 *  type, and shows its variant, stage and whether only maps place it. */
function houses(source: ChoiceSource, seat: unknown): SlotChoice[] {
  const tribe = typeof seat === 'number' ? source.reading.names.seatTribe(seat) : undefined;
  const own = source.choices.houses.filter(
    (house) => tribe === undefined || house.tribe === undefined || house.tribe === tribe,
  );
  return own.map((house) => {
    const detail = [house.variant, house.stageName, house.mapOnly ? source.words.slots.mapOnly : undefined]
      .filter((part) => part !== undefined)
      .join(DETAIL_GAP);
    const with_ = { set: house.set, variant: house.variant, stage: house.stage };
    return {
      label: house.name,
      section: house.setName,
      ...(detail === '' ? {} : { detail }),
      value: house.slug,
      with: with_,
      house: houseOf({ houseType: house.slug, ...with_ }),
    };
  });
}

/** The sub-maps by title, two of one title told apart as their names say them, one a start of would
 *  lead back refused. */
function subMaps(source: ChoiceSource): SlotChoice[] {
  return source.subMaps.map(({ id, refused }) => ({
    label: source.reading.names.subMap(id) ?? id,
    value: id,
    ...(refused === undefined ? {} : { refused }),
  }));
}

/** Signals by name, the number the game knows each by beside it. */
function numbered(
  rows: readonly { readonly id: string; readonly label?: string | undefined }[],
  unnamed: string,
  slotWords: string,
): SlotChoice[] {
  return rows.map(({ id, label }) => ({
    label: shownLabel(label) ?? unnamed,
    detail: formatMessage(slotWords, { slot: idNumber(id) }),
    value: id,
  }));
}

/**
 * The entries of the list a slot of kind `pick` opens on, or null for a kind that
 * takes a typed value or a row of words instead; `slot` is the rule line the slot stands in, whose seat
 * a building's list keeps to and whose wait for a rule refuses one done from the start, none for a slot
 * of no rule line, as a computer plan's. Lists of the map's things come in their order, groups by
 * number, the content's by name.
 */
export function slotChoices(
  pick: SlotPick,
  source: ChoiceSource,
  slot: SlotLine | null = null,
): readonly SlotChoice[] | null {
  const { choices, words, reading } = source;
  const { slots } = words;
  switch (pick.kind) {
    case 'seat':
      return seats(source, pick.form);
    case 'tribe':
      return content(choices.tribes);
    case 'species':
      return content(choices.species);
    case 'age':
      return content(choices.ages);
    case 'content': {
      if (pick.content === 'job' && slot !== null && isPeopleLine(slot.line)) return peopleJobs(source);
      const lists = {
        job: choices.jobs,
        vehicleType: choices.vehicles,
        good: choices.goods,
        equipment: choices.equipment,
        houseType: choices.buildings,
      };
      return content(lists[pick.content]);
    }
    case 'house':
      return houses(source, slot === null ? null : storedIn(slot.line, SEAT_FIELD));
    case 'landscape':
    case 'chest': {
      // A chest is laid with its contents, so only the line that names them takes one.
      const chest = pick.kind === 'chest';
      return choices.landscapes
        .filter(({ slug }) => choices.chests.includes(slug) === chest)
        .map(({ slug, largest }) => ({
          label: reading.names.content('landscape', slug),
          ...(chest ? {} : { detail: formatMessage(slots.sizes, { largest }) }),
          value: slug,
        }));
    }
    case 'chestType': {
      // What the chest of the line hands out, beside the name the script stores.
      const object = slot === null ? null : storedIn(slot.line, CHEST_OBJECT_FIELD);
      const chest = typeof object === 'string' ? object : null;
      return CHEST_TYPE_NAMES.map((contents) => ({
        label: reading.names.chestType(contents, chest) ?? words.vocabulary.values.emptyChest,
        detail: contents,
        value: contents,
      }));
    }
    case 'place':
      return places(source, pick.place, pick.named);
    case 'group':
      return groups(source, pick);
    case 'limit':
      return [{ label: slots.all, value: 'all' }];
    case 'reading':
      return slot === null ? null : readings(source, slot, pick.field, pick.values);
    case 'rule': {
      // „już zadziałała” holds from the start for a rule the game reads as done before it fires.
      const waits = slot?.line.kind === 'ruleLastHeld';
      return source.script.folders.flatMap((folder) =>
        folder.rules.map((rule) => {
          const done = waits ? doneAtStart(rule) : null;
          return {
            label: reading.title(rule.id),
            detail: sentenceStart(reading.sentence(rule)),
            value: rule.id,
            ...(done === null ? {} : { refused: slots.doneAtStart[done] }),
          };
        }),
      );
    }
    case 'page':
      return source.pages.map((page) => ({ label: shownMapText(page.label), value: page.id }));
    case 'tribute':
      return source.script.tributes.map(({ id, label }) => ({
        label:
          shownLabel(label) ??
          tributeAsks(source.index, id, reading.names, askWords(source.words)) ??
          slots.tributeUnnamed,
        detail: formatMessage(slots.slot, { slot: idNumber(id) }),
        value: id,
      }));
    case 'signal':
      return numbered(source.script.signals, slots.signalUnnamed, slots.slot);
    case 'counter':
      return numbered(source.script.counters ?? [], slots.counterUnnamed, slots.slot);
    case 'map':
      return pick.separate ? null : subMaps(source);
    case 'sound':
      // The sound bank's name beside the one the script stores.
      return choices.sounds.map(({ sound, label }) => ({ label, detail: sound, value: sound }));
    case 'size':
    case 'number':
    case 'density':
    case 'range':
    case 'time':
    case 'countdown':
    case 'text':
    case 'stance':
    case 'traits':
    case 'animalTraits':
    case 'chests':
    case 'buildingTrait':
    case 'tint':
    case 'infoLine':
    case 'rules':
      return null;
  }
}
