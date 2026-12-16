import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { CIVILIZATIONS } from '@open-northland/content/catalog/civilizations';
import { cellAnchorNode, components, nodeOfPosition, type Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, spawnFieldsOf } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const { Position, Settler } = components;

/** One column per weapon class; the two spears side by side show their materials. */
const SOLDIERS = [
  ARMED.woodenSpear,
  ARMED.ironSpear,
  ARMED.shortSword,
  ARMED.longSword,
  ARMED.shortBow,
  ARMED.longBow,
];

/** Post spacing and border, in cells: close enough that all 30 fit one screen at the starting zoom. */
const SPACING_X = 3;
const SPACING_Y = 4;
const MARGIN = 5;

const POSTS = CIVILIZATIONS.flatMap((tribe, row) =>
  SOLDIERS.map((soldier, column) => ({
    tribe,
    soldier,
    node: cellAnchorNode(MARGIN + column * SPACING_X, MARGIN + row * SPACING_Y),
  })),
);

function build(sim: Simulation): void {
  for (const post of POSTS) {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      tribe: post.tribe,
      ...spawnFieldsOf(sim.content, post.soldier),
      owner: HUMAN_PLAYER,
      x: post.node.hx,
      y: post.node.hy,
    });
  }
}

/** Every soldier still stands on the node it was placed on, holding his post's weapon, so the view shows
 *  only its idle clips. */
function everySoldierStandsAtItsPost(sim: Simulation): boolean {
  const standing = new Set<string>();
  for (const e of sim.world.query(Settler, Position)) {
    const settler = sim.world.get(e, Settler);
    const weapon = sim.world.tryGet(e, components.Equipment)?.weapon?.goodType;
    const p = sim.world.get(e, Position);
    const node = nodeOfPosition(p.x, p.y);
    standing.add(`${settler.tribe}/${weapon}/${node.hx},${node.hy}`);
  }
  return POSTS.every((post) => {
    const weapon = spawnFieldsOf(sim.content, post.soldier).equipment?.weapon.goodType;
    return standing.has(`${post.tribe}/${weapon}/${post.node.hx},${post.node.hy}`);
  });
}

export const armedIdleScene: SceneDefinition = {
  id: 'armed-idle',
  seed: 47,
  terrain: grassTerrain(
    MARGIN * 2 + SPACING_X * SOLDIERS.length,
    MARGIN * 2 + SPACING_Y * CIVILIZATIONS.length,
  ),
  build,
  graphicTribes: CIVILIZATIONS,
  initialZoom: 0.95,
  runTicks: 600,
  checks: [
    {
      label: "every civilization's armed soldiers stand idle at their posts",
      predicate: everySoldierStandsAtItsPost,
    },
  ],
};
