import type {
  CustomRuleName,
  PeaceMinutes,
  ResourceYieldFactor,
  StorageCapacityFactor,
} from '@open-northland/lockstep';

/** One frame per sim tick; equal to the sim's `TICKS_PER_SECOND`, which a test pins. */
export const TICKS_PER_SECOND = 12;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/** Seat indices a room may carry; equal to the sim's `MAX_PLAYERS`, which a test pins. */
export const MAX_SEATS = 20;

/** The envelope version the wire carries; equal to the sim's `COMMAND_ENVELOPE_VERSION`, which a test
 *  pins. */
export const ENVELOPE_VERSION = 2;
/** Atomic player gestures one member may land on one tick, independent of the number of units. */
export const MAX_COMMANDS_PER_TICK = 20;
/** Bytes of one envelope as JSON, including a bounded army's individual formation destinations. */
export const MAX_ENVELOPE_BYTES = 512 * 1024;
/** Bytes of envelopes as JSON one member may land on one tick, beside the gesture count. */
export const MAX_COMMAND_BYTES_PER_TICK = 1024 * 1024;
/** Lists and objects one inside another in a command, itself counted: text nested by the thousand parses, but
 *  overflows the stack of whatever walks or writes it later. The game's deepest order has 6. */
export const MAX_COMMAND_DEPTH = 16;
/** Maximum shared playout reserve selected by the room's Auto mode. */
export const MAX_RESPONSIVENESS_BUFFER_TICKS = 6;
/** The room's Auto reserve before it has measured its links; clients start from it too. */
export const AUTO_INITIAL_BUFFER_TICKS = 2;
export const MAX_SPEED = 8;
/** A reported smoothed tick cost; a client whose tick takes a minute has long been voted out. */
export const MAX_REPORTED_TICK_MS = 60 * 1000;
const SECONDS_PER_HOUR = 60 * 60;
/** A reported frame backlog: an hour of frames at the top speed, which no playing client holds. */
export const MAX_REPORTED_BUFFERED = SECONDS_PER_HOUR * TICKS_PER_SECOND * MAX_SPEED;
/** A boot progress report counts whole percent. */
export const MAX_LOADING_PROGRESS = 100;
/** The sim's `FOG_MODE` ids, which a test pins; the descriptor refuses any other. */
export const FOG_MODES: readonly number[] = [0, 1, 2, 3, 4];
/** The session descriptor's `PEACE_MINUTES`, the lengths a room's peace may take, which a test pins. */
export const PEACE_MINUTES: readonly PeaceMinutes[] = [30, 45, 60, 75, 90, 120, 180];
/** The session descriptor's `STORAGE_CAPACITY_FACTORS`, which a test pins. */
export const STORAGE_CAPACITY_FACTORS: readonly StorageCapacityFactor[] = [2, 3, 5, 10];
/** The session descriptor's `RESOURCE_YIELD_FACTORS`, which a test pins. */
export const RESOURCE_YIELD_FACTORS: readonly ResourceYieldFactor[] = [2, 3, 5, 10];
const MIN_RULE_PERCENT = 10;
const STANDARD_RULE_PERCENT = 100;
const RULE_PERCENT_STEP = 10;
const MAX_DAMAGE_PERCENT = 300;
const MAX_HITPOINTS_PERCENT = 500;
const MAX_NEEDS_RATE_PERCENT = 300;

function percentChoices(most: number): readonly number[] {
  const choices: number[] = [];
  for (let pct = MIN_RULE_PERCENT; pct <= most; pct += RULE_PERCENT_STEP) {
    if (pct !== STANDARD_RULE_PERCENT) choices.push(pct);
  }
  return choices;
}

/** The session descriptor's `CUSTOM_RULE_CHOICES`, which a test pins. */
export const CUSTOM_RULE_CHOICES: Readonly<
  Record<Exclude<CustomRuleName, 'populationLimit' | 'aiLoot' | 'playerLoot'>, readonly number[]>
> = {
  aiDamage: percentChoices(MAX_DAMAGE_PERCENT),
  playerDamage: percentChoices(MAX_DAMAGE_PERCENT),
  buildingCost: [2, 3, 5, 10],
  buildingHitpoints: percentChoices(MAX_HITPOINTS_PERCENT),
  aiHitpoints: percentChoices(MAX_HITPOINTS_PERCENT),
  playerHitpoints: percentChoices(MAX_HITPOINTS_PERCENT),
  needsRate: percentChoices(MAX_NEEDS_RATE_PERCENT),
  workSlowdown: [2, 3, 5],
  learningSlowdown: [2, 3, 5, 10],
  productionCost: [2, 3],
  childFood: [1, 3, 4, 5],
  childGrowth: [50, 75, 200, 300],
};
/** The session descriptor's `POPULATION_LIMIT_RANGE`, which a test pins. */
export const POPULATION_LIMIT_RANGE = { least: 1, most: 9999 } as const;
/** The widest tribe id a seat may carry, a sanity bound: which ids name a civilization is the
 *  content's to say, and the relay holds no content. */
export const MAX_TRIBE_ID = 0xff;
/** The sim seeds its generator with 32 bits; a wider seed would collapse onto another. */
export const MAX_SEED = 0xffff_ffff;

/** The relay answers one member's `requestMap` or `requestInitialSave` at most this often, bounding a
 *  small request's large response; a client retries a request refused as too soon once after it. */
export const TRANSFER_REQUEST_COOLDOWN_MS = 2000;

