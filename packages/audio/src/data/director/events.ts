import { readPlayedJob } from '@open-northland/render/data';
import {
  cellOfNode,
  entityById,
  eventNode,
  type HalfCellNode,
  ONE,
  type SimEvent,
  type WorldSnapshot,
} from '@open-northland/sim';
import { authoredVolumeGain, groupFiles, poolGain, type SoundIndex } from '../bank/bank.js';
import { JINGLE_COMBAT_INTERVAL_S, jingleDuck } from '../bank/bindings.js';
import { humanVoicesOf } from '../bank/voices.js';
import { uiCueShot } from '../cues/ui-cues.js';
import type { ShotLayer } from '../perspective.js';
import { creatureTribe, entityOwner, entityTile, type TilePoint } from '../snapshot.js';
import { computeSpatial, computeSpatialAtNode, type Spatial } from '../spatial.js';
import type {
  AudioTerrain,
  DirectorInput,
  EventSound,
  Lane,
  OneShot,
  SoundBindings,
  WielderSounds,
} from '../types.js';

/**
 * Sim events → one-shots: resolve each frame event through the {@link SoundBindings}, locate the
 * positioned ones (an explicit `at` half-cell node or the emitter entity's snapshot position),
 * viewport-cull and spatialise them. A jingle passes through non-spatially unless `screenGated`
 * anchors it to its event's position. An event that already names its sound-bank group by
 * `logicSoundType` id (an animation's authored cue, a script's `PlaySound`, a weapon's listed impact or
 * thud) resolves by that id instead of a binding.
 */

/**
 * Least construction progress (fixed-point fraction of ONE) at which a destroyed building crashes
 * audibly. Original behavior: a finished house, a house
 * in an upgrade, or a site at least half built collapses with the crash sound; a less-built site is
 * torn down silently.
 */
export const HOUSE_CRASH_MIN_BUILT = ONE / 2;

/**
 * The least authored volume (0-100) a blocked arrow sounds at, a sword blow's level. The block's group
 * authors 40, the level of the volley's own thuds, and a block lands among them and the screams, so at
 * its authored level it is not heard. Approximation, a legibility choice to tune by ear.
 */
const ARROW_BLOCK_MIN_VOLUME = 80;

/**
 * The entity that names a spatial event's emitter, or `undefined` when it names none. Only asked of an
 * event with no node of its own - deciding that is the caller's job ({@link eventNode}). `goodProduced`
 * names its emitter `building`; the rest use `entity`.
 */
function eventEntity(ev: SimEvent): number | undefined {
  if (ev.kind === 'goodProduced') return ev.building as number;
  return 'entity' in ev ? (ev.entity as number) : undefined;
}

/** A script's sound with no place: full gain in the middle wherever the view stands, faded only by the
 *  zoom of its layer like a placed one. */
const UNPLACED: Spatial = { gain: 1, pan: 0 };

/** Whether a script's sound for `seat` (null for every seat) reaches the viewer: a spectator, with no
 *  seat of his own, hears every seat's. */
export function heardBy(seat: number | null, localPlayer: number | undefined): boolean {
  return seat === null || localPlayer === undefined || seat === localPlayer;
}

/**
 * A stable per-emitter key so the engine can debounce a burst of identical events. A positioned event keys
 * on its node, so two emitters at one spot collapse and two spots stay distinct; everything else keys on its
 * emitter entity. An `atomicSound` or a script's `missionSound` adds its `soundType`, since one clip can
 * author two distinct sounds a few ticks apart (a bow's draw and its arrow) and those must not debounce
 * each other. This keys `settlerDied` (a jingle carrying an optional `at`) by death node rather than by the
 * reaped entity - deliberate: the debounce should dedup "deaths here", and the reaped id is never repeated
 * anyway, so an entity key could never collapse a simultaneous pile-up.
 */
function eventKey(ev: SimEvent): string {
  const node = eventNode(ev);
  if (ev.kind === 'missionSound') {
    const where = ev.at === null ? 'everywhere' : `${ev.at.hx},${ev.at.hy}`;
    return ev.sound.kind === 'bank'
      ? `${ev.kind}:${ev.sound.soundType}:${where}`
      : `${ev.kind}:recording:${where}`;
  }
  if (node !== null) return `${ev.kind}:${node.hx},${node.hy}`;
  const emitter = eventEntity(ev) ?? '?';
  if (ev.kind === 'atomicSound') return `${ev.kind}:${ev.soundType}:${emitter}`;
  return `${ev.kind}:${emitter}`;
}

