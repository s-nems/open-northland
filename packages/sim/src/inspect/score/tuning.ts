// The match score's tuning: every hand-set number of the score lives here. The score is read off the
// sampled history, never saved or hashed, and decides no winner, so retuning it changes no game.

/** Points a fighter of no weapon and no armor is worth, the unit every kit's strength is measured in. */
export const UNARMED_KIT_POINTS = 5;

/**
 * Percent a ranged weapon's damage rate gains per map point of its longest reach. The damage tables
 * leave out that an archer shoots over his own line and for several swings before contact; 15 puts a
 * short bow beside a short sword and a long bow beside a long sword.
 */
export const RANGED_RATE_PCT_PER_REACH = 15;

/** A building type's hit points per score point, for a standing building and for a razed one. */
export const BUILDING_HITPOINTS_PER_POINT = 1000;

/** Points per grown civilian, per child and per discovered technology. */
export const ADULT_POINTS = 10;
export const CHILD_POINTS = 5;
export const TECHNOLOGY_POINTS = 25;

/** The economy part counts what was produced over this many samples (game minutes) before a sample. */
export const ECONOMY_WINDOW_SAMPLES = 10;
