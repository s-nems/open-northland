import type { PersonJobView } from '@open-northland/data';
import { indexesOf, listedWhere, type WorldSnapshot } from '@open-northland/sim';
import { readPosition } from '../snapshot/index.js';
import { readBehaviourImported, readPersonView, readSettlerTribe } from './snapshot-readers/index.js';

/** A person a campaign script points the player at, at its fixed-point snapshot `Position`. */
export interface ImportMarker {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** Whether a person of `tribe`, his trade with its stage, sex and hero as `who` holds it, never wears the
 *  import marker, even with the bit set. `who` is the reader's shared view, read during the call alone. */
export type ImportMarkerExemption = (tribe: number, who: PersonJobView) => boolean;

/** The humans whose behaviour mask carries the import bit: the few a script marked, so a frame's read
 *  scales with them rather than with the population. */
const IMPORT_MARKED = listedWhere((e) => readBehaviourImported(e.components), 'import markers', {
  values: ['MissionBehaviour'],
});

/** Every marked person `exempt` lets wear the marker, ascending by id. Whether he is drawn this frame,
 *  and so whether fog or a roof hides the marker, is the layer's test. */
export function importMarkersOf(snapshot: WorldSnapshot, exempt: ImportMarkerExemption): ImportMarker[] {
  const out: ImportMarker[] = [];
  for (const e of indexesOf(snapshot).get(IMPORT_MARKED)) {
    const tribe = readSettlerTribe(e.components);
    const who = readPersonView(e.components);
    if (tribe !== undefined && who !== undefined && exempt(tribe, who)) continue;
    const pos = readPosition(e.components, snapshot.tick);
    if (pos === null) continue;
    out.push({ id: e.id, x: pos.x, y: pos.y });
  }
  return out;
}
