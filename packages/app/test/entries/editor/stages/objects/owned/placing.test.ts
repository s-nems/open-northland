import { openMapModel } from '@open-northland/editor/model';
import {
  GROUND_FACT,
  NO_TAKER,
  NODE_FACT,
  NODE_SET_STRIDE,
  type NodeFactsAnswer,
  positionOfNode,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../../editor/test/fixtures/map.js';
import { ownedNames } from '../../../../../../src/entries/editor/stages/objects/owned/names.js';
import { createOwnedPlacing } from '../../../../../../src/entries/editor/stages/objects/owned/placing.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';
import { CHOICES, WORLD } from '../../../../../support/players-stage.js';

const SIZE = 40;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
/** The world entity of the building of player 20, whose walls block its node and which has no owner. */
const ENTITY = 5;
const NODE = { hx: 10, hy: 10 } as const;

describe("a unit's trial on the map", () => {
  it('waives the take of a unit of player 20 that moves or changes level, as of any unit', async () => {
    const words = await loadEditorMessages('pol');
    const model = openMapModel(openedFixture().map);
    const wild = { id: 'u9', kind: 'building', seat: 'wild', house: 'hq', level: 0, ...NODE } as const;
    model.setDocument(null, 'script', { ...model.main.script, units: [wild] }, ['units']);
    const facts = new Uint8Array(SIZE * SIZE).fill(OPEN);
    facts[NODE.hy * SIZE + NODE.hx] = NODE_FACT.blocked;
    const hexes: NodeFactsAnswer = {
      width: SIZE,
      height: SIZE,
      facts,
      taken: Uint32Array.of(NODE.hy * NODE_SET_STRIDE + NODE.hx),
      takerEntities: Int32Array.of(ENTITY),
      takerLandscapes: Int32Array.of(NO_TAKER),
      ground: new Uint8Array(SIZE * SIZE).fill(GROUND_FACT.walk | GROUND_FACT.build),
    };
    const snapshot = {
      tick: 0,
      entities: [{ id: ENTITY, components: { Position: positionOfNode(NODE.hx, NODE.hy) } }],
      events: [],
    };
    const placing = createOwnedPlacing({
      words,
      scope: model.main,
      choices: CHOICES,
      names: ownedNames({ words, choices: CHOICES, vehicleName: () => null, signpost: 'Drogowskaz' }),
      sails: () => false,
      world: () => ({
        hexes,
        snapshot,
        hexNames: { ...WORLD.hexNames, thing: () => ({ name: 'Kwatera główna', owner: null }) },
      }),
    });
    const trial = placing.restand({ ...wild, level: 1 });
    expect('refusal' in trial ? trial.refusal : null).toBeNull();
    // Another unit on that node is still refused, naming what stands there.
    expect(placing.refusalAt({ kind: 'signpost', seat: 0 }, NODE)).toBe('zajęte: Kwatera główna');
  });
});
