import type { ButtonIcon } from './buttons.js';

/** The most questions one script holds. */
export const MISSION_QUESTIONS = 256;
/** A question offers at least two answers and at most six. */
export const MISSION_QUESTION_MIN_ANSWERS = 2;
export const MISSION_QUESTION_MAX_ANSWERS = 6;

/** One answer a question offers. */
export interface MissionQuestionAnswer {
  /** The answer's words, an id in the map's own string table. */
  readonly stringId: number;
  /** Its picture; absent for none. */
  readonly icon?: ButtonIcon;
}

/** One question of a map's script as the game runs it: a rule asks a seat, the seat picks one answer. */
export interface MissionQuestion {
  /** The heading's id in the map's own string table. */
  readonly titleStringId: number;
  /** The longer text's id there; absent for none. */
  readonly textStringId?: number;
  /** The picture shown beside its words, an asset of the map by its id; absent for none. */
  readonly picture?: string;
  readonly answers: readonly MissionQuestionAnswer[];
  /** The answer, by its place in `answers`, a computer seat picks; absent leaves its question open. */
  readonly computerAnswer?: number;
}
