import { Rng } from '@open-northland/sim';
import {
  JINGLE_BIRTH,
  JINGLE_CIVIL_DEFENSE,
  JINGLE_DEATH,
  JINGLE_HOUSE_BUILT,
  JINGLE_LOST,
  JINGLE_MARRIAGE,
  JINGLE_OPEN_CHEST,
  JINGLE_TECHNOLOGY,
  JINGLE_WON,
} from '../bank/bindings.js';
import type { AlertKind } from '../cues/alerts.js';
import type { OneShot } from '../types.js';
import {
  GAIN_JITTER_DB,
  OneShotLedger,
  type OneShotPlayback,
  RATE_JITTER,
  type StopCause,
} from './one-shot-ledger.js';

/**
 * Rations one frame's decided one-shots so a late-game screen stays legible: the director says what
 * happened, the arbiter says how much of it the ear can take. Three lanes ({@link Lane}):
 *
 * - Jingles and alerts ring one at a time, in priority order. A type still ringing swallows its repeat (original
 *   behavior: a jingle already sounding is not started again). A type that keeps firing earns a growing
 *   cooldown, so the tenth birth in a row is a reminder every minute while the first birth after a
 *   quiet spell rings at once; a notice card outside the lane grows its key's cooldown the same way. A
 *   death rings the moment it happens, over whatever sounds. Any other jingle or alert rings over a
 *   lesser one already sounding, or waits for the lane and rings late, or is dropped once stale.
 * - Voices, screams and positioned SFX draw from a rate budget each, loudest first, so the busiest battle
 *   starts a bounded number of layered sounds a second. Each sound pool starts at most its loudest shot
 *   a frame, holds a few instances at once, and the world as a whole a capped number
 *   ({@link OneShotLedger}).
 * - Landscape ambience (birds, branch cracks, stones) draws from a small budget of its own, last and
 *   outside the world's cap, so it never takes a slot from the action or loses one to it.
 *
 * Every shot has its wav picked here, and is refused before it costs any budget when its key is cooling
 * or, being exclusive, every wav of its pool (an answer: any wav of it) still sounds. The engine
 * receives only shots that should play, each with its one wav, and fades out a world shot whose slot
 * a louder one steals.
 *
 * Approximation: the original rations nothing beyond its same-jingle and same-wav guards; the budgets,
 * caps and the growing cooldown are a legibility choice. Pure: time comes in as `now` (audio-clock
 * seconds) and the wav picks draw from an injected source.
 */

/**
 * The jingle and alert lane's ladder: a higher rank interrupts the lane, a lower or equal one waits for
 * it, so a birth never delays an alert. An {@link IMMEDIATE_JINGLES} type never waits. Authored, after
 * the common RTS order of alerts.
 */
const LANE_RANK = {
  /** The match decided. */
  critical: 7,
  /** The settlement attacked, or its alarm raised. */
  baseAttacked: 6,
  /** People attacked out in the field. */
  unitsAttacked: 5,
  /** A settler died. */
  death: 4,
  /** A settler about to die of hunger: one life still to save. */
  peril: 3,
  /** The economy failing: hunger, idle hands. */
  economy: 2,
  /** Something done: a building, a discovery, a birth, a wedding, a chest. */
  completion: 1,
} as const;

/** The rank a jingle rings with ({@link LANE_RANK}). */
const JINGLE_PRIORITY: ReadonlyMap<number, number> = new Map([
  [JINGLE_WON, LANE_RANK.critical],
  [JINGLE_LOST, LANE_RANK.critical],
  [JINGLE_CIVIL_DEFENSE, LANE_RANK.baseAttacked],
  [JINGLE_DEATH, LANE_RANK.death],
  [JINGLE_TECHNOLOGY, LANE_RANK.completion],
  [JINGLE_HOUSE_BUILT, LANE_RANK.completion],
  [JINGLE_OPEN_CHEST, LANE_RANK.completion],
  [JINGLE_BIRTH, LANE_RANK.completion],
  [JINGLE_MARRIAGE, LANE_RANK.completion],
]);
/** The rank an alert rings with ({@link LANE_RANK}). */
const ALERT_PRIORITY: Readonly<Record<AlertKind, number>> = {
  baseAttacked: LANE_RANK.baseAttacked,
  unitsAttacked: LANE_RANK.unitsAttacked,
  dying: LANE_RANK.peril,
  hungry: LANE_RANK.economy,
  weary: LANE_RANK.economy,
};
/** Jingle types that ring the moment their event happens, layered over the lane's holder when that one
 *  ranks as high: a death heard seconds late reads as a different event. Authored. */
