/** Press one button the map's script shows `player`. A button the seat does not hold shown, a locked
 *  one and one still waiting out its last press are skipped. */
export type ButtonCommand = {
  readonly kind: 'pressButton';
  /** The pressing seat (`[0, MAX_PLAYERS)`), which the authority gate holds to the issuing seat. */
  readonly player: number;
  /** The button's index in the script's buttons. */
  readonly button: number;
};
