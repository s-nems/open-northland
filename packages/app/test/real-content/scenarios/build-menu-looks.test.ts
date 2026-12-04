import { cellAnchorNode, components, playerCommand, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { HUMAN_PLAYER } from '../../../src/game/rules.js';
import { houseLooksFromContent } from '../../../src/view/game-tool-panel.js';
import { hasRealIr, loadContentUnderTest, uniformMap } from '../helpers.js';

const { Building } = components;

/** Open ground wide enough for the largest footprint around the anchor. */
const MAP_CELLS = 48;
const ANCHOR = cellAnchorNode(MAP_CELLS / 2, MAP_CELLS / 2);
const SEED = 1;
/** Where the seat's settler stands: clear of every body around the anchor, well within its site reach. */
const SETTLER_OFFSET_NODES = 16;

describe.runIf(hasRealIr())('the build menu over real content', () => {
  it('stands every look a seat is offered as that same look, for every nation', async () => {
    const { merge } = await loadContentUnderTest();
    const content = merge.content;
    const looks = houseLooksFromContent(content);
    const nations = content.tribes.flatMap((tribe) =>
      tribe.buildingSet === undefined ? [] : [tribe.typeId],
    );
    const job = content.jobs[0]?.typeId;
    if (job === undefined) throw new Error('real content lost its jobs');
    const mismatches: string[] = [];
    let offered = 0;
    for (const nation of nations) {
      for (const type of content.buildings) {
        for (const house of looks.offered(type.typeId, nation)) {
          offered++;
          const sim = new Simulation({ seed: SEED, content, map: uniformMap(MAP_CELLS) });
          sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: false });
          sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: HUMAN_PLAYER, tribes: [nation] });
          // A settler of the seat beside the anchor puts it within the seat's site reach.
          sim.enqueueSetup({
            kind: 'spawnSettler',
            jobType: job,
            x: ANCHOR.hx - SETTLER_OFFSET_NODES,
            y: ANCHOR.hy,
            tribe: nation,
            owner: HUMAN_PLAYER,
          });
          sim.step();
          if (
            sim.placementProbe(house.look, { player: HUMAN_PLAYER })?.canPlace(ANCHOR.hx, ANCHOR.hy) !== true
          ) {
            mismatches.push(`nation ${nation} look ${house.look}: the probe refuses open ground`);
            continue;
          }
          sim.enqueue(
            playerCommand(HUMAN_PLAYER, {
              kind: 'placeBuilding',
              look: house.look,
              x: ANCHOR.hx,
              y: ANCHOR.hy,
            }),
          );
          sim.step();
          const stood = [...sim.world.query(Building)].map((e) => sim.world.get(e, Building).look);
          if (stood.length !== 1 || stood[0] !== house.look) {
            mismatches.push(`nation ${nation} look ${house.look}: stood as ${stood.join(',') || 'nothing'}`);
          }
        }
      }
    }
    expect(offered).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
  });
});