/** One complete group order plus its message fields; blobs have their own budget. */
export const MAX_CLIENT_MESSAGE_BYTES = MAX_ENVELOPE_BYTES + 1024;
/** Bytes of one relayed blob once base64-decoded, including uncompressed map documents. */
export const MAX_BLOB_BYTES = 32 * 1024 * 1024;
/** Upper bound on a serialized manual-save order capture. */
export const MAX_SAVE_ORDERS_BYTES = 16 * 1024 * 1024;
/** Bytes of a blob message's JSON around its base64 text. */
export const MAX_BLOB_FIELDS_BYTES = 1024;
/** Bytes of the JSON message carrying a blob. */
export const MAX_BLOB_MESSAGE_BYTES = Math.ceil(MAX_BLOB_BYTES / 3) * 4 + MAX_BLOB_FIELDS_BYTES;
/** RFC 6455 close codes a connection ends with for good: the relay's private code for a connection a
 *  newer one replaced, a protocol violation, and a relay shutting down, whose rooms end with it. A
 *  client reopens after any other close. */
export const CLOSE_REPLACED = 4000;
export const CLOSE_PROTOCOL_ERROR = 1002;
export const CLOSE_SERVICE_RESTART = 1012;
export const MIN_TOKEN_LENGTH = 16;
export const MAX_TOKEN_LENGTH = 128;
export const MAX_NICK_LENGTH = 24;
export const MAX_ROOM_NAME_LENGTH = 48;
/** A map version label; equal to the map format's `MAX_VERSION_LABEL_CHARS`, which a test pins. */
export const MAX_MAP_VERSION_LABEL_LENGTH = 64;
/** A room password is one printable line; it is only ever compared, never shown to anyone. */
export const MAX_ROOM_PASSWORD_LENGTH = 32;
export const MAX_CHAT_LENGTH = 500;
/** A map signal names a half-cell node; the widest map the sim builds is well inside this bound. */
export const MAX_SIGNAL_NODE = 0xffff;
/** Map signals one member may send at once; after that one more each `SIGNAL_REFILL_MS`. The relay
 *  drops the rest, and the client counts the same way so it never shows a signal nobody else gets. */
export const SIGNAL_BURST = 3;
export const SIGNAL_REFILL_MS = 1500;
/** Chat lines a room keeps for members who join or return; the oldest go first. */
export const MAX_CHAT_HISTORY_LINES = 500;
/** Lines of the relay's own chat a client receives on arriving outside a room; the oldest go first. */
export const MAX_HALL_CHAT_LINES = 200;
/** Players a `presence` message names at most as online, and as seen lately; the rest are left out. The second
 *  is also how many a relay remembers. */
export const MAX_ONLINE_PLAYERS = 500;
export const MAX_RECENT_PLAYERS = 100;
export const MAX_ROOM_ID_LENGTH = 32;
export const MAX_WORLD_ID_LENGTH = 128;
export const MAX_COMMAND_KIND_LENGTH = 64;
export const MAX_REASON_LENGTH = 200;

/** Accounts that play a ranked room, each on a seat of its own. */
export const RANKED_PLAYERS = 2;
/** Pauses a player may call in one ranked match. */
export const RANKED_PAUSES = 3;
/** How long both have between the word that a ranked match starts or runs on and its next tick. */
export const RANKED_COUNTDOWN_MS = 5000;
/** The time a player may keep a ranked match waiting while away from it: gone, silent, or on a computer
 *  too slow to follow, which may also hold the clock to a crawl. One allowance for the whole match. */
export const RANKED_AWAY_ALLOWANCE_MS = 60_000;
/** The same while the player's client builds or replaces its world, or catches up after a return, and for
 *  the countdown that follows. */
export const RANKED_LOADING_ALLOWANCE_MS = 3 * 60_000;
/** What either gets back for each millisecond the match runs. */
export const RANKED_ALLOWANCE_REFILL = 0.1;
/** The win goes to the player who waits once the other's allowance is spent and no answer came for this
 *  long in all, however often the other one came back in between. */
export const RANKED_AUTO_CLAIM_MS = 5 * 60_000;
/** Two connections lost within this of each other were most likely lost to one cause, and nobody wins by it. */
export const RANKED_LOST_TOGETHER_MS = 10_000;
/** A clock governed to less than this speed for a player's computer costs that player the time away. */
export const RANKED_CRAWL_BELOW_SPEED = 1;
/** A signed proof of an account: base64url text and dots. */
export const MAX_TICKET_LENGTH = 2048;
/** An account or a ranked match, both opaque here: URL-safe characters. */
export const MAX_RANKED_ID_LENGTH = 64;
/** Nations one ranked player may choose, and those of the ranked settings. */
export const MAX_RANKED_NATIONS = 32;
/** Maps of a ranked pool, and so of one player's vetoes. */
export const MAX_RANKED_MAPS = 64;
/** Speeds a ranked room's creator may choose from. */
export const MAX_RANKED_SPEEDS = 8;
/** Rooms of the other relays that one `rooms` message carries. */
export const MAX_REMOTE_ROOMS = 200;
/** The short name of a relay, such as `eu`. */
export const MAX_RELAY_ID_LENGTH = 16;
export const MAX_RELAY_URL_LENGTH = 200;

export const MAX_CLIENT_VERSION_LENGTH = 128;
/** The relay's build identifier in `welcome`. */
export const MAX_RELAY_BUILD_LENGTH = 128;

/** The most options of its own a map gives, and a counter of its script they start: the map format's
 *  bounds. */
export const MAX_MAP_OPTIONS = 16;
export const MAP_OPTION_COUNTER = /^(ct|sc)\d{1,9}$/;
