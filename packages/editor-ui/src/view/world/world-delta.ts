import type { NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import type { EditorWorld } from './build.js';
import { samePlain } from './same-plain.js';

/** A typed array of the world's parts. */
type Lane = Uint8Array | Uint16Array | Uint32Array | Int32Array;

/** A typed array as it crosses: whole, or the items that changed from the array of the world before
 *  of the same type and length. */
export type LaneDelta<Values extends Lane> =
  | { readonly kind: 'whole'; readonly values: Values }
  | { readonly kind: 'items'; readonly at: Uint32Array; readonly values: Values };

/** The world's entities as they cross: the ones new or changed since the world before, and the ids of
 *  the ones it no longer holds, each in ascending id order. */
export interface EntitiesDelta {
  readonly tick: number;
  readonly events: WorldSnapshot['events'];
  readonly changed: WorldSnapshot['entities'];
  readonly removed: readonly number[];
}

type HexLanes = 'facts' | 'ground' | 'taken' | 'takerEntities' | 'takerLandscapes';
type WholeParts = Exclude<keyof EditorWorld, 'snapshot' | 'hexes'>;

/**
 * An editor world as its worker posts it after the world it posted before: each part equal to the one
 * before left out, the node facts' lanes as their changed items, and the entities as those that
 * changed, so a post costs what a build changed rather than the map. The first carries everything.
 */
export interface EditorWorldDelta {
  readonly parts: Partial<Pick<EditorWorld, WholeParts>>;
  readonly entities: EntitiesDelta | null;
  readonly hexes: {
    readonly width: number;
    readonly height: number;
    readonly lanes: HexLaneDeltas;
  } | null;
}

type HexLaneDeltas = { readonly [Name in HexLanes]?: LaneDelta<NodeFactsAnswer[Name]> };

const WHOLE_PARTS: readonly WholeParts[] = [
  'pooledNodes',
  'sandboxLooks',
  'missions',
  'landscapeEdits',
  'groundEdges',
  'resourceGoods',
  'resourceGraphics',
  'minimapObjects',
];

/** Items changed past this share of a lane cross as the whole lane. */
const MOST_CHANGED_SHARE = 1 / 8;

function laneDelta<Values extends Lane>(before: Values | undefined, after: Values): LaneDelta<Values> | null {
  if (before === after) return null;
  if (before === undefined || before.length !== after.length || before.constructor !== after.constructor)
    return { kind: 'whole', values: after };
  const at = changedItems(before, after, after.length * MOST_CHANGED_SHARE);
  if (at === null) return { kind: 'whole', values: after };
  if (at.length === 0) return null;
  const values = after.slice(0, at.length) as Values;
  for (let i = 0; i < at.length; i++) values[i] = after[at[i] ?? 0] ?? 0;
  return { kind: 'items', at: Uint32Array.from(at), values };
}

/** Bytes in a word, the unit two lanes are compared in. */
const WORD_BYTES = 4;

/** The indexes at which `after` differs from `before`, two lanes of one type and length, compared a
 *  word at a time; null past `most` of them. */
function changedItems(before: Lane, after: Lane, most: number): number[] | null {
  const size = after.BYTES_PER_ELEMENT;
  const aligned = before.byteOffset % WORD_BYTES === 0 && after.byteOffset % WORD_BYTES === 0;
  const words = aligned ? Math.floor(after.byteLength / WORD_BYTES) : 0;
  const left = new Uint32Array(before.buffer, before.byteOffset, words);
  const right = new Uint32Array(after.buffer, after.byteOffset, words);
  const at: number[] = [];
  const itemsPerWord = WORD_BYTES / size;
  for (let word = 0; word < words; word++) {
    if (left[word] === right[word]) continue;
    for (let item = word * itemsPerWord; item < (word + 1) * itemsPerWord; item++)
      if (before[item] !== after[item]) at.push(item);
    if (at.length > most) return null;
  }
  for (let item = (words * WORD_BYTES) / size; item < after.length; item++)
    if (before[item] !== after[item]) at.push(item);
  return at.length > most ? null : at;
}

function appliedLane<Values extends Lane>(before: Values | undefined, delta: LaneDelta<Values>): Values {
  if (delta.kind === 'whole') return delta.values;
  if (before === undefined) throw new Error('an editor world lane changed in items arrived without its lane');
  const values = before.slice() as Values;
  for (let i = 0; i < delta.at.length; i++) values[delta.at[i] ?? 0] = delta.values[i] ?? 0;
  return values;
}

function entitiesDelta(before: WorldSnapshot | undefined, after: WorldSnapshot): EntitiesDelta | null {
  if (before === after) return null;
  const held = new Map((before?.entities ?? []).map((entity) => [entity.id, entity]));
  const changed = after.entities.filter((entity) => !samePlain(held.get(entity.id), entity));
  const kept = new Set(after.entities.map((entity) => entity.id));
  const removed = [...held.keys()].filter((id) => !kept.has(id));
  if (
    changed.length === 0 &&
    removed.length === 0 &&
    before?.tick === after.tick &&
    samePlain(before.events, after.events)
  )
    return null;
  return { tick: after.tick, events: after.events, changed, removed };
}

function appliedEntities(before: WorldSnapshot | undefined, delta: EntitiesDelta): WorldSnapshot {
  const removed = new Set(delta.removed);
  const changed = new Map(delta.changed.map((entity) => [entity.id, entity]));
  const entities = (before?.entities ?? []).filter(
    (entity) => !removed.has(entity.id) && !changed.has(entity.id),
  );
  entities.push(...delta.changed);
  entities.sort((a, b) => a.id - b.id);
  return { tick: delta.tick, events: delta.events, entities };
}

/**
 * `world` with every part, node facts' lane and entity equal to the one of `before` taken from it, so
 * worlds kept side by side hold what they share once and a later delta finds it by identity.
 */
export function sharedWith(before: EditorWorld | null, world: EditorWorld): EditorWorld {
  if (before === null) return world;
  const shared = <Value>(held: Value, made: Value): Value => (samePlain(held, made) ? held : made);
  const held = new Map(before.snapshot.entities.map((entity) => [entity.id, entity]));
  const entities = world.snapshot.entities.map((entity) => shared(held.get(entity.id) ?? entity, entity));
  const { hexes } = world;
  return {
    snapshot: { ...world.snapshot, entities },
    pooledNodes: shared(before.pooledNodes, world.pooledNodes),
    sandboxLooks: shared(before.sandboxLooks, world.sandboxLooks),
    missions: shared(before.missions, world.missions),
    landscapeEdits: shared(before.landscapeEdits, world.landscapeEdits),
    hexes: {
      ...hexes,
      facts: shared(before.hexes.facts, hexes.facts),
      ground: shared(before.hexes.ground, hexes.ground),
      taken: shared(before.hexes.taken, hexes.taken),
      takerEntities: shared(before.hexes.takerEntities, hexes.takerEntities),
      takerLandscapes: shared(before.hexes.takerLandscapes, hexes.takerLandscapes),
    },
    groundEdges: shared(before.groundEdges, world.groundEdges),
    resourceGoods: shared(before.resourceGoods, world.resourceGoods),
    resourceGraphics: shared(before.resourceGraphics, world.resourceGraphics),
    minimapObjects: shared(before.minimapObjects, world.minimapObjects),
  };
}

/** `world` as it crosses after `before`, the world posted last, or whole after none. */
export function worldDelta(before: EditorWorld | null, world: EditorWorld): EditorWorldDelta {
  const parts: Partial<Record<WholeParts, unknown>> = {};
  for (const part of WHOLE_PARTS)
    if (before === null || !samePlain(before[part], world[part])) parts[part] = world[part];
  const lane = <Name extends HexLanes>(name: Name) => {
    const delta = laneDelta(before?.hexes[name], world.hexes[name]);
    return delta === null ? {} : { [name]: delta };
  };
  const lanes: HexLaneDeltas = {
    ...lane('facts'),
    ...lane('ground'),
    ...lane('taken'),
    ...lane('takerEntities'),
    ...lane('takerLandscapes'),
  };
  const { width, height } = world.hexes;
  const sameHexes =
    before !== null &&
    Object.keys(lanes).length === 0 &&
    before.hexes.width === width &&
    before.hexes.height === height;
  return {
    parts: parts as EditorWorldDelta['parts'],
    entities: entitiesDelta(before?.snapshot, world.snapshot),
    hexes: sameHexes ? null : { width, height, lanes },
  };
}

/** The world `delta` carries after `before`, the world it was posted after. */
export function appliedDelta(before: EditorWorld | null, delta: EditorWorldDelta): EditorWorld {
  const part = <Part extends WholeParts>(name: Part): EditorWorld[Part] => {
    if (Object.hasOwn(delta.parts, name)) return delta.parts[name] as EditorWorld[Part];
    if (before === null) throw new Error(`an editor world arrived without its ${name}`);
    return before[name];
  };
  const hexLane = <Name extends HexLanes>(name: Name): NodeFactsAnswer[Name] => {
    const changed = delta.hexes?.lanes[name] as LaneDelta<NodeFactsAnswer[Name]> | undefined;
    const held = before?.hexes[name];
    if (changed !== undefined) return appliedLane(held, changed);
    if (held === undefined) throw new Error(`an editor world arrived without its node facts' ${name}`);
    return held;
  };
  const snapshot =
    delta.entities === null ? before?.snapshot : appliedEntities(before?.snapshot, delta.entities);
  if (snapshot === undefined) throw new Error('an editor world arrived without its entities');
  const hexes: NodeFactsAnswer =
    delta.hexes === null && before !== null
      ? before.hexes
      : {
          width: delta.hexes?.width ?? 0,
          height: delta.hexes?.height ?? 0,
          facts: hexLane('facts'),
          ground: hexLane('ground'),
          taken: hexLane('taken'),
          takerEntities: hexLane('takerEntities'),
          takerLandscapes: hexLane('takerLandscapes'),
        };
  return {
    snapshot,
    pooledNodes: part('pooledNodes'),
    sandboxLooks: part('sandboxLooks'),
    missions: part('missions'),
    landscapeEdits: part('landscapeEdits'),
    hexes,
    groundEdges: part('groundEdges'),
    resourceGoods: part('resourceGoods'),
    resourceGraphics: part('resourceGraphics'),
    minimapObjects: part('minimapObjects'),
  };
}
