/** Answer one question the map's script asked `player`. A question the seat does not have open and an
 *  answer the question lacks are skipped. */
export type QuestionCommand = {
  readonly kind: 'answerQuestion';
  /** The answering seat (`[0, MAX_PLAYERS)`), which the authority gate holds to the issuing seat. */
  readonly player: number;
  /** The question's index in the script's questions. */
  readonly question: number;
  /** The answer's index in the question's answers. */
  readonly answer: number;
};