export const IMMEDIATE_JINGLES: ReadonlySet<number> = new Set([JINGLE_DEATH]);
/** The rank of a jingle the table leaves out (a custom bank's type): under everything ranked. */
const DEFAULT_JINGLE_PRIORITY = 0;
/** How long a jingle without a music-duck hold, or an alert whose wav is not decoded yet, is taken to
 *  ring, in seconds. */
const DEFAULT_JINGLE_LENGTH_S = 3;
/** A ring inside this many of the type's cooldowns since its last ring counts as frequent and grows the
 *  cooldown; a later one is fresh again and rings at the type's base cooldown: the shot's own
 *  {@link OneShot.cooldownS} (a notice's interval), else its length. */
const JINGLE_FREQUENT_WINDOW = 2;
/** A frequent type's cooldown multiplies by this each ring. */
const JINGLE_COOLDOWN_GROWTH = 2;
/** The longest cooldown a frequent type grows into, in seconds: one reminder a minute. */
export const JINGLE_COOLDOWN_MAX_S = 60;
/** A jingle waiting for the lane rings only this long after its event; later it is stale and dropped. */
const JINGLE_PENDING_MAX_AGE_S = 6;

/** Layered voice lines (chatter, animal calls) started per second, and the burst allowed after a quiet
 *  spell. */
const VOICE_STARTS_PER_S = 2;
const VOICE_BURST = 2;
/** Screams started per second, and the burst: a budget of their own, so a melee sounds like many bodies
 *  struck and leaves the chatter its share. Approximation: the original bounds screams only by its one
 *  sounding instance per wav, about ten at once. */
const SCREAM_STARTS_PER_S = 4;
export const SCREAM_BURST = 4;
/** Layered positioned SFX (work cues, swings, impacts, crashes) started per second, and the burst. */
export const SFX_STARTS_PER_S = 12;
export const SFX_BURST = 12;
/** Landscape ambience one-shots started per second, and the burst: a sparse layer under the action.
 *  Approximation, tune by ear. */
export const AMBIENCE_STARTS_PER_S = 2;
export const AMBIENCE_BURST = 2;

/** Seed of the pick source an arbiter built without one draws from. */
const DEFAULT_PICK_SEED = 1;

/** The classic leaky budget: `tokens` refill at `rate` up to `burst`; a start spends one. */
class RateBudget {
  private tokens: number;
  private refilledAt: number;

  constructor(
    private readonly rate: number,
    private readonly burst: number,
    now: number,
  ) {
    this.tokens = burst;
    this.refilledAt = now;
  }

  /** Whether a start can be paid for at `now`, after refilling. */
  ready(now: number): boolean {
    const elapsed = Math.max(0, now - this.refilledAt);
    this.tokens = Math.min(this.burst, this.tokens + elapsed * this.rate);
    this.refilledAt = now;
    return this.tokens >= 1;
  }

  spend(): void {
    this.tokens -= 1;
  }
}

interface JingleTypeState {
  /** Audio-clock second of the last ring; -Infinity before the first. */
  lastRing: number;
  /** Seconds after `lastRing` during which a repeat is swallowed. */
  cooldownS: number;
}

/** Per type, a cooldown that grows by {@link JINGLE_COOLDOWN_GROWTH} while the type keeps ringing, up to
 *  {@link JINGLE_COOLDOWN_MAX_S}, and falls back to the ring's base after a quiet spell. */
class GrowingCooldowns {
  private readonly types = new Map<string, JingleTypeState>();

  cooling(type: string, now: number): boolean {
    const state = this.types.get(type);
    return state !== undefined && now < state.lastRing + state.cooldownS;
  }

  rang(type: string, baseS: number, now: number): void {
    const state = this.types.get(type) ?? { lastRing: Number.NEGATIVE_INFINITY, cooldownS: baseS };
    const frequent = now - state.lastRing < state.cooldownS * JINGLE_FREQUENT_WINDOW;
    state.cooldownS = frequent
      ? Math.min(state.cooldownS * JINGLE_COOLDOWN_GROWTH, JINGLE_COOLDOWN_MAX_S)
      : baseS;
    state.lastRing = now;
    this.types.set(type, state);
  }
}

interface PendingJingle {
  readonly shot: OneShot;
  readonly since: number;
}

/** A jingle-lane shot's type, which its cooldown and its waiting slot are kept under, and its rank. */
interface LaneType {
  readonly key: string;
  readonly rank: number;
  readonly immediate: boolean;
}

function laneType(shot: OneShot): LaneType | null {
  const lane = shot.lane;
  if (lane?.kind === 'jingle') {
    return {
      key: `jingle:${lane.musicType}`,
      rank: JINGLE_PRIORITY.get(lane.musicType) ?? DEFAULT_JINGLE_PRIORITY,
      immediate: IMMEDIATE_JINGLES.has(lane.musicType),
    };
  }
  if (lane?.kind === 'alert')
    return { key: `alert:${lane.alert}`, rank: ALERT_PRIORITY[lane.alert], immediate: false };
  return null;
}

