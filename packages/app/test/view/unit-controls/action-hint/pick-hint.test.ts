import { ONE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { pickHint } from '../../../../src/view/unit-controls/action-hint/pick-hint.js';

const DEER = 40;
const DAMAGED = 100;
const FOUNDATION = 101;

const WORLD = snapshotOf([
  { id: DAMAGED, components: { Building: { built: ONE }, Damaged: {} } },
  { id: FOUNDATION, components: { Building: { built: 0 }, UnderConstruction: {} } },
]);

describe('the armed pick label', () => {
  it('names an attack-move march apart from a strike, which names the creature it hits', () => {
    expect(pickHint(WORLD, { kind: 'attackMove' })).toMatchObject({ tone: 'action', action: 'attackMove' });
    expect(pickHint(WORLD, { kind: 'strike', target: DEER, creature: true })).toEqual({
      tone: 'action',
      action: 'attack',
      job: null,
      target: { kind: 'creature', ref: DEER },
    });
  });

  it("names the barracks' rally pick apart from a gatherer's work area", () => {
    expect(pickHint(WORLD, { kind: 'rallyPoint' })).toMatchObject({ tone: 'action', action: 'rallyPoint' });
    expect(pickHint(WORLD, { kind: 'workArea' })).toMatchObject({ tone: 'action', action: 'workArea' });
  });
});
