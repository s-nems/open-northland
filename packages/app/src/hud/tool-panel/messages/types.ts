import type { DiplomacyState, HalfCellNode, SimEvent, WorkerRefusalReason } from '@open-northland/sim';
import type { GiveSwitchId } from '@open-northland/world/game/assistant-grant-ids';
import type { ChildOrderWait } from '@open-northland/world/game/snapshot/index';
import type { MessageText } from './text.js';

/**
 * The notice types the column raises. The numbers follow the original's message ids where a type has a
 * counterpart there; they only key the feed, nothing persists them.
 *
 * The original never raises `cannotAttachVehicle`, which here stands in for the silently refused load of
 * a vehicle into a ship (approximation). The original raises `storageFull` for each worker whose load no
 * store takes; here one note per good the seat's storehouses have no room for speaks for every producer.
 * The types past the original's range are this game's own: the original fails a child order it cannot
 * start without a word, reports every attacked body alone where the two attack notes report one fight
 * area each, and has a worker report each product it failed to make where `productionStalled` reports
 * the workshop once, with the reason, and raises no word about a building site short of a material
 * (`constructionStarved`) and gives scouts no landmass-wide sweep to report the end of
 * (`explorationFinished`). `workerRefused` says why a worker order seated nobody, and `tradeRefused` why
 * a trader's route took no house of another tribe.
 * `settingsNeedRestart` reports the player's own settings change that waits for the map's next start, not
 * anything in the world. `peaceEnding` and `peaceEnded` tell of the lobby peace, which the original lacks, and
 * `peaceRefused` of a walk, drive or placement it held back. `assistantSwitchOff` reminds the player of an
 * assistant switch that is off while it has something to do; the original's switches start off without a
 * word. `familyMovedOut` tells of a family that left a home whose furniture no longer houses it, a rule of
 * this game's own, as is `storeSharing`: a storehouse opened to an ally or closed to them again.
 */
export const USER_MESSAGE_TYPE = {
  lostWithoutSignposts: 0x03,
  cannotFindGood: 0x04,
  workplaceNotFound: 0x08,
  vehicleSiteNotFound: 0x09,
  vehicleSiteOccupied: 0x0a,
  nothingToDo: 0x0b,
  storageFull: 0x0d,
  experienceUnlocks: 0x12,
  canProduceNewGood: 0x13,
  canDoNewJob: 0x14,
  hungry: 0x1c,
  tired: 0x1d,
  wantsToPray: 0x1f,
  starving: 0x20,
  willDie: 0x21,
  grewUp: 0x25,
  noOneToMarry: 0x27,
  cannotEnterVehicle: 0x2b,
  houseFinished: 0x2f,
  houseUpgraded: 0x30,
  vehicleNoPath: 0x32,
  vehicleNoCommander: 0x33,
  vehicleNoAnimal: 0x35,
  vehicleNoPassengerRoom: 0x36,
  cannotAttachVehicle: 0x37,
  vehicleCannotNearShip: 0x38,
  cannotLeaveVehicle: 0x39,
  vehicleNoCarrier: 0x3a,
  humanDied: 0x3b,
  playerSighted: 0x3c,
  diplomacyChanged: 0x3d,
  playerDied: 0x3e,
  specialItemFound: 0x3f,
  familyBlocked: 0x80,
  settlementAttacked: 0x81,
  peopleAttacked: 0x82,
  productionStalled: 0x83,
  constructionStarved: 0x84,
  explorationFinished: 0x85,
  settingsNeedRestart: 0x86,
  workerRefused: 0x87,
  tradeRefused: 0x88,
  peaceEnding: 0x89,
  peaceEnded: 0x8a,
  peaceRefused: 0x8b,
  assistantSwitchOff: 0x8c,
  familyMovedOut: 0x8d,
  storeSharing: 0x8e,
  tradeOfferPosted: 0x8f,
} as const;

export type UserMessageTypeName = keyof typeof USER_MESSAGE_TYPE;

/** The assistant switches a notice reminds the player of while they are off: every give switch, and the
 *  flag follow. */
export type AssistantReminderSwitch = GiveSwitchId | 'moveFlags';

/** The notices a player's settings can keep out of the feed: a man the barracks trained into a soldier,
 *  and a child that grew into an adult man or woman. */
export type NoticeKind = 'newSoldier' | 'adultMan' | 'adultWoman';

/** Whether a notice kind still raises, per the player's settings; asked as a note of it is due. */
export type NoticeFilter = (kind: NoticeKind) => boolean;

/** What a `storeSharing` note reports: the viewer's own storehouse opened to an ally or closed to them,
 *  or an ally's storehouse opened to the viewer or closed to it. */
export type StoreSharingChange = 'opened' | 'closed' | 'openedToYou' | 'closedToYou';

/** What an order the peace refused would have done: send someone there, or build there. */
export type PeaceRefusedOrder = Extract<SimEvent, { kind: 'peaceRefused' }>['what'];
export type UserMessageType = (typeof USER_MESSAGE_TYPE)[UserMessageTypeName];

/** The original's message priority levels: 0 routine, 1 notable, 2 important. */
export type MessagePriorityLevel = 0 | 1 | 2;

export const MESSAGE_PRIORITY_LEVELS: readonly MessagePriorityLevel[] = [0, 1, 2];