/** Chest opening emits both its kind-specific lid sound and the common jingle; distinct keys keep the
 *  playback driver's debounce from collapsing either half. */
function soundKey(ev: SimEvent, sound: EventSound): string {
  const key = eventKey(ev);
  if (ev.kind !== 'chestOpened') return key;
  return sound.kind === 'spatial' ? `${key}:${ev.chestKind}` : `${key}:jingle`;
}

/** A jingle's one-shot: at its authored volume times `share`, centred, carrying its type's music duck
 *  scaled by the share, in the jingle lane under that type. While the player fights (`tense`), a type
 *  with a combat interval rings under one key that cools for that interval, and ducks nothing. */
function jingleShot(
  index: SoundIndex,
  files: readonly string[],
  key: string,
  musicType: number,
  tense: boolean,
  share = 1,
): OneShot {
  const lane: Lane = { kind: 'jingle', musicType };
  const gain = poolGain(index, files) * share;
  const combatIntervalS = tense ? JINGLE_COMBAT_INTERVAL_S.get(musicType) : undefined;
  if (combatIntervalS !== undefined) {
    return { files, gain, pan: 0, key: `jingle:${musicType}:combat`, lane, cooldownS: combatIntervalS };
  }
  const duck = jingleDuck(musicType, share);
  return duck === undefined
    ? { files, gain, pan: 0, key, lane }
    : { files, gain, pan: 0, key, lane, ...duck };
}

const SFX_LANE: Lane = { kind: 'sfx' };
const SCREAM_LANE: Lane = { kind: 'voice', scream: true };

/** Which sounds a given event triggers, per the bindings. A chest adds its kind-specific lid sound to the
 *  common jingle; a building torn down before {@link HOUSE_CRASH_MIN_BUILT} makes no sound. */
function resolveBindings(ev: SimEvent, bindings: SoundBindings): EventSound[] {
  if (ev.kind === 'buildingDestroyed' && ev.upgrading !== true && ev.built < HOUSE_CRASH_MIN_BUILT) return [];
  const common = bindings.byEvent[ev.kind];
  if (ev.kind !== 'chestOpened') return common === undefined ? [] : [common];
  const lid = bindings.byChestKind?.[ev.chestKind];
  if (lid === undefined) return common === undefined ? [] : [common];
  return common === undefined ? [lid] : [lid, common];
}

/**
 * Whether a {@link EventSound.localPlayerOnly} jingle should ring for `ev` by its `player` field - true
 * only when that owner equals `localPlayer`. An event carrying no `player`, a `null` owner, or no
 * configured `localPlayer` is treated as not-ours (silent) - the safe default for a notification sound.
 */
function firesForLocalPlayer(ev: SimEvent, localPlayer: number | undefined): boolean {
  if (localPlayer === undefined) return false;
  const player = 'player' in ev ? ev.player : null;
  return player === localPlayer;
}

interface PendingBase {
  readonly files: readonly string[];
  readonly key: string;
  /** Skip while the picked wav still sounds ({@link OneShot.exclusive}). */
  readonly exclusive?: 'wav';
  /** The zoom layer ({@link OneShot.layer}); absent is `detail`. */
  readonly layer?: ShotLayer;
  /** Where an event at an explicit `at` node sounds, placed once in pass 1; null only for a stinger
   *  that still rings from off screen. Unused when `entity` places the sound. */
  readonly spatial: Spatial | null;
  /** The entity whose snapshot Position (a fractional tile) places the sound, for an event without a
   *  node of its own. The two spaces project through different renderer mappings - see
   *  {@link computeSpatialAtNode} vs {@link computeSpatial}. */
  readonly entity: number | undefined;
}

/**
 * A resolved positioned event waiting for its location. An `sfx` attenuates and pans; a `cue` (an
 * animation's authored sound, always a settler's own body) additionally hides behind the viewer's fog; a
 * `scream` is the struck body's own voice, resolved from the victim's snapshot identity once located; a
 * `stinger` (screen-gated jingle) rings at its authored volume, centred - the viewport cull decides its
 * audibility only.
 */
