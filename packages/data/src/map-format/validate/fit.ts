import { mapHoldsNode, mapModulePoints, mapModuleSeats } from '../../map-modules/fit.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';
import type { ValidatedScope } from './scope.js';

/**
 * Stage 8: every unit, fish swarm and module point lies on the map's lattice, and the modules name
 * only seats the script lists, as the world build asks of them.
 */
export function fitRefusals(scopes: readonly ValidatedScope[]): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const { subMap, documents, ids } of scopes) {
    const { terrain, script } = documents;
    const offMap = (at: FindingDocument, path: (string | number)[], hx: number, hy: number) => {
      if (!mapHoldsNode(terrain, hx, hy)) refusals.push(refusal('fit.offMap', at, path, { hx, hy }));
    };
    const ground: FindingDocument = { document: 'terrain', subMap };
    for (const [index, swarm] of terrain.fish.entries()) offMap(ground, ['fish', index], swarm.hx, swarm.hy);
    const at: FindingDocument = { document: 'script', subMap };
    for (const [index, unit] of script.units.entries()) offMap(at, ['units', index], unit.hx, unit.hy);
    for (const { path, x, y } of mapModulePoints(script.modules)) offMap(at, ['modules', ...path], x, y);
    for (const { path, seat } of mapModuleSeats(script.modules)) {
      if (!ids.seats.has(seat))
        refusals.push(refusal('fit.unlistedModuleSeat', at, ['modules', ...path], { seat }));
    }
  }
  return refusals;
}
