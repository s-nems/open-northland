// @vitest-environment jsdom
import { type ElevationField, ONE, projectTile } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import type { BitmapText, Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createOwnersLayer } from '../../src/layers/owners.js';

const FLAT = { liftAt: () => 0, liftAtNode: () => 0, maxLift: 0 } as unknown as ElevationField;
const RANGE = { x0: 0, x1: 40, y0: 0, y1: 40 };
const UNIT = 7;
const HOME = { x: 10, y: 10 };
const MOVED = { x: 13, y: 10 };
const OWNER = 2;
const OTHER = 3;

/** A world of one owned unit standing at `at`, in visual tiles. */
function world(at: { readonly x: number; readonly y: number }, player: number): WorldSnapshot {
  const components = { Position: { x: at.x * ONE, y: at.y * ONE }, Owner: { player } };
  return { tick: 0, entities: [{ id: UNIT, components }], events: [] } as unknown as WorldSnapshot;
}

describe('„Właściciele”', () => {
  it('follows a unit moved, re-owned and put back under the same id while the view stays', () => {
    let shown = world(HOME, OWNER);
    const layer = createOwnersLayer(
      () => shown,
      FLAT,
      (player) => player,
    );
    const pennant = (): { readonly at: { x: number; y: number }; readonly number: string } => {
      const drawn = (layer.container.children as Container[]).filter((child) => child.visible);
      expect(drawn).toHaveLength(1);
      const [only] = drawn;
      if (only === undefined) throw new Error('no pennant');
      return {
        at: { x: only.position.x, y: only.position.y },
        number: (only.children[1] as BitmapText).text,
      };
    };
    const footOf = (at: { readonly x: number; readonly y: number }) => {
      const { x, y } = projectTile(FLAT, at.x, at.y);
      return { x, y };
    };
    layer.draw(RANGE);
    expect(pennant()).toEqual({ at: footOf(HOME), number: String(OWNER) });
    shown = world(MOVED, OWNER);
    layer.draw(RANGE);
    expect(pennant()).toEqual({ at: footOf(MOVED), number: String(OWNER) });
    shown = world(MOVED, OTHER);
    layer.draw(RANGE);
    expect(pennant()).toEqual({ at: footOf(MOVED), number: String(OTHER) });
    shown = world(HOME, OWNER);
    layer.draw(RANGE);
    expect(pennant()).toEqual({ at: footOf(HOME), number: String(OWNER) });
    layer.dispose();
  });

  it('follows the ground raised under a unit that stays', () => {
    const raised = 12;
    let lift = 0;
    const layer = createOwnersLayer(
      () => world(HOME, OWNER),
      { liftAt: () => lift, liftAtNode: () => lift, maxLift: raised },
      (player) => player,
    );
    layer.draw(RANGE);
    const [pennant] = layer.container.children;
    const flat = pennant?.position.y ?? 0;
    lift = raised;
    layer.draw(RANGE);
    expect(pennant?.position.y).toBe(flat - raised);
    layer.dispose();
  });
});