type Pending =
  | (PendingBase & {
      readonly kind: 'sfx';
      /** The blow's attacker, whose {@link SoundBindings.wielderSounds} blow replaces `files`. */
      readonly wielder?: number;
      /** The least pool gain it sounds at, over its group's authored one. */
      readonly minGain?: number;
    })
  | (PendingBase & {
      readonly kind: 'cue';
      /** The cue's settler, whose {@link SoundBindings.wielderSounds} cue for this group replaces `files`. */
      readonly wielder?: number;
      /** {@link SoundBindings.sipCue}, replacing `files` for a sip drunk on the eat clip. */
      readonly sip?: readonly string[];
    })
  | (Omit<PendingBase, 'files'> & { readonly kind: 'scream'; readonly victim: number })
  | (PendingBase & {
      readonly kind: 'stinger';
      /** The entity whose snapshot `Owner` must equal the local player, or null when the event's own
       *  `player` field already decided ownership. */
      readonly ownerEntity: number | null;
      readonly musicType: number;
      /** The gain share it rings at from off screen; absent, off screen is silent. */
      readonly offScreenGain?: number;
    });

interface EmitterFacts {
  readonly tiles: ReadonlyMap<number, TilePoint>;
  readonly owners: ReadonlyMap<number, number>;
  /** The scream group of each needed entity that is a person with a voice for its class. */
  readonly screams: ReadonlyMap<number, string>;
  /** The own sounds of each needed wielder whose tribe and job have them. */
  readonly wielders: ReadonlyMap<number, WielderSounds>;
}

/** The positions and owners of exactly the entities the `pending` sounds name, the scream groups of
 *  the victims and the own sounds of the wielders among them: the emitter set follows the busy
 *  population now that every working settler cues its own animation. */
function emitterFacts(
  snapshot: WorldSnapshot,
  index: SoundIndex,
  pending: readonly Pending[],
  wielderSounds: readonly WielderSounds[],
): EmitterFacts {
  const needed = new Set<number>();
  const victims = new Set<number>();
  const wielders = new Set<number>();
  for (const p of pending) {
    if (p.entity !== undefined) needed.add(p.entity);
    if (p.kind === 'scream') {
      needed.add(p.victim);
      victims.add(p.victim);
    } else if (p.kind === 'stinger') {
      if (p.ownerEntity !== null) needed.add(p.ownerEntity);
    } else if (p.wielder !== undefined) {
      needed.add(p.wielder);
      wielders.add(p.wielder);
    }
  }
  const tiles = new Map<number, TilePoint>();
  const owners = new Map<number, number>();
  const screams = new Map<number, string>();
  const ownSounds = new Map<number, WielderSounds>();
  for (const id of needed) {
    const e = entityById(snapshot, id);
    if (e === undefined) continue;
    const tile = entityTile(e.components, snapshot.tick);
    if (tile !== null) tiles.set(id, tile);
    const owner = entityOwner(e.components);
    if (owner !== undefined) owners.set(id, owner);
    if (wielders.has(id)) {
      const tribe = creatureTribe(e.components);
      const job = readPlayedJob(e.components, index.playedJobOf);
      const own = wielderSounds.find((w) => w.tribe === tribe && w.job === job);
      if (own !== undefined) ownSounds.set(id, own);
    }
    if (!victims.has(id)) continue;
    const scream = humanVoicesOf(index, e)?.scream;
    if (scream !== undefined) screams.set(id, scream);
  }
  return { tiles, owners, screams, wielders: ownSounds };
}

/** The files a wielder sounds a pending blow or cue with instead of its own, or undefined to keep them. */
function wielderFiles(p: Pending, facts: EmitterFacts, index: SoundIndex): readonly string[] | undefined {
  if ((p.kind !== 'sfx' && p.kind !== 'cue') || p.wielder === undefined) return undefined;
  const own = facts.wielders.get(p.wielder);
  if (own === undefined) return undefined;
  if (p.kind === 'sfx') return own.blow !== undefined && own.blow.length > 0 ? own.blow : undefined;
  for (const [group, files] of Object.entries(own.cues ?? {})) {
    if (files.length > 0 && groupFiles(index, group) === p.files) return files;
  }
  return undefined;
}

/**
 * The `logicSoundType` a landing shot thuds with: the weapon's `soundtype_NoHit` entry for the logic type
 * of the ground under the landing node's cell: on a map the pattern of the cell's top triangle, on a
 * synthetic grid the cell's representative pattern family (water, land, mountain). Undefined without a
 * grid, off it, or where the table lists none. Approximation: the original reads the landing point's own
 * ground byte, which may lie in the cell's bottom triangle.
 */
