import {
  CHEST_TYPE_NAMES,
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  type Figure,
  HERO_PROFESSION,
  MAP_MUSIC_NAMES,
  NAMED_SEAT_PLAYER,
  namesOwnAsHero,
  type PersonIdentity,
  SCRIPT_EFFECTS,
  SOLDIER_PROFESSION,
  storedTribe,
  UI_CONTROLS,
} from '@open-northland/data';
import {
  type BuildingHouse,
  houseOf,
  type IdentityOffers,
  jobOfIdentity,
  writtenIdentity,
} from '@open-northland/editor/objects';
import {
  doneAtStart,
  firstNode,
  GAP,
  goalSentence,
  groupText,
  lineSeatTribe,
  monsterText,
  resultSentence,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  sentenceText,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type ActionLine,
  COUNTED_ENEMIES,
  COUNTED_OWN,
  type ConditionLine,
  followingPlaces,
  idNumber,
  movedPlaces,
  NORMAL_SIGHT,
  type Place,
  plannedPlaces,
  type ScriptDocument,
  storedIn,
  THIS_SEAT,
  UNARMED_FIGURE_LINES,
  UNTAGGED_GROUPS,
} from '@open-northland/map-format';
import type { EditorMessages } from '../i18n/index.js';
import { type ContentChoice, type ContentChoices, repeatedNames } from '../reading/choices.js';
import { counterChoices } from '../reading/counters.js';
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
  /** A word the slot takes in its things' stead, as every seat, the whole map or normal sight: drawn
   *  as a button, since it may be all the list holds. */
  readonly word?: true;
}

/** What a slot's list reads: the shown scope's script and its index, its pages, the map's sub-maps
 *  with why a start of one would be refused, and the content. */
export interface ChoiceSource {
  readonly script: ScriptDocument;
  readonly index: ScriptIndex;
  readonly pages: readonly { readonly id: string; readonly label: string }[];
  readonly subMaps: readonly { readonly id: string; readonly refused?: string }[];
  /** The asset ids of the map's recordings, in the order of its files. */
  readonly recordings: readonly string[];
  /** The asset ids of the map's films, in the order of its files. */
  readonly films: readonly string[];
  readonly choices: ContentChoices;
  readonly reading: RuleReading;
  readonly words: EditorMessages['rules'];
  /** The slot stands in a rule for each seat, whose seat fields take the seat the rule runs for. */
  readonly forEachSeat?: boolean;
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

/** Whether two values of a slot are one: the same value, or a figure or an identity of the same parts. */
export function sameSlotValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return false;
  const left = Object.entries(a).filter(([, value]) => value !== undefined);
  const right = Object.entries(b).filter(([, value]) => value !== undefined);
  return left.length === right.length && left.every(([key, value]) => Reflect.get(b, key) === value);
}

/** The identities `offers` offers, a civilian's forms first, then a soldier's weapons, the unarmed
 *  first, the heroes, then the trades. */
function offeredIdentities(offers: IdentityOffers): PersonIdentity[] {
  return offers.professions.flatMap((profession): PersonIdentity[] => {
    switch (profession) {
      case CIVILIAN_PROFESSION:
        return offers.civilians.map((form) => writtenIdentity({ profession, ...form }));
      case SOLDIER_PROFESSION:
        return [
          ...(offers.unarmed ? [{ profession }] : []),
          ...offers.weapons.map((weapon) => ({ profession, weapon })),
        ];
      case HERO_PROFESSION:
        return offers.heroes.map((hero) => ({ profession, hero }));
      default:
        return [{ profession }];
    }
  });
}

/** The entries of the identities people `tribe` offers, each by the job the content plays it as, the
 *  value each writes made by `value`. A name two forms share, as the game's two babies, takes the sex
 *  beside it. */
