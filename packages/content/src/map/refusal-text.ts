import type { MapsIndexPlayerSlot } from '@open-northland/data';
import { bcp47Tag, currentLocale, formatMessage, type Messages, messages } from '@open-northland/i18n';
import { CONTENT_NAME_KINDS, type ContentNameKind, type RefusalReason } from '@open-northland/map-format';
import type { MapSource } from '../map-source/sources.js';
import { localizedMapText } from './strings.js';

/** A refusal as the game tells it: its reason and parameters, from a validation or read back from
 *  where a list keeps it, so a parameter is checked before it is read. */
export interface ShownRefusal {
  readonly reason: RefusalReason;
  readonly params: Readonly<Record<string, string | number>>;
}

/** The first stage that refuses a map: its first reasons, and how many more it has. */
export interface ShownStage {
  readonly refusals: readonly ShownRefusal[];
  readonly omitted: number;
}

/** The most refusals of a stage a reason reads, the content names it lists among them: an interface
 *  design value. */
export const SHOWN_REFUSALS = 3;

type Reasons = Messages['refusedMap']['reasons'];
type NameKind = keyof Reasons['missingNames'];

const NAME_KINDS: Readonly<Record<ContentNameKind, NameKind>> = {
  tribe: 'tribe',
  species: 'species',
  monster: 'monster',
  profession: 'profession',
  hero: 'hero',
  good: 'good',
  vehicle: 'vehicle',
  houseType: 'building',
  buildingSet: 'buildingSet',
  landscape: 'landscape',
  pattern: 'ground',
  experienceTrack: 'experienceTrack',
  palette: 'palette',
};

/** How a reason names a player: the number shown for its seat, and its name in the reader's language,
 *  undefined without one. `editor` marks the game telling of a map of the editor, whose author knows
 *  its players by the editor's numbers: the name leads and that number follows. */
export interface SeatNaming {
  readonly number: (seat: number) => number;
  readonly name: (seat: number) => string | undefined;
  readonly editor: boolean;
}

/** How the format's references stage joins the kinds a field takes into one parameter. */
const EXPECTED_KINDS_SEPARATOR = '|';

/**
 * A group of another kind than a rule's field takes, told by the kinds: the field's as alternatives
 * in the reader's language. Any other id of a wrong kind reads as one the map does not hold.
 */
function wrongKindText(params: ShownRefusal['params'], reasons: Reasons): string {
  const words = reasons.groupKinds;
  const isGroupKind = (kind: string): kind is keyof typeof words => Object.hasOwn(words, kind);
  const found = stringParam(params, 'found');
  const expected = stringParam(params, 'expected')?.split(EXPECTED_KINDS_SEPARATOR) ?? [];
  if (found === undefined || !isGroupKind(found) || expected.length === 0 || !expected.every(isGroupKind))
    return reasons.dangling;
  const alternatives = new Intl.ListFormat(bcp47Tag(), { type: 'disjunction' });
  return formatMessage(reasons.wrongGroupKind, {
    found: words[found],
    expected: alternatives.format(expected.map((kind) => words[kind])),
  });
}

/** A seat as the game's lobby counts it, from one. */
const LOBBY_SEAT_BASE = 1;

/** The number the game's lobby gives seat `seat`. */
export const lobbySeatNumber = (seat: number): number => seat + LOBBY_SEAT_BASE;

/**
 * A player of a map as the game's reasons name it, by the name or the colour its listed roster gives
 * it: counted from one as the lobby counts, or for a map of the editor (`editor`) by the editor's
 * number, the script's.
 */
export function refusalNaming(players: readonly MapsIndexPlayerSlot[], editor: boolean): SeatNaming {
  return {
    number: editor ? (seat) => seat : lobbySeatNumber,
    name: (seat) => {
      const slot = players.find((player) => player.player === seat);
      return slot === undefined
        ? undefined
        : (localizedMapText(slot.name, currentLocale()) ??
            messages().animation.playerColors[slot.colorId]?.toLocaleLowerCase(bcp47Tag()));
    },
    editor,
  };
}