function missSoundType(
  missSounds: Readonly<Record<string, number>>,
  at: HalfCellNode,
  terrain: AudioTerrain | undefined,
  index: SoundIndex,
): number | undefined {
  if (terrain === undefined) return undefined;
  const { cx, cy } = cellOfNode(at.hx, at.hy);
  if (cy < 0 || cy >= terrain.height || cx < 0 || cx >= terrain.width) return undefined;
  const cell = cy * terrain.width + cx;
  const logicType = groundLogicType(terrain, cell, index);
  return logicType === undefined ? undefined : missSounds[String(logicType)];
}

function groundLogicType(terrain: AudioTerrain, cell: number, index: SoundIndex): number | undefined {
  const { ground } = terrain;
  if (ground !== undefined) {
    const pattern = ground.patterns[ground.a[cell] ?? -1];
    return pattern === undefined ? undefined : index.groundLogicTypeByPattern.get(pattern);
  }
  const typeId = terrain.typeIds?.[cell];
  return typeId === undefined ? undefined : index.groundLogicTypeByTerrainType.get(typeId);
}

/**
 * A weapon's listed impact or thud, named by a `logicSoundType` id like an animation's cue. A blow on a
 * body is exclusive, a blow on a building, a blocked arrow or a shot into the ground layers freely: the
 * original skips only a body hit while the previous one is still sounding. A blocked arrow sounds at
 * least at {@link ARROW_BLOCK_MIN_VOLUME}. Approximation: the original sounds a body blow only when it
 * did damage, this every landed one.
 */
function weaponSoundPending(
  ev: SimEvent,
  spatial: Spatial,
  index: SoundIndex,
  terrain: AudioTerrain | undefined,
  wielderBlows: boolean,
): Extract<Pending, { kind: 'sfx' }> | null {
  let soundType: number | undefined;
  let onBody = false;
  if (ev.kind === 'combatHit' || ev.kind === 'projectileHit') {
    soundType = ev.soundType;
    onBody = ev.structure !== true;
  } else if (ev.kind === 'arrowBlocked') {
    soundType = ev.soundType;
  } else if (ev.kind === 'projectileMissed') {
    soundType = missSoundType(ev.missSounds, ev.at, terrain, index);
  } else return null;
  if (soundType === undefined) return null;
  const files = index.groupsByLogicSoundType.get(soundType);
  if (files === undefined || files.length === 0) return null;
  return {
    kind: 'sfx',
    files,
    key: `${ev.kind}:${soundType}:${ev.at.hx},${ev.at.hy}`,
    spatial,
    entity: undefined,
    layer: 'impact',
    ...(onBody ? { exclusive: 'wav' as const } : {}),
    ...(ev.kind === 'arrowBlocked' ? { minGain: authoredVolumeGain(ARROW_BLOCK_MIN_VOLUME) } : {}),
    // A blow on a building keeps the weapon's house impact: the own blow is struck on a body.
    ...(wielderBlows && ev.kind === 'combatHit' && onBody ? { wielder: ev.attacker as number } : {}),
  };
}

/** The struck body's scream, waiting for the victim's voice; a blow on a building screams nothing. The
 *  same damaging-blow approximation as the impact applies. */
function screamPending(ev: SimEvent, spatial: Spatial): Extract<Pending, { kind: 'scream' }> | null {
  if ((ev.kind !== 'combatHit' && ev.kind !== 'projectileHit') || ev.structure === true) return null;
  return {
    kind: 'scream',
    key: `scream:${ev.at.hx},${ev.at.hy}`,
    spatial,
    entity: undefined,
    victim: ev.target as number,
    exclusive: 'wav',
    layer: 'impact',
  };
}

/** An animation's authored cue. It names its sound by the event's own `logicSoundType` id (data, not a
 *  binding: the clip already picked the axe, the hammer, the sex-correct voice); an id the bank does not
 *  carry is silent. */
function cuePending(
  ev: Extract<SimEvent, { kind: 'atomicSound' }>,
  { index, bindings }: DirectorInput,
  wielderCues: boolean,
): Pending | null {
  const files = index.groupsByLogicSoundType.get(ev.soundType);
  const id = eventEntity(ev);
  if (files === undefined || files.length === 0 || id === undefined) return null;
  const sip = ev.sip === true ? (bindings.sipCue ?? []) : [];
  return {
    kind: 'cue',
    files,
    key: eventKey(ev),
    spatial: null,
    // A deck bowman stands nowhere on the map: his cue sounds where his ship lies, in his own voice.
    entity: ev.from ?? id,
    ...(wielderCues ? { wielder: id } : {}),
    ...(sip.length > 0 ? { sip } : {}),
  };
}

