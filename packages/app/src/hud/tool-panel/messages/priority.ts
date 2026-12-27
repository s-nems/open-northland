import {
  MESSAGE_PRIORITY_LEVELS,
  type MessagePriorityLevel,
  USER_MESSAGE_TYPE,
  type UserMessageType,
  type UserMessageTypeName,
} from './types.js';

const IMPORTANT: MessagePriorityLevel = 2;
const NOTABLE: MessagePriorityLevel = 1;
const ROUTINE: MessagePriorityLevel = 0;

/** Original behavior: the base game and the CulturesNation mod give each message type the same one of
 *  three groups. `productionStalled` takes the group of the two per-worker notes it replaces and
 *  `explorationFinished` that of a finished house; `constructionStarved` is important, since nothing else
 *  tells of a site that will never finish, and so is `settingsNeedRestart`, so no filter hides the answer
 *  to the player's own change, and so are the lobby peace's notes. The original ranks `cannotFindGood`
 *  notable for a collector alone; here every trade's note is. */
const PRIORITY: Readonly<Record<UserMessageTypeName, MessagePriorityLevel>> = {
  lostWithoutSignposts: IMPORTANT,
  cannotFindGood: NOTABLE,
  workplaceNotFound: NOTABLE,
  vehicleSiteNotFound: NOTABLE,
  vehicleSiteOccupied: NOTABLE,
  nothingToDo: ROUTINE,
  storageFull: ROUTINE,
  experienceUnlocks: IMPORTANT,
  canProduceNewGood: IMPORTANT,
  canDoNewJob: IMPORTANT,
  hungry: ROUTINE,
  tired: ROUTINE,
  wantsToPray: NOTABLE,
  starving: IMPORTANT,
  willDie: IMPORTANT,
  grewUp: NOTABLE,
  noOneToMarry: ROUTINE,
  cannotEnterVehicle: NOTABLE,
  houseFinished: NOTABLE,
  houseUpgraded: NOTABLE,
  vehicleNoPath: IMPORTANT,
  vehicleNoCommander: NOTABLE,
  vehicleNoAnimal: NOTABLE,
  vehicleNoPassengerRoom: NOTABLE,
  cannotAttachVehicle: NOTABLE,
  vehicleCannotNearShip: NOTABLE,
  cannotLeaveVehicle: NOTABLE,
  vehicleNoCarrier: NOTABLE,
  humanDied: IMPORTANT,
  playerSighted: IMPORTANT,
  diplomacyChanged: IMPORTANT,
  playerDied: IMPORTANT,
  specialItemFound: IMPORTANT,
  familyBlocked: NOTABLE,
  settlementAttacked: IMPORTANT,
  peopleAttacked: NOTABLE,
  productionStalled: NOTABLE,
  constructionStarved: IMPORTANT,
  explorationFinished: NOTABLE,
  settingsNeedRestart: IMPORTANT,
  workerRefused: NOTABLE,
  tradeRefused: NOTABLE,
  peaceEnding: IMPORTANT,
  peaceEnded: IMPORTANT,
  peaceRefused: NOTABLE,
  assistantSwitchOff: NOTABLE,
  familyMovedOut: ROUTINE,
  storeSharing: NOTABLE,
  tradeOfferPosted: NOTABLE,
};

const PRIORITY_BY_TYPE: ReadonlyMap<UserMessageType, MessagePriorityLevel> = new Map(
  (Object.entries(USER_MESSAGE_TYPE) as [UserMessageTypeName, UserMessageType][]).map(([name, type]) => [
    type,
    PRIORITY[name],
  ]),
);

/** A message's priority, fixed per type. */
export function messagePriority(type: UserMessageType): MessagePriorityLevel {
  return PRIORITY_BY_TYPE.get(type) ?? ROUTINE;
}

/** The strip shows a message only when its priority reaches the player's filter level. */
export function messagePassesFilter(priority: MessagePriorityLevel, level: MessagePriorityLevel): boolean {
  return priority >= level;
}

/** A new game shows everything. */
export const DEFAULT_MESSAGE_LEVEL: MessagePriorityLevel = 0;

/** The button click steps through the levels and wraps. */
export function cycleMessageLevel(level: MessagePriorityLevel): MessagePriorityLevel {
  const i = MESSAGE_PRIORITY_LEVELS.indexOf(level);
  const next = MESSAGE_PRIORITY_LEVELS[(i + 1) % MESSAGE_PRIORITY_LEVELS.length];
  if (next === undefined) throw new Error('message-priority: level cycle index out of range');
  return next;
}
