/** What the player waits for, one thing at a time: a room they asked for, on this relay or on one they are on the
 *  way to, or the start of a game. */
export function playerWait() {
  let turn = 0;
  let busy = false;
  let moving: string | null = null;
  let asked = false;
  return {
    /** Changes once nothing asked for before counts any more: whoever comes back to another turn stops. */
    get turn(): number {
      return turn;
    },
    /** Nothing else is taken on. */
    get busy(): boolean {
      return busy;
    },
    /** What they read on the way to another region, through which the lobby stays on the screen; null on no such. */
    get moving(): string | null {
      return moving;
    },
    /** The relay was asked, and its answer is still to come. */
    get asked(): boolean {
      return asked;
    },
    /** Returns the turn the answer is for. */
    begin(way: string | null = null): number {
      busy = true;
      asked = false;
      moving = way;
      return turn;
    },
    /** What they wait for is asked of the relay now. */
    asks(): void {
      asked = true;
    },
    /** The relay answered, or the game does not start. */
    answered(): void {
      busy = false;
      asked = false;
    },
    /** Nothing comes of it, and the player is where they were. */
    end(): void {
      busy = false;
      asked = false;
      moving = null;
    },
    /** What was asked for is moot. */
    giveUp(): void {
      turn++;
      busy = false;
      asked = false;
      moving = null;
    },
  };
}
export type PlayerWait = ReturnType<typeof playerWait>;
