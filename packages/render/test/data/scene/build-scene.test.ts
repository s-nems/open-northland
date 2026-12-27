import { describe, expect, it } from 'vitest';
import { buildSpriteScene } from '../../../src/index.js';
import { entity, snapshotOf } from '../../support/fixtures.js';

describe('buildSpriteScene - depth order & classification', () => {
  it('depth-sorts sprites by feet anchor: lower (greater y) draws later/in front', () => {
    const scene = buildSpriteScene(
      snapshotOf([entity(1, 1, 0, { Settler: { tribe: 0 } }), entity(2, 1, 2, { Settler: { tribe: 0 } })]),
    );
    const sprites = scene.filter((d) => d.kind === 'settler');
    expect(sprites.map((s) => s.ref)).toEqual([1, 2]);
  });

  it('paints a settler IN FRONT of the resource node it stands on (same cell), overriding id order', () => {
    // A harvester stands on the node it works and holds the lower id here, so a plain id tiebreak would
    // draw it behind and the worker would vanish into the tree.
    const scene = buildSpriteScene(
      snapshotOf([
        entity(1, 1, 1, { Settler: { tribe: 0 } }),
        entity(2, 1, 1, { Resource: { goodType: 1 } }),
      ]),
    );
    const order = scene.filter((d) => d.kind === 'settler' || d.kind === 'resource').map((d) => d.kind);
    expect(order).toEqual(['resource', 'settler']);
  });

  it('paints a delivery flag IN FRONT of the ground drops on its cell, overriding id order', () => {
    // The flag holds the lower id, so id order would draw it behind the drop it shares a cell with.
    const scene = buildSpriteScene(
      snapshotOf([
        entity(3, 1, 1, { DeliveryFlag: {} }),
        entity(4, 1, 1, { Stockpile: { amounts: [[1, 1]] }, GroundDrop: {} }),
      ]),
    );
    const order = scene.filter((d) => d.kind === 'grounddrop' || d.kind === 'stockpile').map((d) => d.kind);
    expect(order).toEqual(['grounddrop', 'stockpile']);
  });

  it('paints a heap of goods under the flag on its cell and a settler a row behind it', () => {
    const scene = buildSpriteScene(
      snapshotOf([
        entity(3, 1, 0, { Settler: { tribe: 0 } }),
        entity(4, 1, 1, { DeliveryFlag: {} }),
        entity(5, 1, 1, { Stockpile: { amounts: [[1, 3]] } }),
      ]),
    );
    const order = scene.map((d) => d.ref);
    expect(order).toEqual([5, 3, 4]);
  });

  it('classifies buildings and resources, and skips a marker-less positioned entity', () => {
    const scene = buildSpriteScene(
      snapshotOf([
        entity(1, 0, 0, { Building: { buildingType: 5 } }),
        entity(2, 1, 1, { Resource: { goodType: 1 } }),
        entity(3, 2, 0, { PathFollow: { index: 0 } }), // no drawable marker
      ]),
    );
    const kinds = scene.map((d) => d.kind);
    expect(kinds.sort()).toEqual(['building', 'resource']);
  });
});