function identityEntries(
  source: ChoiceSource,
  tribe: string,
  value: (identity: PersonIdentity) => PersonIdentity | Figure,
  section?: string,
): SlotChoice[] {
  const { names } = source.reading;
  const sexes = source.words.slots.figures.sexes;
  const named = offeredIdentities(source.choices.offersOf(tribe)).map((identity) => ({
    identity,
    label: names.content('job', jobOfIdentity(identity, names.people, tribe) ?? identity.profession),
  }));
  const repeated = repeatedNames(named.map(({ label }) => ({ name: label })));
  return named.map(({ identity, label }) => ({
    label,
    ...(repeated.has(label) && identity.profession === CIVILIAN_PROFESSION
      ? { detail: identity.sex === FEMALE_SEX ? sexes.female : sexes.male }
      : {}),
    ...(section === undefined ? {} : { section }),
    value: value(identity),
  }));
}

/**
 * Who a figure slot of a seat of people `own` may make: the seat's own people first, which names no
 * people but a hero, then every other people, which it names, then the monsters by species.
 */
export function figureChoices(source: ChoiceSource, own: string | undefined): SlotChoice[] {
  const { names } = source.reading;
  const said = source.words.slots.figures;
  const ofOwn =
    own === undefined
      ? []
      : identityEntries(
          source,
          own,
          (identity) => figureOf(identity, own, own),
          formatMessage(said.own, { people: names.content('tribe', own) }),
        );
  const others = source.choices.tribes
    .filter(({ slug }) => slug !== own)
    .flatMap(({ slug, name }) =>
      identityEntries(source, slug, (identity) => figureOf(identity, slug, own), name),
    );
  const monsters = source.choices.monsters.map(({ species, tribe, job }) => ({
    label: monsterText(species, { tribe, job }, { names, vocabulary: source.words.vocabulary }),
    section: said.monsters,
    value: { species },
  }));
  return [...ofOwn, ...others, ...monsters];
}

const unarmed = ({ value }: SlotChoice): boolean =>
  typeof value !== 'object' || value === null || !('weapon' in value) || value.weapon === undefined;

/** `identity` of people `tribe` as a figure of a seat of people `own` writes it. */
function figureOf(identity: PersonIdentity, tribe: string, own: string | undefined): Figure {
  const stored = storedTribe(tribe, own, namesOwnAsHero(identity.profession));
  return stored === undefined ? identity : { ...identity, tribe: stored };
}

/** Who an identity slot of a seat of people `own` may name: what its people offers, or, while the seat
 *  is of none, what any people offers, once each. */
function identities(source: ChoiceSource, own: string | undefined): SlotChoice[] {
  if (own !== undefined) return identityEntries(source, own, (identity) => identity);
  const entries = source.choices.tribes.flatMap(({ slug }) =>
    identityEntries(source, slug, (identity) => identity),
  );
  return entries.filter(
    (entry, at) => entries.findIndex((other) => sameSlotValue(other.value, entry.value)) === at,
  );
}

/** Where a place lies, as a sentence names a place without a name: „10, 12 (zasięg 5 hexów)”, or the
 *  group it follows. */