/** The naming of a refusal of the map `source` lists, by the lobby's numbers where nothing lists it. */
export const refusalNamingOf = (source: MapSource | null): SeatNaming =>
  refusalNaming(source?.entry.players ?? [], source?.editor === true);

/**
 * Why the game does not play a map, in one plain sentence of the reader's language: the first reason
 * of the first stage that refuses it. Content the pack lacks is named, a few of the first kind and
 * the count of the rest; a player as `seats` names it, the lobby's way by default. A parameter of the
 * wrong type gives the reason's sentence without it.
 */
export function refusalText(stage: ShownStage, seats: SeatNaming = refusalNaming([], false)): string {
  const reasons = messages().refusedMap.reasons;
  const [first] = stage.refusals;
  if (first === undefined) return reasons.damaged;
  const { params } = first;
  switch (first.reason) {
    case 'size.assetTooLarge':
      return reasons.assetTooLarge;
    case 'size.documentsTooLarge':
      return reasons.tooLarge;
    case 'parse.missingDocument':
      return reasons.missingFiles;
    case 'parse.invalidJson':
    case 'parse.unreadableHeader':
    case 'parse.wrongDocument':
    case 'parse.wrongMap':
    case 'parse.wrongSubMap':
    case 'parse.unlistedSubMap':
    case 'shape.invalid':
    case 'shape.lane':
    case 'shape.listTooLong':
    case 'shape.uncheckedRest':
    case 'shape.editorOnly':
    case 'identity.repeatedId':
    case 'identity.repeatedSeat':
    case 'identity.repeatedValue':
    case 'identity.repeatedSlot':
    case 'identity.repeatedRelation':
    case 'identity.repeatedRelationFlag':
    case 'identity.repeatedPageLabel':
    case 'identity.repeatedAsset':
    case 'identity.repeatedGood':
    case 'identity.sharedOffMain':
    case 'identity.optionOffMain':
    case 'identity.tooManyOptions':
      return reasons.damaged;
    case 'parse.tooManySubMaps':
      return withNumbers(reasons.tooManySubMaps, params, ['max']) ?? reasons.damaged;
    case 'version.newer': {
      const release = stringParam(params, 'release');
      return release === undefined || release === ''
        ? reasons.newerUnnamed
        : formatMessage(reasons.newer, { release });
    }
    case 'version.mixed':
      return reasons.mixedFormats;
    case 'version.unliftable':
      return reasons.unliftable;
    case 'references.emptyField':
      return reasons.emptyField;
    case 'references.dangling':
      return reasons.dangling;
    case 'references.wrongKind':
      return wrongKindText(params, reasons);
    case 'references.noSeatTribe':
      return (
        seatNumberText(seats.editor ? reasons.editorNoSeatTribe : reasons.noSeatTribe, params, seats) ??
        reasons.noPeopleNamed
      );
    // A tribe written where it is left out says what the map without it says.
    case 'references.ownTribeNamed':
      return reasons.damaged;
    case 'references.placeMoves':
      return reasons.placeMoves;
    case 'references.thisSeatOutside':
      return reasons.thisSeatOutside;
    case 'references.perSeatOutside':
      return reasons.perSeatOutside;
    case 'references.seatRuleAmbiguous':
      return reasons.seatRuleAmbiguous;
    case 'fit.tooManyTributes':
      return withNumbers(reasons.tooManyTributes, params, ['max']) ?? reasons.damaged;
    case 'references.subMapStartsItself':
      return reasons.subMapStartsItself;
    case 'references.subMapCycle':
      return reasons.subMapCycle;
    case 'contentNames.missing':
      return missingNamesText(stage, reasons);
    case 'contentNames.buildingNotInSet':
      return withTexts(reasons.buildingNotInSet, params, ['houseType', 'set']) ?? reasons.damaged;
    case 'contentNames.buildingVariantRequired':
      return withTexts(reasons.buildingVariantRequired, params, ['houseType', 'set']) ?? reasons.damaged;
    case 'contentNames.unknownBuildingVariant':
      return (
        withTexts(reasons.unknownBuildingVariant, params, ['houseType', 'set', 'variant']) ?? reasons.damaged
      );
    case 'contentNames.buildingStageOutOfRange':
    case 'contentNames.buildingNotStaged':
      return buildingStageText(first.reason, params, reasons);
    case 'contentNames.unofferedFigure': {
      const who = figureName(params);
      const tribe = stringParam(params, 'tribe');
      if (who === undefined) return reasons.damaged;
      return tribe === undefined
        ? formatMessage(reasons.unofferedIdentity, { who })
        : formatMessage(reasons.unofferedFigure, { who, tribe });
    }
    case 'contentNames.notAPeople':
      return withTexts(reasons.notAPeople, params, ['tribe']) ?? reasons.damaged;
    case 'contentNames.noOwnPeople': {
      const seat = numberParam(params, 'seat');
      const tribe = stringParam(params, 'tribe');
      return seat === undefined || tribe === undefined
        ? reasons.damaged
        : formatMessage(seats.editor ? reasons.editorNoOwnPeople : reasons.noOwnPeople, {
            seat: seats.number(seat),
            tribe,
          });
    }
    case 'contentNames.unfitEquipment':
      return withTexts(reasons.unfitEquipment, params, ['job', 'good']) ?? reasons.damaged;
    case 'contentNames.unfitBody':
      return reasons.unfitBody;
    case 'contentNames.itemBase': {
      const item = stringParam(params, 'item');
      const base = stringParam(params, 'base');
      const slot = stringParam(params, 'slot');
      return item === undefined || base === undefined || slot === undefined
        ? reasons.damaged
        : formatMessage(reasons.itemBase, { item, base, slot });
    }
    case 'contentNames.notEquipment': {
      const good = stringParam(params, 'good');
      return good === undefined ? reasons.damaged : formatMessage(reasons.notEquipment, { good });
    }
    case 'contentNames.notWeapon': {
      const good = stringParam(params, 'good');
      return good === undefined ? reasons.damaged : formatMessage(reasons.notWeapon, { good });
    }
    case 'contentNames.notChest': {
      const name = stringParam(params, 'name');
      return name === undefined ? reasons.damaged : formatMessage(reasons.notChest, { name });
    }
    case 'fit.offMap':
      return reasons.offMap;
    case 'fit.pageTextTooLong':
      return reasons.pageTextTooLong;
    case 'fit.lobbyOffMultiplayer':
      return reasons.lobbyOffMultiplayer;
    case 'fit.armedProfessionLine':
      return reasons.armedProfessionLine;
    case 'assets.missing':
    case 'assets.wrongLength':
    case 'assets.wrongHash':
    case 'assets.wrongType':
    case 'assets.wrongSize':
      return reasons.assets;
    case 'playable.noPersonSeat':
      return reasons.noPersonSeat;
    case 'playable.personSeatWithoutUnit':
      return seatWithoutUnitText(params, seats, reasons);
  }
}

