import { hexDistanceBetween, type MapNode, type SubMapId } from '@open-northland/data';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import type { NodePlace } from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { nodeText, type PersonFit, personFit, personMiss } from '../terrain/index.js';
import { candidatesNear } from './search.js';

/** How far from a written place the note on it looks for a node a person may stand on. An agent design
 *  value: the rings the editor searches round a unit for a free node. */
export const NOTE_SEARCH_HEXES = 16;

/** The nearest node to `at` a person may stand on, within `maxDistance` hexes; null where none is. */
export function nearestStanding(fit: PersonFit, at: MapNode, maxDistance: number): MapNode | null {
  const { width, height } = fit.ground.start;
  const nodes = candidatesNear(at, maxDistance, width, height);
  return nodes.find((node) => personMiss(fit, node) === null) ?? null;
}

const nearestText = (fit: PersonFit, at: MapNode): string => {
  const near = nearestStanding(fit, at, NOTE_SEARCH_HEXES);
  return near === null
    ? `No node within ${NOTE_SEARCH_HEXES} hexes takes a person; find_spots looks further.`
    : `Nearest node a person may stand on: ${nodeText(near)}.`;
};

/** What node `at` is to a person who may not stand there, null where he may. */
function missText(fit: PersonFit, at: MapNode): string | null {
  const miss = personMiss(fit, at);
  if (miss === null) return null;
  return miss === 'water' ? 'water' : miss === 'tooSteep' ? 'too steep to stand on' : 'blocked';
}

/**
 * The warning a place written at `at` earns, null for none: a point on water or on a node nobody may stand
 * on, an area or square with no node a person could stand on with nothing there. Authors put camera
 * points anywhere, so it is a note, not a refusal.
 */
export function placeNote(
  fit: PersonFit,
  id: string,
  kind: NodePlace['kind'],
  at: MapNode,
  range: number,
): string | null {
  const { start, bare } = fit.ground;
  if (kind === 'point') {
    const what = missText(fit, at);
    if (what === null) return null;
    return `${id} at ${nodeText(at)} is ${what}: what a rule sends or spawns there stands elsewhere. ${nearestText(fit, at)}`;
  }
  const covers = (hx: number, hy: number) =>
    kind === 'area' ? hexDistanceBetween(at.hx, at.hy, hx, hy) <= range : true;
  for (let hy = Math.max(0, at.hy - range); hy <= Math.min(start.height - 1, at.hy + range); hy++)
    for (let hx = Math.max(0, at.hx - range); hx <= Math.min(start.width - 1, at.hx + range); hx++)
      if (covers(hx, hy) && !start.water(hx, hy) && bare.walks(hx, hy)) return null;
  return `${id} (${nodeText(at)} range ${range}) holds no land a person could stand on. ${nearestText(fit, at)}`;
}

/** The warning node `index` of route `id`, written at `at`, earns where nobody may stand; null for
 *  none. */
export function routeNodeNote(fit: PersonFit, id: string, index: number, at: MapNode): string | null {
  const what = missText(fit, at);
  if (what === null) return null;
  const passed =
    what === 'water'
      ? 'a march on land along the route may pass it by, a ship sails through it'
      : 'a march along the route may pass it by';
  return `${id} node ${index} at ${nodeText(at)} is ${what}: ${passed}. ${nearestText(fit, at)}`;
}

/** The placement a write's notes read; the units are indexed once a note asks for it. */
export interface PlaceCheck {
  fit(): PersonFit;
}

/** The check of `scope`'s writes, null while the host gives no placement ground. */
export async function placeCheck(
  ports: AgentPorts,
  model: MapModel,
  scope: SubMapId | null,
): Promise<PlaceCheck | null> {
  const ground = await ports.placement.ground(scope);
  if (ground === null) return null;
  let fit: PersonFit | null = null;
  return {
    fit() {
      fit ??= personFit(ground, scopeOf(model, scope).script.units, ports.placement);
      return fit;
    },
  };
}
