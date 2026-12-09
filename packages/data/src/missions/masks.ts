/** The human bits this build acts on (MISSIONS.md "Human behaviour flags"). Each is a reading of the
 *  original that names a mechanic the sim has; the values are the original's own bit positions, so an
 *  unread bit still round-trips. */
export const MISSION_BEHAVIOUR = {
  NEEDS_FROZEN: 1 << 0,
  /** Takes up no trade work, seeks no company and stands where it is left instead of drifting on the
   *  idle rungs; hunger, sleep, prayer, shelter and orders still move it. */
  DOES_NOT_WORK: 1 << 1,
  /** Acquires no target of its own and never flees. */
  PASSIVE: 1 << 2,
  INVULNERABLE: 1 << 3,
  /** Raises no notice of its own for its player. */
  NO_MESSAGES: 1 << 4,
  /** Beyond the player's orders, and never a scripted AI handler's soldier. */
  NOT_CONTROLLABLE: 1 << 5,
  JOB_LOCKED: 1 << 6,
  /** The import marker `SetImportHumanFlag` writes: drawn over the human, and its name cannot be
   *  changed. */
  IMPORTED: 1 << 7,
  /** Walks anywhere, as soldiers and scouts do: no signpost confinement. */
  UNLIMITED_WALK_RANGE: 1 << 8,
  /** Walks at half pace. */
  WALKS_SLOWLY: 1 << 9,
  /** Earns no experience for the work it does. */
  NO_JOB_EXPERIENCE: 1 << 11,
  /** Walking does not consume shoe condition; barefoot food drain is independent. */
  SHOES_DO_NOT_WEAR: 1 << 12,
  /** A wild animal looking for a victim passes over it. */
  HIDDEN_FROM_ANIMALS: 1 << 13,
  /** A ghost: drawn half transparent, and it leaves no bones when it dies. */
  GHOST: 1 << 14,
  /** A blow on it rouses no one else of its side; it still answers the blow itself. */
  BLOW_RAISES_NO_ALARM: 1 << 15,
  /** A weresnake or werewolf spawns in DEFEND instead of ATTACK. */
  SPAWNS_DEFENDING: 1 << 16,
  /** Walks faster than its trade would. */
  WALKS_FAST: 1 << 17,
  /** Does not age: a baby or child keeps its stage while the bit is set. */
  AGELESS: 1 << 18,
  /** Drawn with the owner-coloured glow a hero wears; a map's gear steps pass such a soldier over. */
  GLOWS: 1 << 19,
  /** Open Northland addition: damaging blows and shots apply frost in proportion to target max hit points. */
  FROST_BLOWS: 1 << 20,
} as const;

/** The house bits this build acts on; bit 0 is the only one with a located reader. */
export const HOUSE_BEHAVIOUR = {
  /** Ignores weapon hits and script damage alike. */
  INDESTRUCTIBLE: 1 << 0,
} as const;

/** Original behavior: the bits of a map's `setanimal` flags word an animal honours. */
export const ANIMAL_FLAG = {
  /** Its work center never moves. */
  FIXED_WORK_CENTER: 1,
  /** It never breeds. */
  NEVER_BREEDS: 2,
  /** Its stay range is 5 map points, whatever its species' `maximumdistancetostaypoint`. */
  NARROW_STAY_RANGE: 4,
  /** A blow takes none of its hitpoints; everything else about the blow still happens. */
  TAKES_NO_DAMAGE: 8,
} as const;
export type AnimalFlag = (typeof ANIMAL_FLAG)[keyof typeof ANIMAL_FLAG];

/** A random chest's reward categories, the mask bits of `SetRandomChestOnPosition` and
 *  `SetRandomChestOnRandomPos` in the original's order (MISSIONS.md). */
export const MISSION_CHEST_KINDS = {
  SOLDIERS: 1 << 0,
  TOWER: 1 << 1,
  CATAPULT: 1 << 2,
  GOODS: 1 << 3,
  BUILDINGS_AND_PAPERS: 1 << 4,
  /** Places nothing. */
  EMPTY: 1 << 5,
  POTIONS: 1 << 6,
  AMULETS: 1 << 7,
  WOLVES: 1 << 8,
  ARMOUR: 1 << 9,
  LIONS: 1 << 10,
} as const;