/** A map the game refused to load, its message the reason in the reader's language. */
export class MapRefusedError extends Error {
  constructor(stage: ShownStage, seats?: SeatNaming) {
    super(refusalText(stage, seats));
    this.name = 'MapRefusedError';
  }
}

/** The names the pack lacks among the first refusals, of the first one's kind, and the rest counted. */
function missingNamesText(stage: ShownStage, reasons: Reasons): string {
  const shown = stage.refusals.slice(0, SHOWN_REFUSALS);
  const kind = contentKind(shown[0]?.params);
  if (kind === undefined) return reasons.damaged;
  const names = shown.flatMap((refusal) => {
    const name = refusal.reason === 'contentNames.missing' ? stringParam(refusal.params, 'name') : undefined;
    return name !== undefined && contentKind(refusal.params) === kind ? [name] : [];
  });
  const more = stage.refusals.length + stage.omitted - names.length;
  const listed = names.map((name) => formatMessage(reasons.name, { name })).join(', ');
  const forms = reasons.missingNames[NAME_KINDS[kind]];
  return formatMessage(names.length === 1 && more === 0 ? forms.one : forms.many, {
    names: more > 0 ? formatMessage(reasons.moreNames, { names: listed, count: more }) : listed,
  });
}

/** What a reason calls a person the content lacks: a hero by his name, an armed soldier by his weapon,
 *  any other by his profession. */
