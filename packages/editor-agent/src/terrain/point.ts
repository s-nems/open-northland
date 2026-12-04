import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY, type MapNode } from '@open-northland/data';
import { type OwnedUnit, ownedRefusal } from '@open-northland/editor/objects';
import { MIN_CONTINENT_NODES, NO_CONTINENT } from '@open-northland/map-format';
import { unitWhat } from '../reads/thing-rows.js';
import { BLOCK_WORDS, blockAt } from './blocks.js';
import { MISS_WORDS, type Miss, nodeMiss, personMiss, personProbe, vehicleProbe } from './fit.js';
import { STONE_ROAD } from './lattice.js';
import { buildingParts, nodeText, placeCovers, placeText, type TerrainView } from './view.js';

/** A vehicle type no content names: the probe of a cart or a ship, whose sailing the read decides. */
const ANY_VEHICLE = '';

type Unit = TerrainView['scope']['script']['units'][number];

/** `u542, a vehicle viking ship_small of seat 0`. */
const unitText = (view: TerrainView, unit: Unit): string =>
  `${view.qualified(unit.id)}, a ${unit.kind} ${unitWhat(unit)} of ${unit.seat === 'wild' ? 'no seat (wild)' : `seat ${unit.seat}`}`;

/** What blocks `probe` on `at`: the unit the editor's placement names, else a unit standing there, the
 *  building whose ground it is, or the landscape object anchored there. */
function blocker(view: TerrainView, at: MapNode, probe: OwnedUnit, owned = view.fit.owned): string {
  const by = ownedRefusal(probe, null, owned)?.by;
  if (by !== undefined) return `blocked by ${unitText(view, by)}`;
  const standing = view.scope.script.units.find((unit) => unit.hx === at.hx && unit.hy === at.hy);
  if (standing !== undefined) return `blocked by ${unitText(view, standing)}`;
  const part = buildingParts(view, { minHx: at.hx, maxHx: at.hx, minHy: at.hy, maxHy: at.hy }).get(
    at.hy * view.lattice.nodeWidth + at.hx,
  );
  if (part !== undefined)
    return `blocked by the ${part.part === 'door' ? 'door' : 'walls'} of ${unitText(view, part.building)}`;
  const object = view.lattice.object(at.hx, at.hy);
  return object === null ? 'blocked' : `blocked by the object ${JSON.stringify(object.name)}`;
}

/** Whether a building's walls may stand on `at`, else why not, in the words find_spots counts by. */
function buildingWalls(view: TerrainView, at: MapNode): string {
  const { start, bare } = view.ground;
  if (start.water(at.hx, at.hy)) return 'no (water)';
  if (!bare.builds(at.hx, at.hy)) return 'no (ground that takes no building)';
  if (start.walls(at.hx, at.hy) && start.keeps(at.hx, at.hy))
    return 'yes (find_spots checks a whole building)';
  const { block, name, unit } = blockAt(view.fit, at);
  const named =
    name !== null ? `: ${JSON.stringify(name)}` : unit !== null ? `: ${view.qualified(unit.id)}` : '';
  return `no${start.keeps(at.hx, at.hy) ? ', only its margin' : ''} (${BLOCK_WORDS[block]}${named})`;
}

const answer = (miss: Miss | null, blocked: () => string): string =>
  miss === null ? 'yes' : `no (${miss === 'blocked' ? blocked() : MISS_WORDS[miss]})`;

/** Whether a cart or a ship could stand on `at`, read as a vehicle that sails or one that does not,
 *  and what blocks it. */
function vehicleAnswer(view: TerrainView, at: MapNode, sails: boolean): string {
  const owned = { ...view.fit.owned, sails: () => sails };
  const fitting = { kind: 'vehicle', vehicle: ANY_VEHICLE, seat: 0 } as const;
  const miss = nodeMiss({ ...view.fit, owned }, fitting, at);
  return answer(miss, () => blocker(view, at, vehicleProbe(fitting, at), owned));
}

/** Every fact of one node: its ground, continent, road and object, what stands on it, what may, and the
 *  places covering it. */
export function pointText(view: TerrainView, at: MapNode): string {
  const { lattice, scope } = view;
  const { hx, hy } = at;
  const neighbours = Array.from({ length: HEX_EDGE_COUNT }, (_, edge) => ({
    hx: hexEdgeNeighbourX(hx, hy, edge),
    hy: hexEdgeNeighbourY(hy, edge),
  }))
    .filter((node) => lattice.onMap(node.hx, node.hy))
    .sort((a, b) => a.hy - b.hy || a.hx - b.hx)
    .map(nodeText);
  const label = lattice.continent(hx, hy);
  const continent =
    label === NO_CONTINENT
      ? `no continent (void, or a region under ${MIN_CONTINENT_NODES} nodes)`
      : `continent ${view.qualified(`c${label}`)}`;
  const road = lattice.road(hx, hy);
  const object = lattice.object(hx, hy);
  const owner = object?.owner === null || object === null ? '' : `, owned by seat ${object.owner}`;
  const units = scope.script.units.filter((unit) => unit.hx === hx && unit.hy === hy);
  const part = buildingParts(view, { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy }).get(
    hy * lattice.nodeWidth + hx,
  );
  const standing = [
    ...units.map((unit) => {
      const seat = unit.seat === 'wild' ? 'wild' : `seat ${unit.seat}`;
      return `${view.qualified(unit.id)} ${unit.kind} ${seat} ${unitWhat(unit)}`;
    }),
    ...(part === undefined || units.includes(part.building)
      ? []
      : [
          `${part.part === 'door' ? 'the door' : 'the walls'} of ${view.qualified(part.building.id)} (building seat ${part.building.seat} ${unitWhat(part.building)} at ${nodeText(part.building)})`,
        ]),
  ];
  const places = scope.script.places.filter((place) => placeCovers(place, hx, hy));
  const walls = buildingWalls(view, at);
  return [
    `node ${nodeText(at)}, a${hy % 2 === 0 ? 'n even' : 'n odd'} row; neighbours ${neighbours.join(', ')}`,
    `ground ${lattice.kind(hx, hy)}, material ${JSON.stringify(lattice.material(hx, hy))}, height ${lattice.height(hx, hy)}, ${continent}`,
    `road: ${road === null ? 'none' : road === STONE_ROAD ? 'stone road' : `road ${JSON.stringify(road)}`}`,
    `object: ${object === null ? 'none anchored here' : `${JSON.stringify(object.name)} level ${object.level}${owner}${object.chest === null ? '' : `, a chest of contents ${JSON.stringify(object.chest)}`}, anchored here`}`,
    `standing here: ${standing.length === 0 ? 'nothing the script places' : standing.join('; ')}`,
    `may stand here: person ${answer(personMiss(view.fit, at), () => blocker(view, at, personProbe(at)))}; building walls ${walls}; cart ${vehicleAnswer(view, at, false)}; ship ${vehicleAnswer(view, at, true)}`,
    `places covering it: ${places.length === 0 ? 'none' : places.map((place) => placeText(view, place)).join('; ')}`,
  ].join('\n');
}
