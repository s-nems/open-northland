import type { UiCue } from '@open-northland/audio';
import type { PlayerCommand } from '@open-northland/sim';
import { fixedViewerSeat, type ViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import type { ActionOrderId } from '../../../../src/hud/action-ring/index.js';
import { settlerPanelActions } from '../../../../src/view/unit-controls/panels/settler.js';
import { snapshotOf } from '../../../support/sandbox.js';

const OWN = 1;
const FOREIGN = 2;
const SEAT = 0;
const OTHER_SEAT = 3;
const GOOD = 40;
const RIDER = 4;
const CART = 5;
const HOUSE_A = 6;
const HOUSE_B = 7;

const SNAPSHOT = snapshotOf([
  { id: OWN, components: { Owner: { player: SEAT }, Settler: { tribe: 1, jobType: 8 } } },
  { id: FOREIGN, components: { Owner: { player: OTHER_SEAT }, Settler: { tribe: 1, jobType: 8 } } },
  {
    id: RIDER,
    components: { Owner: { player: SEAT }, Settler: { tribe: 1, jobType: 8 }, Rider: { vehicle: CART } },
  },
]);

function harness(
  viewer: ViewerSeat = fixedViewerSeat(SEAT),
  ringCommand?: (id: ActionOrderId, targets: readonly number[]) => void,
) {
  const sent: PlayerCommand[] = [];
  const cues: UiCue[] = [];
  const rings: [ActionOrderId, readonly number[], boolean?][] = [];
  const renamed: [number, string][] = [];
  const followed: number[] = [];
  const actions = settlerPanelActions(
    { snapshot: () => SNAPSHOT, viewer, enqueue: (command) => sent.push(command) },
    {
      selectEntity: () => undefined,
      selectGroup: () => undefined,
      centre: () => undefined,
      centreNode: () => undefined,
      toggleFollow: (id) => followed.push(id),
      openOrders: () => undefined,
      closeOrders: () => undefined,
      openProfessions: () => undefined,
      assignWorkplace: () => undefined,
      assignHome: () => undefined,
      attachTradeHouse: () => undefined,
      pinTradeShip: () => undefined,
      ringCommand:
        ringCommand ?? ((id, targets, queued) => rings.push(queued ? [id, targets, queued] : [id, targets])),
      cue: (cue) => cues.push(cue),
      orderCue: (cue) => cues.push(cue),
    },
    { rename: (id, name) => renamed.push([id, name]), setProductionCount: () => undefined },
    null,
  );
  return { actions, sent, cues, rings, renamed, followed };
}

describe('the settler panel’s orders', () => {
  it('sends an order for the seat’s own settler and confirms the press', () => {
    const { actions, sent, cues } = harness();
    actions.onlyProduct(OWN, GOOD);
    expect(sent).toEqual([{ kind: 'setProductionGoods', entity: OWN, goods: [GOOD] }]);
    expect(cues).toEqual(['confirm']);
  });

  it('follows the seat’s own settler but never another seat’s, whom the fog may hide', () => {
    const { actions, cues, followed } = harness();
    actions.toggleFollow(OWN);
    actions.toggleFollow(FOREIGN);
    expect(followed).toEqual([OWN]);
    expect(cues).toEqual(['confirm', 'fail']);
  });

  it('refuses another seat’s settler and a vanished one, sending nothing', () => {
    const { actions, sent, cues, renamed } = harness();
    actions.unassignWorkplace(FOREIGN);
    actions.rename(FOREIGN, 'Bjorn');
    expect(sent).toEqual([]);
    expect(renamed).toEqual([]);
    expect(cues).toEqual(['fail', 'fail']);
  });

  it('gives a need row the ring’s order, so the ring’s gate decides', () => {
    const { actions, rings } = harness();
    actions.orderNeed(OWN, 'piety', false);
    actions.orderNeed(OWN, 'fatigue', true);
    expect(rings).toEqual([
      ['pray', [OWN]],
      ['sleep', [OWN], true],
    ]);
  });
});

describe('the Handel section', () => {
  it('sends a press’s mark changes in order under one confirm, and the limits of a mark', () => {
    const { actions, sent, cues } = harness();
    actions.setTradeMarks(OWN, [
      { house: HOUSE_A, goodType: GOOD, on: false },
      { house: HOUSE_B, goodType: GOOD, on: true },
    ]);
    actions.setTradeImportLimits(OWN, HOUSE_B, GOOD, 10, 0);
    expect(sent).toEqual([
      { kind: 'setTradeImport', entity: OWN, house: HOUSE_A, good: GOOD, on: false },
      { kind: 'setTradeImport', entity: OWN, house: HOUSE_B, good: GOOD, on: true },
      { kind: 'setTradeImportLimits', entity: OWN, house: HOUSE_B, good: GOOD, upTo: 10, keep: 0 },
    ]);
    expect(cues).toEqual(['confirm', 'confirm']);
  });
});
