import { MAX_SUB_MAPS, type SubMapId } from '@open-northland/data';
import type { MetaDocument } from '@open-northland/map-format';
import type { History } from '../history/index.js';
import { growsPastCap, mapBytes, metaBytes, scopeBytes } from '../io/index.js';
import { type CellSize, freeId, type IdRefusal, type MapModel } from '../model/index.js';
import { ruleStep } from '../rules/script/edit.js';
import { blankScope, type GroundRules } from '../terrain/index.js';
import { subMapTitle } from './title.js';

/** What „Dodaj mapę podrzędną” makes: its size in cells, the one ground it starts as, and its title in
 *  the map's required language. */
interface SubMapRequest {
  readonly size: CellSize;
  readonly ground: string;
  readonly title: string;
}

/** Why no sub-map was added: the map lists as many as the format holds, the ids ran out, or its
 *  documents would grow past what the game loads (`growsPastCap`). */
export type SubMapRefusal = 'full' | IdRefusal | 'tooLarge';

type AddedSubMap = { readonly subMap: SubMapId } | { readonly refused: SubMapRefusal };

/** The prefix of a sub-map's id (MAP-FORMAT.md "Identifiers"). */
const SUB_MAP_PREFIX = 's';

/** The id the map's next sub-map takes, or why the map takes none. */
export function nextSubMap(meta: MetaDocument): AddedSubMap {
  const listed = meta.subMaps;
  if (listed.length >= MAX_SUB_MAPS) return { refused: 'full' };
  const subMap = freeId(
    SUB_MAP_PREFIX,
    listed.map(({ id }) => id),
  );
  return subMap === null ? { refused: 'noFreeId' } : { subMap };
}

/**
 * Adds a blank sub-map of `request` after the map's others, as one undo step of the Rules stage: its
 * terrain one ground as a new map's, its script without players, its texts and briefing empty. The
 * title, as {@link subMapTitle} takes it, is written in the map's required language. Refuses
 * a map at the format's count of sub-maps, one whose sub-map ids ran out and one the sub-map would take
 * past the size the game loads. Throws a RangeError for a size or a ground a new map refuses.
 */
export function addSubMap(
  model: MapModel,
  history: History,
  request: SubMapRequest,
  rules: GroundRules,
): AddedSubMap {
  const { meta } = model;
  const next = nextSubMap(meta);
  if ('refused' in next) return next;
  const { subMap } = next;
  const title = subMapTitle(request.title);
  if (title === '') throw new RangeError('sub-maps: a sub-map takes a title');
  const documents = blankScope({ map: meta.header.map, subMap }, request.size, request.ground, rules);
  const listed = { ...meta, subMaps: [...meta.subMaps, { id: subMap, title: { [meta.language]: title } }] };
  const bytes = mapBytes(model);
  const after = bytes.total - bytes.meta + metaBytes(listed) + scopeBytes(documents);
  if (growsPastCap(bytes.total, after)) return { refused: 'tooLarge' };
  const name = ruleStep('addSubMap', { title });
  history.record(model.addSubMap(listed, documents, { stage: 'rules', name }));
  return next;
}
