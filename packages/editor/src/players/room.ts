import type { MetaDocument, ScriptDocument } from '@open-northland/data/map-format';
import { EMPTY_LOBBY } from './control.js';

type RoomDefaults = NonNullable<MetaDocument['listing']['roomDefaults']>;
/** An ore yield a map may preset for its room. */
export type OreYield = NonNullable<RoomDefaults['oreYield']>;

/** The ore yield the map presets, or null where the room chooses. */
export function oreYieldOf(meta: MetaDocument): OreYield | null {
  return meta.listing.roomDefaults?.oreYield ?? null;
}

/** `meta` presetting `oreYield`, or leaving the room to choose with null; a preset of nothing leaves
 *  the defaults out. */
export function setOreYield(meta: MetaDocument, oreYield: OreYield | null): MetaDocument {
  if (oreYieldOf(meta) === oreYield) return meta;
  const { roomDefaults: _, ...listing } = meta.listing;
  return { ...meta, listing: oreYield === null ? listing : { ...listing, roomDefaults: { oreYield } } };
}

/** `script` whose lobby locks the room's colour pickers, or unlocks them; a map without a lobby table
 *  gets one for the lock. */
export function setFixedColours(script: ScriptDocument, on: boolean): ScriptDocument {
  const lobby = script.lobby;
  if ((lobby?.fixedColours ?? false) === on) return script;
  return { ...script, lobby: { ...(lobby ?? EMPTY_LOBBY), fixedColours: on } };
}