/** A map script's `PlaySound`: a bank group named by id, at a point of its own (`spatial`) or alike
 *  everywhere, for one seat or every seat. A recording of the map plays through `recordingShots`. */
function scriptSoundPending(
  ev: Extract<SimEvent, { kind: 'missionSound' }>,
  spatial: Spatial | null,
  { index, localPlayer }: DirectorInput,
): Pending | null {
  if (ev.sound.kind !== 'bank' || !heardBy(ev.seat, localPlayer)) return null;
  const files = index.groupsByLogicSoundType.get(ev.sound.soundType);
  const placed = ev.at === null ? UNPLACED : spatial;
  if (files === undefined || files.length === 0 || placed === null) return null;
  // A script's sound is a story beat, so it carries from far out like a fight does.
  return { kind: 'sfx', files, key: eventKey(ev), spatial: placed, entity: undefined, layer: 'impact' };
}

/** Where an event sounds: `spatial` places it by a node of its own, null off screen; without a node its
 *  emitter entity does, once located. */
interface EventPlace {
  readonly atNode: boolean;
  readonly spatial: Spatial | null;
}

/** A bound static group at the event's place; off screen, or with nothing to place it by, silent. */
function boundPending(
  ev: SimEvent,
  sound: Extract<EventSound, { kind: 'spatial' }>,
  { atNode, spatial }: EventPlace,
  { index }: DirectorInput,
): Pending | null {
  if (atNode && spatial === null) return null;
  const files = groupFiles(index, sound.group);
  const entity = atNode ? undefined : eventEntity(ev);
  if (files === undefined || (!atNode && entity === undefined)) return null;
  return {
    kind: 'sfx',
    files,
    key: soundKey(ev, sound),
    spatial,
    entity,
    ...(sound.layer !== undefined ? { layer: sound.layer } : {}),
  };
}

type JingleSound = Extract<EventSound, { kind: 'jingle' }>;

/** A screen-gated jingle, which waits for its event's place: silent with nothing to anchor it, with an
 *  owner nobody can tell, and off screen unless it has a gain for there. */
function stingerPending(
  ev: SimEvent,
  sound: JingleSound,
  files: readonly string[],
  { atNode, spatial }: EventPlace,
  { localPlayer }: DirectorInput,
): Pending | null {
  if (atNode && spatial === null && sound.offScreenGain === undefined) return null;
  const id = eventEntity(ev);
  if (!atNode && id === undefined) return null;
  let ownerEntity: number | null = null;
  if (sound.localPlayerOnly) {
    if ('player' in ev) {
      if (!firesForLocalPlayer(ev, localPlayer)) return null;
    } else {
      if (id === undefined || localPlayer === undefined) return null;
      ownerEntity = id;
    }
  }
  return {
    kind: 'stinger',
    files,
    key: soundKey(ev, sound),
    spatial,
    entity: atNode ? undefined : id,
    ownerEntity,
    musicType: sound.musicType,
    ...(sound.offScreenGain !== undefined ? { offScreenGain: sound.offScreenGain } : {}),
  };
}

/** The files a located sound plays, and the pool its gain is authored for; null for the scream of a
 *  voiceless body (an animal, a silent tribe). */
function soundingFiles(
  p: Pending,
  facts: EmitterFacts,
  index: SoundIndex,
): { readonly files: readonly string[]; readonly gainFiles: readonly string[] } | null {
  if (p.kind === 'scream') {
    const group = facts.screams.get(p.victim);
    const voice = group === undefined ? undefined : groupFiles(index, group);
    return voice === undefined ? null : { files: voice, gainFiles: voice };
  }
  // A wielder's own sound, or a sip, rings at the gain of the one it replaces.
  const own = (p.kind === 'cue' ? p.sip : undefined) ?? wielderFiles(p, facts, index);
  return { files: own ?? p.files, gainFiles: p.files };
}

/** The one-shot of a pending sound at its place; null for one off screen, without a position, of
 *  another player or behind the fog, which hides only a cue. */