function laneRank(shot: OneShot): number {
  return laneType(shot)?.rank ?? DEFAULT_JINGLE_PRIORITY;
}

/** Whether `shot` is a jingle for something done ({@link LANE_RANK.completion}): the ones the player's
 *  jingles switch silences, as the original's "jingles off" option does. Alerts and a death, the alarm
 *  or a verdict ring regardless. */
export function isCompletionJingle(shot: OneShot): boolean {
  return shot.lane?.kind === 'jingle' && laneRank(shot) === LANE_RANK.completion;
}

/** {@link OneShotArbiter} construction options, all optional for a headless run. */
export interface ArbiterOptions {
  /** Audio-clock second the budgets start full at. */
  readonly now?: number;
  /** The [0,1) source wav picks draw from; absent, a fixed-seed sequence, so the layer stays pure. */
  readonly random?: () => number;
  /** What the engine reports back and lets the arbiter stop. */
  readonly playback?: OneShotPlayback;
}

export class OneShotArbiter {
  private readonly cooldowns = new GrowingCooldowns();
  private readonly pending = new Map<string, PendingJingle>();
  /** When the jingle lane frees, and the highest rank among the jingles holding it. */
  private laneBusyUntil = Number.NEGATIVE_INFINITY;
  private lanePriority = DEFAULT_JINGLE_PRIORITY;
  /** The player's jingles switch: off drops every {@link isCompletionJingle} shot on arrival. */
  private completionJingles = true;
  private readonly voices: RateBudget;
  private readonly screams: RateBudget;
  private readonly sfx: RateBudget;
  private readonly ambience: RateBudget;
  private readonly random: () => number;
  private readonly ledger: OneShotLedger;
  private readonly playback: OneShotPlayback;
  /** The instances the running {@link decide} has started, and those of them it stopped again: the
   *  engine never hears of a shot both started and stopped in one decision, and its cooldowns lapse. */
  private readonly startedNow = new Set<number>();
  private readonly droppedNow = new Set<number>();

  constructor(options: ArbiterOptions = {}) {
    const now = options.now ?? 0;
    this.voices = new RateBudget(VOICE_STARTS_PER_S, VOICE_BURST, now);
    this.screams = new RateBudget(SCREAM_STARTS_PER_S, SCREAM_BURST, now);
    this.sfx = new RateBudget(SFX_STARTS_PER_S, SFX_BURST, now);
    this.ambience = new RateBudget(AMBIENCE_STARTS_PER_S, AMBIENCE_BURST, now);
    const random = options.random ?? seededRandom(DEFAULT_PICK_SEED);
    this.random = random;
    const playback = options.playback ?? {};
    this.playback = playback;
    const stop = playback.stop;
    this.ledger = new OneShotLedger(random, {
      ...(playback.clipLengthS !== undefined ? { clipLengthS: playback.clipLengthS } : {}),
      ...(stop !== undefined
        ? { stop: (instance: number, cause: StopCause) => this.stop(instance, cause, stop) }
        : {}),
    });
  }

  /** Stop a sounding instance through the engine, or drop one this decision started. */
  private stop(instance: number, cause: StopCause, engineStop: NonNullable<OneShotPlayback['stop']>): void {
    if (this.startedNow.has(instance)) this.droppedNow.add(instance);
    else engineStop(instance, cause);
  }

  private emit(out: OneShot[], shot: OneShot): void {
    if (shot.instance !== undefined) this.startedNow.add(shot.instance);
    out.push(shot);
  }

  /** The player's jingles switch (see {@link isCompletionJingle}). */
  setCompletionJingles(on: boolean): void {
    this.completionJingles = on;
  }