export function placeWhere(place: Place, source: Pick<ChoiceSource, 'reading' | 'words'>): string {
  const { values } = source.words.vocabulary;
  if ('follows' in place && place.follows !== undefined)
    return formatMessage(values.following, { group: groupText(place.follows, source.reading.context) });
  if (place.kind === 'route') {
    const from = firstNode(place);
    const to = place.nodes.at(-1) ?? from;
    return formatMessage(values.route, { x: from.hx, y: from.hy, toX: to.hx, toY: to.hy });
  }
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

function seats(source: ChoiceSource, form: 'wild' | 'every' | 'counted' | null): SlotChoice[] {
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
  const own: SlotChoice[] =
    source.forEachSeat === true
      ? [{ label: words.slots.thisSeat, detail: words.slots.thisSeatDetail, value: THIS_SEAT, word: true }]
      : [];
  if (form === null) return [...own, ...seated];
  if (form === 'counted') {
    const { slots } = words;
    return [
      { label: slots.countedOwn, detail: slots.countedOwnDetail, value: COUNTED_OWN, word: true },
      { label: slots.countedEnemies, detail: slots.countedEnemiesDetail, value: COUNTED_ENEMIES, word: true },
      ...own,
      ...seated,
    ];
  }
  const name = form === 'wild' ? values.wild : values.every;
  return [
    ...own,
    ...seated,
    { label: formatMessage(values.seat, { number: NAMED_SEAT_PLAYER, name }), value: form, word: true },
  ];
}

type PlacePick = Extract<SlotPick, { readonly kind: 'place' }>;
type GroupPick = Extract<SlotPick, { readonly kind: 'group' }>;

const NO_PLACES: ReadonlySet<string> = new Set();

/** The places of the kinds the slot takes, those of a slot of several kinds under a heading of each
 *  kind, one it refuses with its reason, then the named form the slot takes in a place's stead. */
function places(source: ChoiceSource, { places: kinds, named, refuses }: PlacePick): SlotChoice[] {
  const { slots } = source.words;
  const following = refuses === undefined ? NO_PLACES : followingPlaces(source.script);
  const moved = refuses === 'moving' ? movedPlaces(source.script) : NO_PLACES;
  const planned = refuses === 'fixed' ? plannedPlaces(source.script) : NO_PLACES;
  const sections = source.words.places.sections;
  const listed: SlotChoice[] = kinds
    .flatMap((kind) => source.script.places.filter((place) => place.kind === kind))
    .map((place) => {
      const where = placeWhere(place, source);
      const refused = following.has(place.id)
        ? slots.placeFollows
        : moved.has(place.id)
          ? slots.placeMoved
          : planned.has(place.id)
            ? slots.placePlanned
            : undefined;
      return {
        ...(place.label === undefined
          ? { label: where }
          : { label: shownMapText(place.label), detail: where }),
        ...(kinds.length > 1 ? { section: sections[place.kind].title } : {}),
        value: place.id,
        ...(refused === undefined ? {} : { refused }),
      };
    });
  if (named === null) return listed;
  const label = {
    wholeMap: slots.wholeMap,
    clear: slots.clearMarker,
    anywhere: slots.anywhere,
    everywhere: slots.everywhere,
  }[named];
  return [...listed, { label, value: named, word: true }];
}

/** The map's recordings, each by the name a rule's sentence reads it by. */
function recordingChoices(source: ChoiceSource): SlotChoice[] {
  return source.recordings.map((id) => ({ label: source.reading.names.recording(id) ?? id, value: id }));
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
        word: true as const,
      }))
    : [];
  // A count that may keep its matches' groups takes them out of their groups at none.
  const none: SlotChoice[] =
    noGroup === null ? [] : [{ label: keep ? slots.leaveGroups : slots.noGroup, value: noGroup, word: true }];
  const kept: SlotChoice[] = keep ? [{ label: slots.keep, value: 'keep', word: true }] : [];
  return [...listed, ...unnumbered, ...none, ...kept];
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

/** The field of a line that names the question whose answer it holds. */
const QUESTION_FIELD = 'question';

