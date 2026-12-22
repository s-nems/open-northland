import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  CHIMNEY_COOL_TICKS,
  CHIMNEY_HOLD_TICKS,
  CHIMNEY_KINDLE_TICKS,
} from '../../../src/data/scene/chimney-smoke.js';
import { ChimneySmoke } from '../../../src/gpu/sprite-pool/chimney-smoke.js';

const HOUSE = 7;
const houses = [{ ref: HOUSE, points: [{ x: -20, y: -90, smoke: 'forge' as const }] }];
const AT_WORK: ReadonlyMap<number, number> = new Map([[HOUSE, 1]]);
const IDLE: ReadonlyMap<number, number> = new Map();

function smokeOver(subject: { container: Container }): Container | undefined {
  return subject.container.children[0];
}

describe('ChimneySmoke', () => {
  it('kindles over a house in view once someone works in it, and dies down after the work', () => {
    const smoke = new ChimneySmoke(() => []);
    const subject = { container: new Container() };
    const subjectOf = () => subject;
    smoke.draw(houses, subjectOf, IDLE, 0, undefined);
    expect(smokeOver(subject)).toBeUndefined();

    smoke.draw(houses, subjectOf, AT_WORK, 1, undefined);
    smoke.draw(houses, subjectOf, AT_WORK, 1 + CHIMNEY_KINDLE_TICKS, undefined);
    const plume = smokeOver(subject);
    expect(plume?.children.some((puff) => puff.visible && puff.alpha > 0)).toBe(true);

    const cold = 1 + CHIMNEY_KINDLE_TICKS + CHIMNEY_HOLD_TICKS + CHIMNEY_COOL_TICKS;
    smoke.draw(houses, subjectOf, IDLE, cold - 1, undefined);
    expect(smokeOver(subject)).toBe(plume);
    smoke.draw(houses, subjectOf, IDLE, cold, undefined);
    expect(smokeOver(subject)).toBeUndefined();
  });

  it('already smokes over a working house that comes into view, and lets go of one that leaves', () => {
    const smoke = new ChimneySmoke(() => []);
    const subject = { container: new Container() };
    smoke.draw(houses, () => subject, AT_WORK, 0, undefined);
    expect(smokeOver(subject)?.children.some((puff) => puff.alpha > 0)).toBe(true);
    smoke.draw([], () => subject, AT_WORK, 1, undefined);
    expect(smokeOver(subject)).toBeUndefined();
  });
});