  /** The shots of this frame that should start, at `now` audio-clock seconds. Call every frame, with
   *  an empty list too: a jingle waiting for the lane rings from here. */
  decide(shots: readonly OneShot[], now: number): OneShot[] {
    this.ledger.beginFrame(now);
    const out: OneShot[] = [];
    const jingles: OneShot[] = [];
    const ambience: OneShot[] = [];
    for (const shot of shots) {
      switch (shot.lane?.kind) {
        case 'jingle':
        case 'alert':
          if (this.completionJingles || !isCompletionJingle(shot)) jingles.push(shot);
          break;
        case 'voice':
        case 'sfx':
          this.ledger.offer(shot, now);
          break;
        case 'ambience':
          ambience.push(shot);
          break;
        case undefined: {
          const growing = shot.cooldownGrows === true;
          if (growing && this.cooldowns.cooling(shot.key, now)) break;
          const started = this.ledger.startFree(shot, now);
          if (started === null) break;
          if (growing) this.cooldowns.rang(shot.key, shot.cooldownS ?? DEFAULT_JINGLE_LENGTH_S, now);
          this.emit(out, started);
          break;
        }
      }
    }
    jingles.sort((a, b) => laneRank(b) - laneRank(a));
    for (const shot of jingles) this.offerJingle(shot, now, out);
    this.ringPending(now, out);
    for (const shot of this.ledger.takeCandidates()) {
      const budget = this.budgetOf(shot);
      if (!budget.ready(now)) continue;
      const started = this.ledger.startWorld(shot, now);
      if (started === null) continue;
      budget.spend();
      this.emit(out, started);
    }
    this.startAmbience(ambience, now, out);
    for (const instance of this.droppedNow) this.ledger.releaseCooldowns(instance);
    const kept =
      this.droppedNow.size === 0
        ? out
        : out.filter((shot) => shot.instance === undefined || !this.droppedNow.has(shot.instance));
    this.startedNow.clear();
    this.droppedNow.clear();
    return kept;
  }

  /** Start the loudest ambience shots the lane's budget pays for, outside the world's cap and never
   *  stolen, each varied in rate and level as a world shot is. */
  private startAmbience(shots: OneShot[], now: number, out: OneShot[]): void {
    shots.sort((a, b) => b.gain - a.gain);
    for (const shot of shots) {
      if (!this.ambience.ready(now)) return;
      const started = this.ledger.startFree(shot, now);
      if (started === null) continue;
      this.ambience.spend();
      const rate = 1 + this.jitter(RATE_JITTER);
      const gain = started.gain * 10 ** (this.jitter(GAIN_JITTER_DB) / 20);
      this.emit(out, { ...started, rate, gain });
    }
  }

  /** A uniform draw in [-span, span) from the pick source. */
  private jitter(span: number): number {
    return (this.random() * 2 - 1) * span;
  }

  /** The rate budget a world shot of the voice or sfx lane pays from. */
  private budgetOf(shot: OneShot): RateBudget {
    const lane = shot.lane;
    if (lane?.kind !== 'voice') return this.sfx;
    return lane.scream === true ? this.screams : this.voices;
  }

  private offerJingle(shot: OneShot, now: number, out: OneShot[]): void {
    const type = laneType(shot);
    if (type === null || this.ledger.keyCooling(shot.key, now)) return;
    if (this.cooldowns.cooling(type.key, now)) return; // folded into the last ring
    if (now < this.laneBusyUntil && type.rank <= this.lanePriority && !type.immediate) {
      this.pending.set(type.key, { shot, since: now }); // the latest instance waits; earlier ones fold into it
      return;
    }
    this.ring(shot, type, now, out);
  }

  /** How long a lane shot holds the lane: a jingle its music-duck hold, an alert its picked, decoded wav. */
  private laneLengthS(shot: OneShot): number {
    if (shot.duckMusicMs !== undefined) return shot.duckMusicMs / 1000;
    const file = shot.lane?.kind === 'alert' && shot.files.length === 1 ? shot.files[0] : undefined;
    const decoded = file === undefined ? undefined : this.playback.clipLengthS?.(file);
    return decoded ?? DEFAULT_JINGLE_LENGTH_S;
  }

  private ring(shot: OneShot, type: LaneType, now: number, out: OneShot[]): void {
    const rung = this.ledger.ring(shot, now);
    const length = this.laneLengthS(rung);
    this.cooldowns.rang(type.key, shot.cooldownS ?? length, now);
    this.pending.delete(type.key);
    const held = now < this.laneBusyUntil;
    this.laneBusyUntil = held ? Math.max(this.laneBusyUntil, now + length) : now + length;
    this.lanePriority = held ? Math.max(this.lanePriority, type.rank) : type.rank;
    out.push(rung);
  }

  /** Once the lane is free, the highest-ranked fresh jingle still waiting rings; stale ones are dropped. */
  private ringPending(now: number, out: OneShot[]): void {
    if (this.pending.size === 0 || now < this.laneBusyUntil) return;
    let best: { readonly key: string; readonly waiting: PendingJingle } | null = null;
    for (const [key, waiting] of this.pending) {
      if (now - waiting.since > JINGLE_PENDING_MAX_AGE_S) {
        this.pending.delete(key);
        continue;
      }
      if (best === null || laneRank(waiting.shot) > laneRank(best.waiting.shot)) best = { key, waiting };
    }
    if (best === null) return;
    this.pending.delete(best.key);
    this.offerJingle(best.waiting.shot, now, out);
  }
}

function seededRandom(seed: number): () => number {
  const rng = new Rng(seed);
  return () => rng.next();
}