/** Signals by name, the number the game knows each by beside it. */
/** The answers of the question `line` names, by their words and their number; none while it names none. */
function questionAnswers(source: ChoiceSource, line: SlotLine['line']): SlotChoice[] {
  const { words, reading } = source;
  const id = storedIn(line, QUESTION_FIELD);
  const question = source.script.questions?.find((each) => each.id === id);
  if (question === undefined) return [];
  const named = reading.names.question(question.id);
  return question.answers.map(({ icon }, at) => {
    const number = at + 1;
    return {
      label: named?.answers[at] ?? formatMessage(words.questions.answerProposed, { number }),
      detail: icon === undefined ? String(number) : `${number} · ${words.buttons.icons[icon]}`,
      value: number,
    };
  });
}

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
    case 'species': {
      const animals = content(choices.species);
      if (pick.monsters !== true) return animals;
      const monsters = choices.monsters.map(({ species, tribe, job }) => ({
        label: monsterText(species, { tribe, job }, { names: reading.names, vocabulary: words.vocabulary }),
        section: words.slots.figures.monsters,
        value: species,
      }));
      return [...animals, ...monsters];
    }
    case 'age':
      return content(choices.ages);
    case 'figure':
    case 'identity': {
      const own = slot === null ? undefined : lineSeatTribe(slot.line, reading.names);
      if (pick.kind === 'identity') return identities(source, own);
      const figures = figureChoices(source, own);
      return slot !== null && UNARMED_FIGURE_LINES.has(slot.line.kind) ? figures.filter(unarmed) : figures;
    }
    case 'content': {
      const lists = {
        vehicleType: choices.vehicles,
        good: choices.goods,
        equipment: choices.equipment,
        weapon: choices.weapons,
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
      return places(source, pick);
    case 'group':
      return groups(source, pick);
    case 'limit':
      return [{ label: slots.all, value: 'all', word: true }];
    case 'sight':
      return [{ label: slots.normalSight, value: NORMAL_SIGHT, word: true }];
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
    case 'button':
      return (source.script.buttons ?? []).map(({ id, icon }) => ({
        label: reading.names.button(id)?.label ?? slots.buttonUnnamed,
        detail: formatMessage(words.buttons.detail, { slot: idNumber(id), icon: words.buttons.icons[icon] }),
        value: id,
      }));
    case 'question': {
      const own = words.questions;
      return (source.script.questions ?? []).map(({ id, answers }) => {
        const count = answers.length;
        const counted = formatMessage(reading.context.plural(count, own.answerCount), { count });
        return {
          label: reading.names.question(id)?.label ?? slots.questionUnnamed,
          detail: formatMessage(own.detail, { slot: idNumber(id), answers: counted }),
          value: id,
        };
      });
    }
    case 'questionAnswer':
      return slot === null ? null : questionAnswers(source, slot.line);
    case 'counter':
      return counterChoices(reading.counters(), slots).map(({ id, ...choice }) => ({ ...choice, value: id }));
    case 'map':
      return pick.separate ? null : subMaps(source);
    case 'sound': {
      // The map's recordings first, then the game's sounds, the sound bank's name beside the one the
      // script stores.
      const recorded = recordingChoices(source).map((choice) => ({
        ...choice,
        section: slots.recordings,
        value: { recording: choice.value },
      }));
      const game = choices.sounds.map(({ sound, label }) => ({
        label,
        detail: sound,
        value: sound,
        ...(recorded.length === 0 ? {} : { section: slots.gameSounds }),
      }));
      return [...recorded, ...game];
    }
    case 'mapFilm':
      return source.films.map((id) => ({ label: reading.names.film(id) ?? id, value: id }));
    case 'uiControl':
      return UI_CONTROLS.map((control) => ({ label: words.vocabulary.controls[control], value: control }));
    case 'effect':
      return SCRIPT_EFFECTS.map((effect) => ({ label: words.vocabulary.effects[effect], value: effect }));
    case 'music':
      // The map's own music first, then its recordings, then the original's pieces by name.
      return [
        { label: words.vocabulary.values.mapMusic, value: 'mapMusic', word: true },
        ...recordingChoices(source).map((choice) => ({
          ...choice,
          section: slots.recordings,
          value: { recording: choice.value },
        })),
        ...MAP_MUSIC_NAMES.map((piece) => ({
          label: reading.names.music(piece),
          detail: piece,
          section: slots.pieces,
          value: piece,
        })),
      ];
    case 'size':
    case 'number':
    case 'density':
    case 'range':
    case 'time':
    case 'countdown':
    case 'duration':
    case 'text':
    case 'stance':
    case 'traits':
    case 'animalTraits':
    case 'chests':
    case 'buildingTrait':
    case 'tint':
    case 'infoLine':
    case 'rules':
    case 'clothing':
      return null;
  }
}
