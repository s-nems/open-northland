import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { natureTargetOf } from '../../../../src/view/unit-controls/action-hint/nature-name.js';
import type { PointHits } from '../../../../src/view/unit-controls/unit-targets.js';

const CONTENT = sandboxContent();
const IRON = CONTENT.goods.find((good) => good.id === 'iron')?.typeId ?? -1;
const DEER = 10;
const RABBIT = 11;
const WOLF = 12;
const WARRIOR = 13;
const ORE = 20;

const NOTHING: PointHits = {
  ownSettler: null,
  ownVehicle: null,
  ownBuilding: null,
  site: null,
  building: null,
  enemy: null,
  enemySettler: null,
  wildlife: null,
  claimableLivestock: null,
  creature: null,
  chest: null,
  pile: null,
  resource: null,
};

describe('the nature name', () => {
  it("names what the order aims at, else the frontmost animal, and nothing over a card's target", () => {
    const hit: PointHits = {
      ...NOTHING,
      creature: RABBIT,
      wildlife: DEER,
      resource: { ref: ORE, goodType: IRON },
    };
    const hunt = {
      tone: 'action',
      action: 'hunt',
      job: null,
      target: { kind: 'creature', ref: DEER },
    } as const;
    expect(natureTargetOf(hit, hunt)).toEqual({ kind: 'creature', ref: DEER });
    expect(natureTargetOf(hit, null)).toEqual({ kind: 'creature', ref: RABBIT });
    expect(natureTargetOf({ ...NOTHING, resource: { ref: ORE, goodType: IRON } }, null)).toEqual({
      kind: 'resource',
      ref: ORE,
    });
    expect(natureTargetOf({ ...hit, building: 1 }, null)).toBeNull();
  });

  it('names an animal a seat owns, but not one behind a person', () => {
    const wolf = { kind: 'creature', ref: WOLF } as const;
    const hostile = { ...NOTHING, creature: WOLF, enemy: WOLF, enemySettler: WOLF };
    const attack = { tone: 'action', action: 'attack', job: null, target: null } as const;
    expect(natureTargetOf(hostile, null)).toEqual(wolf);
    expect(natureTargetOf(hostile, attack)).toEqual(wolf);
    expect(natureTargetOf({ ...NOTHING, creature: WOLF, ownSettler: WOLF }, null)).toEqual(wolf);
    expect(natureTargetOf({ ...hostile, enemy: WARRIOR, enemySettler: WARRIOR }, null)).toBeNull();
  });
});
