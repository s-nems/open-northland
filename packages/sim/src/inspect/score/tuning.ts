// The match score's tuning: every hand-set number of the score lives here. The score is read off the
// sampled history, never saved or hashed, and decides no winner, so retuning it changes no game. Tuned on
// computer seats of a six-seat map so the three parts of a seat developing normally stand within one order
// of magnitude of each other by the first hour.

/** Points a fighter of no weapon and no armor is worth, the unit every kit's strength is measured in: a
 *  trained man is worth more than a civilian, a long sword and leather armor about seven civilians. */
export const UNARMED_KIT_POINTS = 25;

/**
 * Percent a ranged weapon's damage rate gains per map point of its longest reach. The damage tables
 * leave out that an archer shoots over his own line and for several swings before contact; 15 puts a
 * short bow beside a short sword and a long bow beside a long sword.
 */
export const RANGED_RATE_PCT_PER_REACH = 15;

/** A building type's hit points per score point, for a standing building and for a razed one. */
export const BUILDING_HITPOINTS_PER_POINT = 1000;

/** Points per grown civilian, per child and per discovered technology. A settlement discovers a hundred
 *  technologies within the hour, mostly by working, so one weighs less than a person. */
export const ADULT_POINTS = 10;
export const CHILD_POINTS = 5;
export const TECHNOLOGY_POINTS = 5;

/** The economy part counts what was produced over this many samples (game minutes) before a sample. */
export const ECONOMY_WINDOW_SAMPLES = 10;
/** Points per unit produced over that window at a standard production step's labour. */
export const ECONOMY_UNIT_POINTS = 3;
