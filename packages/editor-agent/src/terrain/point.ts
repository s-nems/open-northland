import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY, type MapNode } from '@open-northland/data';
import { MIN_CONTINENT_NODES, NO_CONTINENT } from '@open-northland/map-format';
import { unitWhat } from '../reads/thing-rows.js';
import { MISS_WORDS, type Miss, nodeMiss, personMiss } from './fit.js';
import { STONE_ROAD } from './lattice.js';
import { buildingParts, nodeText, placeCovers, placeText, type TerrainView } from './view.js';

/** A vehicle type no content names: the probe of a cart or a ship, whose sailing the read decides. */
const ANY_VEHICLE = '';

const answer = (miss: Miss | null): string => (miss === null ? 'yes' : `no (${MISS_WORDS[miss]})`);

/** Whether a cart or a ship could stand on `at`, read as a vehicle that sails or one that does not. */
function vehicleMiss(view: TerrainView, at: MapNode, sails: boolean): Miss | null {
  const context = { ...view.fit, owned: { ...view.fit.owned, sails: () => sails } };
  return nodeMiss(context, { kind: 'vehicle', vehicle: ANY_VEHICLE, seat: 0 }, at);
}

/** Every fact of one node: its ground, continent, road and object, what stands on it, what may, and the
 *  places covering it. */
export function pointText(view: TerrainView, at: MapNode): string {
  const { lattice, ground, scope } = view;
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
  const walls = ground.start.walls(hx, hy) && ground.start.keeps(hx, hy);
  return [
    `node ${nodeText(at)}, a${hy % 2 === 0 ? 'n even' : 'n odd'} row; neighbours ${neighbours.join(', ')}`,
    `ground ${lattice.kind(hx, hy)}, material ${JSON.stringify(lattice.material(hx, hy))}, height ${lattice.height(hx, hy)}, ${continent}`,
    `road: ${road === null ? 'none' : road === STONE_ROAD ? 'stone road' : `road ${JSON.stringify(road)}`}`,
    `object: ${object === null ? 'none anchored here' : `${JSON.stringify(object.name)} level ${object.level}${owner}, anchored here`}`,
    `standing here: ${standing.length === 0 ? 'nothing the script places' : standing.join('; ')}`,
    `may stand here: person ${answer(personMiss(view.fit, at))}; building walls ${walls ? 'yes (find_spots checks a whole building)' : 'no'}; cart ${answer(vehicleMiss(view, at, false))}; ship ${answer(vehicleMiss(view, at, true))}`,
    `places covering it: ${places.length === 0 ? 'none' : places.map((place) => placeText(view, place)).join('; ')}`,
  ].join('\n');
}