function figureName(params: ShownRefusal['params']): string | undefined {
  return stringParam(params, 'hero') ?? stringParam(params, 'weapon') ?? stringParam(params, 'profession');
}

function seatWithoutUnitText(params: ShownRefusal['params'], seats: SeatNaming, reasons: Reasons): string {
  const seat = numberParam(params, 'seat');
  if (seat === undefined) return reasons.damaged;
  const name = seats.name(seat);
  const number = seats.number(seat);
  if (name === undefined)
    return formatMessage(
      seats.editor ? reasons.unnamedEditorSeatWithoutUnit : reasons.unnamedSeatWithoutUnit,
      {
        seat: number,
      },
    );
  return formatMessage(seats.editor ? reasons.editorSeatWithoutUnit : reasons.seatWithoutUnit, {
    seat: number,
    name,
  });
}

/** `template` with the seat parameter as `seats` numbers it, or undefined when it is not a number. */
function seatNumberText(
  template: string,
  params: ShownRefusal['params'],
  seats: SeatNaming,
): string | undefined {
  const seat = numberParam(params, 'seat');
  return seat === undefined ? undefined : formatMessage(template, { seat: seats.number(seat) });
}

function contentKind(params: ShownRefusal['params'] | undefined): ContentNameKind | undefined {
  const kind = params === undefined ? undefined : stringParam(params, 'kind');
  return CONTENT_NAME_KINDS.find((candidate) => candidate === kind);
}

/** `template` with the named number parameters, or undefined when one is not a number. */
function withNumbers(
  template: string,
  params: ShownRefusal['params'],
  names: readonly string[],
): string | undefined {
  const values: Record<string, number> = {};
  for (const name of names) {
    const value = numberParam(params, name);
    if (value === undefined) return undefined;
    values[name] = value;
  }
  return formatMessage(template, values);
}

/** `template` with the named text parameters, or undefined when one is not a text. */
function withTexts(
  template: string,
  params: ShownRefusal['params'],
  names: readonly string[],
): string | undefined {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = stringParam(params, name);
    if (value === undefined) return undefined;
    values[name] = value;
  }
  return formatMessage(template, values);
}

/** A stage as a reason counts it, from one. */
const FIRST_SHOWN_STAGE = 1;

/** A building at a stage its look lacks: the stage counted from one, beside how many the look has where
 *  it has several. */
function buildingStageText(
  reason: 'contentNames.buildingStageOutOfRange' | 'contentNames.buildingNotStaged',
  params: ShownRefusal['params'],
  reasons: Reasons,
): string {
  const houseType = stringParam(params, 'houseType');
  const set = stringParam(params, 'set');
  const at = numberParam(params, 'stage');
  if (houseType === undefined || set === undefined || at === undefined) return reasons.damaged;
  const stage = at + FIRST_SHOWN_STAGE;
  if (reason === 'contentNames.buildingNotStaged')
    return formatMessage(reasons.buildingNotStaged, { houseType, set, stage });
  const stages = numberParam(params, 'stages');
  return stages === undefined
    ? reasons.damaged
    : formatMessage(reasons.buildingStageOutOfRange, { houseType, set, stage, stages });
}

function stringParam(params: ShownRefusal['params'], name: string): string | undefined {
  const value = params[name];
  return typeof value === 'string' ? value : undefined;
}

function numberParam(params: ShownRefusal['params'], name: string): number | undefined {
  const value = params[name];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}
