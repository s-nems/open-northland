import { MAX_SEATS, MAX_SIGNAL_NODE } from '../limits.js';
import type { SignalNode } from '../messages.js';
import { asCount, asList, asRecord } from '../untrusted.js';
import { parseSeatIndex } from './seats.js';

export function parseSignalNode(value: unknown, at: string): SignalNode {
  const raw = asRecord(value, at);
  const coordinate = (v: unknown, name: string): number => {
    const n = asCount(v, `${at}.${name}`);
    if (n > MAX_SIGNAL_NODE) throw new Error(`${at}.${name}: ${n} is past ${MAX_SIGNAL_NODE}`);
    return n;
  };
  return { hx: coordinate(raw.hx, 'hx'), hy: coordinate(raw.hy, 'hy') };
}

/** A signal's recipients: distinct seat indices. */
export function parseSignalSeats(value: unknown, at: string): readonly number[] {
  const seats = asList(value, at, MAX_SEATS, parseSeatIndex);
  if (new Set(seats).size !== seats.length) throw new Error(`${at}: a seat named twice`);
  return seats;
}