/** What a message is about; the text names the subject and its liveness bounds the message. */
export type MessageSubject =
  | { readonly kind: 'settler'; readonly entity: number }
  | { readonly kind: 'building'; readonly entity: number }
  | { readonly kind: 'vehicle'; readonly entity: number };

export interface MessageTechnology {
  readonly kind: 'job' | 'good' | 'house';
  readonly typeId: number;
}

/** Why a workshop stands still, as its note names it: an input nothing of the seat holds or makes
 *  (`noInputSource`), or that only a trade gathers and nobody gathers (`noCollector`, `noHunter`,
 *  `noFisher`), or only out of signpost reach; a product no store takes, or only stores out of reach;
 *  products set the seat cannot make yet; a breeder with no animals (`noLivestock`) or one short of a
 *  grown pair (`tooFewLivestock`); or a gate the diagnosis cannot name. */
export type ProductionStallReason =
  | 'noInputSource'
  | 'noCollector'
  | 'noHunter'
  | 'noFisher'
  | 'inputOutOfReach'
  | 'noOutputStore'
  | 'outputOutOfReach'
  | 'productsLocked'
  | 'noLivestock'
  | 'tooFewLivestock'
  | 'unknown';

/** A stalled workshop's reason and the good it names, if any. */
export interface ProductionStall {
  readonly reason: ProductionStallReason;
  readonly goodType: number | null;
}

/** Why a worker idle at a finished workplace stands, as its note names it, read off the sim's diagnosis
 *  of the worker: a load with no store to take it, every product stopped, nothing to gather in reach or
 *  no way to it, nothing to collect at a porter's flag, no site to build or sites short of goods nobody
 *  holds. A craft operator's gates are the stall note's to name. */
export type IdleReasonKind =
  | 'noStorage'
  | 'outputOutOfReach'
  | 'nothingSelected'
  | 'noResourceInArea'
  | 'noResource'
  | 'resourceRouteBlocked'
  | 'nothingAtFlag'
  | 'noGame'
  | 'gameOutOfReach'
  | 'noConstructionSite'
  | 'constructionShort'
  | 'noFish';

/** An idle worker's reason and the goods it names, possibly none. */
export interface IdleReason {
  readonly kind: IdleReasonKind;
  readonly goodTypes: readonly number[];
}

/** What one fight area has hit so far: distinct bodies of the seat's per kind, and who struck them. */
export interface FightTally {
  readonly buildings: number;
  readonly walls: number;
  readonly settlers: number;
  readonly vehicles: number;
  /** The seats whose blows landed, the first striker first. */
  readonly seats: readonly number[];
  /** Whether an unowned creature (a wild animal or a monster) struck too. */
  readonly wild: boolean;
  readonly lastHitTick: number;
}

/** What a source raises: the identity the feed dedupes on, before any text is composed for it. */
export interface PendingMessage {
  readonly type: UserMessageType;
  readonly subject: MessageSubject | null;
  /** Where the note's Select jumps when there is no subject to centre on: a death's spot, a fight's
   *  latest hit. */
  readonly at: HalfCellNode | null;
  /** Who a message with no live subject is about: the reaped settler's id, the seat number for a
   *  player-scoped note, a fight area's id, the good a storage-full note is about, or the minutes a
   *  peace note counts. Part of the
   *  identity, so two deaths inside one lifetime stay two notes. */
  readonly about: number | null;
  readonly goodType: number | null;
  /** Newly available capabilities carried together by the original's experience-unlock record. */
  readonly technologies: readonly MessageTechnology[] | null;
  /** The building type an unlock note pictures in place of its settler: the one the unlock opens, drawn
   *  as the settler's nation raises it; absent when there is none. */
  readonly building?: number;
  /** The look a note with no subject pictures: the full storehouse's; absent when there is none. */
  readonly buildingLook?: number;
  /** The subject settler's trade when the message was raised, the trade a course taught, or the trade a
   *  worker order was refused; part of the identity. */
  readonly jobType: number | null;
  /** A family note's reason, part of its identity: a new reason retires the old note and raises its own. */
  readonly familyWait?: ChildOrderWait;
  /** A stall note's reason and good. The reason is part of the identity, as `familyWait` is: a new one
   *  raises its own note and retires the old one, dismissed or not; a new good only rewords the note. */
  readonly stall?: ProductionStall;
  /** An idle note's reason, null while the sim names none; not part of the identity, a new one rewords
   *  the standing note. */
  readonly idle?: IdleReason | null;
  /** A refused worker order's workplace and reason, part of the identity: a refusal at another building
   *  or for another reason is news, not a repeat. */
  readonly refusal?: { readonly building: number; readonly reason: WorkerRefusalReason };
  /** A sharing note's other player and what changed, part of the identity: a storehouse opened to two
   *  allies raises two notes. */
  readonly sharing?: { readonly other: number; readonly change: StoreSharingChange };
  /** A stance note's new stance, part of the identity: a later stance replaces the seat's earlier note. */
  readonly stance?: DiplomacyState;
  /** An attack note's area so far; not part of the identity, since every new hit updates it. */
  readonly fight?: FightTally;
  /** The switch an assistant reminder is about, part of its identity: one note per switch. */
  readonly assistantSwitch?: AssistantReminderSwitch;
}

export interface UserMessage extends PendingMessage {
  readonly id: number;
  readonly priority: MessagePriorityLevel;
  /** The sim tick the feed accepted it on; an event note's lifetime counts from here. */
  readonly tick: number;
  readonly text: MessageText;
}
