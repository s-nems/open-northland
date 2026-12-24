import type { ClientMessage } from '@open-northland/net-protocol';
import type { Simulation } from '@open-northland/sim';

/** The match's result as this client sees it: the tick its own world decided on, and the tick and full
 *  hash the relay confirmed for the room. The world stands at its result until the room confirms one, then
 *  plays on; a duel ends with its result, and its world stays there. */
export class MatchCompletion {
  private confirmed: { readonly tick: number; readonly hash: string } | null = null;
  resultTick: number | null = null;
  /** The session is a duel. */
  private duel = false;
  private checkedWorld: Simulation | null = null;
  private verified = false;
  private reported = false;

  get confirmedTick(): number | null {
    return this.confirmed?.tick ?? null;
  }

  /** The world stands at a result it does not play past, or not yet. */
  get halted(): boolean {
    return this.resultTick !== null && (this.duel || this.confirmed === null);
  }

  confirm(tick: number, hash: string): void {
    this.confirmed = { tick, hash };
  }

  /** The room is gone with its result. */
  clear(): void {
    this.confirmed = null;
    this.duel = false;
  }

  readyTick(sim: Simulation | null): number | null {
    return this.verified && sim === this.checkedWorld ? this.confirmedTick : null;
  }

  verify(sim: Simulation | null): string | null {
    const confirmed = this.confirmed;
    if (sim === null || confirmed === null || sim.tick !== confirmed.tick || sim === this.checkedWorld)
      return null;
    this.checkedWorld = sim;
    this.verified = sim.matchEnded() && sim.hashState() === confirmed.hash;
    return this.verified ? null : 'The restored world does not match the confirmed match result';
  }

  /** Whether the world has to stop here: at its result, unless it is one to play past. */
  detect(sim: Simulation | null): boolean {
    if (sim?.matchEnded() !== true || (this.confirmed !== null && !this.duel)) return false;
    this.resultTick = sim.tick;
    return true;
  }

  report(
    sim: Simulation | null,
    world: number,
    connected: boolean,
    send: (message: ClientMessage) => void,
  ): void {
    if (!this.detect(sim) || sim === null || this.confirmed !== null || this.reported || !connected) return;
    this.reported = true;
    const by = sim.duelCause();
    send({
      kind: 'finish',
      tick: sim.tick,
      hash: sim.hashState(),
      world,
      ...(by === null ? {} : { duel: { winner: sim.duelWinner(), by } }),
    });
  }

  /** The relay sent the session, again to a client that comes back. */
  start(duel: boolean): void {
    this.duel = duel;
    this.reported = false;
  }

  dropWorld(): void {
    this.checkedWorld = null;
    this.verified = false;
    this.resultTick = null;
    this.reported = false;
  }
}