function placedShot(p: Pending, facts: EmitterFacts, tense: boolean, input: DirectorInput): OneShot | null {
  const { index, camera, canvasW, canvasH, localPlayer, visibleTile } = input;
  if (p.kind === 'stinger' && p.ownerEntity !== null) {
    const owner = facts.owners.get(p.ownerEntity);
    if (owner === undefined || owner !== localPlayer) return null;
  }
  let { spatial } = p;
  if (p.entity !== undefined) {
    const tile = facts.tiles.get(p.entity);
    if (tile === undefined) return null;
    spatial = computeSpatial(tile.col, tile.row, camera, canvasW, canvasH);
    if (spatial !== null && p.kind === 'cue' && visibleTile?.(tile.col, tile.row) === false) return null;
  }
  if (p.kind === 'stinger') {
    const share = spatial === null ? p.offScreenGain : 1;
    return share === undefined ? null : jingleShot(index, p.files, p.key, p.musicType, tense, share);
  }
  const sounding = spatial === null ? null : soundingFiles(p, facts, index);
  if (spatial === null || sounding === null) return null;
  const minGain = p.kind === 'sfx' ? (p.minGain ?? 0) : 0;
  return {
    files: sounding.files,
    gain: spatial.gain * Math.max(poolGain(index, sounding.gainFiles), minGain),
    pan: spatial.pan,
    key: p.key,
    lane: p.kind === 'scream' ? SCREAM_LANE : SFX_LANE,
    ...(p.exclusive !== undefined ? { exclusive: p.exclusive } : {}),
    ...(p.layer !== undefined ? { layer: p.layer } : {}),
  };
}

/** The one-shots to fire for this frame's events (action SFX and screen-gated jingles viewport-culled;
 *  map-wide jingles pass through non-spatially). An event at an explicit node is placed first, so one
 *  off screen costs no entity read, fog check, pending or key, however big the battle it belongs to. */
export function eventOneShots(input: DirectorInput): OneShot[] {
  const { events, camera, canvasW, canvasH, index, bindings, localPlayer } = input;
  const shots: OneShot[] = [];
  if (events.length === 0) return shots; // the common frame - no events, no snapshot work at all
  const tense = input.tense === true;
  const wielderSounds = bindings.wielderSounds ?? [];
  const wielderBlows = wielderSounds.some((w) => w.blow !== undefined);
  const wielderCues = wielderSounds.some((w) => w.cues !== undefined);
  const pending: Pending[] = [];
  const wait = (p: Pending | null): void => {
    if (p !== null) pending.push(p);
  };
  for (const ev of events) {
    if ((ev.kind === 'playerWon' || ev.kind === 'playerDefeated') && ev.notificationAlreadySent === true)
      continue;
    const node = eventNode(ev);
    const spatial = node === null ? null : computeSpatialAtNode(node.hx, node.hy, camera, canvasW, canvasH);
    // A blow names its impact by the weapon's listed id, and the struck body screams in its own voice.
    if (spatial !== null) {
      wait(weaponSoundPending(ev, spatial, index, input.terrain, wielderBlows));
      wait(screamPending(ev, spatial));
    }
    if (ev.kind === 'atomicSound') {
      wait(cuePending(ev, input, wielderCues));
      continue;
    }
    if (ev.kind === 'missionSound') {
      wait(scriptSoundPending(ev, spatial, input));
      continue;
    }
    // A briefing page for one seat rings for that seat alone, as the page opens for it alone.
    if (ev.kind === 'missionCutscene' && !heardBy(ev.seat, localPlayer)) continue;
    const place: EventPlace = { atNode: node !== null, spatial };
    for (const sound of resolveBindings(ev, bindings)) {
      if (sound.kind === 'cue') shots.push(uiCueShot(sound.cue));
      else if (sound.kind === 'spatial') wait(boundPending(ev, sound, place, input));
      else {
        const files = index.jinglesByMusicType.get(sound.musicType);
        if (files === undefined || files.length === 0) continue;
        if (sound.screenGated === true) wait(stingerPending(ev, sound, files, place, input));
        else if (!sound.localPlayerOnly || firesForLocalPlayer(ev, localPlayer))
          shots.push(jingleShot(index, files, soundKey(ev, sound), sound.musicType, tense));
      }
    }
  }
  if (pending.length === 0) return shots;
  const facts = emitterFacts(input.snapshot, index, pending, wielderSounds);
  for (const p of pending) {
    const shot = placedShot(p, facts, tense, input);
    if (shot !== null) shots.push(shot);
  }
  return shots;
}
