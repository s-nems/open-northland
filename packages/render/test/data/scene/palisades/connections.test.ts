import { type Fixed, ONE, positionOfNode } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  palisadeLayoutOf,
  palisadePostOffsets,
  planShiftX,
} from '../../../../src/data/scene/palisades/connections.js';
import { palisadeColumnShiftX } from '../../../../src/data/scene/palisades/stagger.js';
import { buildSpriteScene, halfCellToScreenX } from '../../../../src/index.js';
import { snapshotOf } from '../../../support/fixtures.js';

/**
 * The largest centre-to-centre gap between repeated wall posts on the current half-cell projection.
 * The original wall draw inserts posts at one-third and two-thirds of a neighbouring edge; with the
 * recovered 68×38 px lattice its longest third is just under 13 px.
 */
const PALISADE_POST_SPACING_PX = 13;
function palisade(id: number, hx: number, hy: number, built: Fixed = ONE, gfxIndex = 691) {
  const position = positionOfNode(hx, hy);
  return {
    id,
    components: {
      Position: position,
      Palisade: { gfxIndex, tribe: 1, built },
      ...(built < ONE ? { UnderConstruction: {} } : {}),
    },
  };
}

function damagedPalisade(id: number, hx: number, hy: number, hitpoints: number) {
  const entity = palisade(id, hx, hy);
  return {
    ...entity,
    components: { ...entity.components, Health: { hitpoints, max: 100 } },
  };
}

describe('palisadePostOffsets', () => {
  it('draws the boundary footprint through its terminal and keeps it tied to its damaged post', () => {
    const base = damagedPalisade(1, 10, 5, 40);
    const extended = {
      ...base,
      components: {
        ...base.components,
        Palisade: {
          ...base.components.Palisade,
          walk: [
            { dx: 0, dy: 0 },
            { dx: -1, dy: -1 },
            { dx: 0, dy: -2 },
            { dx: -1, dy: -3 },
            { dx: 0, dy: -4 },
            { dx: -1, dy: -5 },
          ],
        },
      },
    };
    const drawn = buildSpriteScene(snapshotOf([extended]));
    expect(drawn[0]?.palisadePosts).toHaveLength(15);
    expect(drawn[0]?.palisadePosts?.at(-1)).toMatchObject({ dx: 0, dy: -95, builtPct: 40 });
    // The extension runs up the anchor's column, so anchor and posts stand in one straight line.
    expect(drawn[0]?.x).toBe(halfCellToScreenX(10, 5) + palisadeColumnShiftX(5));
    const posts = drawn[0]?.palisadePosts ?? [];
    expect(posts.every((post) => post.dx === 0)).toBe(true);
    expect(posts.every((post) => post.builtPct === 40)).toBe(true);
    for (let i = 0; i < posts.length; i++) {
      expect(Math.abs((posts[i]?.dy ?? 0) - (posts[i - 1]?.dy ?? 0))).toBeLessThanOrEqual(
        PALISADE_POST_SPACING_PX,
      );
    }
    expect(buildSpriteScene(snapshotOf([]))).toEqual([]);
    const site = { ...extended, components: { ...extended.components, UnderConstruction: {} } };
    expect(buildSpriteScene(snapshotOf([site]))[0]?.palisadePosts).toBeUndefined();
  });

  it('fills horizontal and diagonal half-cell edges with no span wider than a post body', () => {
    for (const [dx, dy] of [
      [34, 0],
      [34, 19],
      [-34, 19],
      [0, 19],
    ] as const) {
      const posts = palisadePostOffsets(dx, dy);
      const points = [{ dx: 0, dy: 0 }, ...posts, { dx, dy }];
      for (let i = 1; i < points.length; i++) {
        const from = points[i - 1];
        const to = points[i];
        expect(from).toBeDefined();
        expect(to).toBeDefined();
        if (from === undefined || to === undefined) continue;
        expect(Math.hypot(to.dx - from.dx, to.dy - from.dy)).toBeLessThanOrEqual(PALISADE_POST_SPACING_PX);
      }
    }
  });

  it('emits only interior posts, so endpoints remain tied to their own entities', () => {
    const posts = palisadePostOffsets(34, 0);
    expect(posts).toHaveLength(2);
    expect(posts[0]?.dx).toBeCloseTo(34 / 3);
    expect(posts[1]?.dx).toBeCloseTo(68 / 3);
    expect(posts.every((post) => post.dy === 0)).toBe(true);
    expect(palisadePostOffsets(0, 0)).toEqual([]);
  });

  it('joins every one of the six half-cell directions once, including a corner', () => {
    const centre = palisade(1, 10, 10);
    const neighbours = [
      palisade(2, 11, 10),
      palisade(3, 9, 10),
      palisade(4, 9, 9),
      palisade(5, 10, 9),
      palisade(6, 9, 11),
      palisade(7, 10, 11),
    ];
    const items = buildSpriteScene(snapshotOf([centre, ...neighbours]));
    expect(items).toHaveLength(7);
    const hub = items.find((item) => item.ref === 1);
    expect(hub?.kind).toBe('palisade');
    // Each edge's two posts split between its ends: the hub holds the one nearer it on all six.
    expect(hub?.palisadePosts).toHaveLength(6);
    // Six spokes and the six edges joining the ring, two posts each.
    expect(items.flatMap((item) => item.palisadePosts ?? [])).toHaveLength(24);
  });

  it('plans a line where its walls will stand among the standing ones, and a standing piece where it is', () => {
    const standing = snapshotOf([palisade(1, 10, 10), palisade(2, 11, 10)]);
    const row = palisadeLayoutOf(standing);
    const rowEnd = buildSpriteScene(standing).find((item) => item.ref === 2);
    // The row's end under the cursor, and a lone stake beside it that extends the row.
    expect(planShiftX([{ hx: 11, hy: 10 }], row)).toEqual([(rowEnd?.x ?? 0) - 11 * 34]);
    expect(planShiftX([{ hx: 12, hy: 10 }], row)).toEqual([0]);
    expect(planShiftX([{ hx: 12, hy: 10 }])).toEqual([0]);

    const column = palisadeLayoutOf(
      snapshotOf([palisade(1, 10, 8), palisade(2, 10, 9), palisade(3, 10, 10)]),
    );
    const extended = [
      { hx: 10, hy: 10 },
      { hx: 10, hy: 11 },
    ];
    expect(planShiftX(extended, column)).toEqual([palisadeColumnShiftX(10), palisadeColumnShiftX(11)]);
  });

  it('draws unfinished segments as ground markers and excludes them from wall connections', () => {
    const unclaimed = palisade(2, 1, 0, (ONE / 2) as Fixed);
    const claimed = palisade(3, 2, 0, (ONE / 2) as Fixed);
    (unclaimed.components as Record<string, unknown>).Palisade = {
      ...unclaimed.components.Palisade,
      reservation: null,
    };
    (claimed.components as Record<string, unknown>).Palisade = {
      ...claimed.components.Palisade,
      reservation: { builder: 40 },
    };
    const items = buildSpriteScene(snapshotOf([palisade(1, 0, 0), unclaimed, claimed]));
    expect(items.find((item) => item.ref === 2)?.palisadeSite).toBe('unclaimed');
    expect(items.find((item) => item.ref === 3)?.palisadeSite).toBe('claimed');
    expect(items.flatMap((item) => item.palisadePosts ?? [])).toEqual([]);
  });

  it('keeps the flag, and no heap, at a site whose wood is in until its strike raises the wall', () => {
    const stocked = palisade(2, 1, 0, 0 as Fixed);
    (stocked.components as Record<string, unknown>).Palisade = {
      ...stocked.components.Palisade,
      reservation: { builder: 40 },
    };
    (stocked.components as Record<string, unknown>).Stockpile = { amounts: [[5, 1]] };
    const items = buildSpriteScene(snapshotOf([palisade(1, 0, 0), stocked]));
    const item = items.find((drawn) => drawn.ref === 2);
    expect(item?.palisadeSite).toBe('claimed');
    expect(item?.goodType).toBeUndefined();
    expect(items.flatMap((drawn) => drawn.palisadePosts ?? [])).toEqual([]);
  });

  it('drops both adjoining edges when a corner post is removed', () => {
    const before = buildSpriteScene(snapshotOf([palisade(1, 0, 0), palisade(2, 1, 0), palisade(3, 1, 1)]));
    expect(before.flatMap((item) => item.palisadePosts ?? [])).toHaveLength(4);
    const after = buildSpriteScene(snapshotOf([palisade(1, 0, 0), palisade(3, 1, 1)]));
    expect(after.flatMap((item) => item.palisadePosts ?? [])).toEqual([]);
  });

  it('draws the outer posts a gate leaves standing on its terminals on their nodes, as the gate', () => {
    const gate = palisade(2, 10, 10, ONE, 697);
    const items = buildSpriteScene(
      snapshotOf([
        palisade(1, 8, 10),
        {
          ...gate,
          components: {
            ...gate.components,
            Palisade: {
              ...gate.components.Palisade,
              walk: [-2, -1, 0, 1, 2].map((dx) => ({ dx, dy: 0 })),
              gate: { open: false, counterpartGfxIndex: 701 },
            },
          },
        },
        palisade(3, 12, 10),
      ]),
    );
    for (const ref of [1, 2, 3]) {
      const x = items.find((item) => item.ref === ref)?.x ?? Number.NaN;
      expect(x % 34, `ref ${ref}`).toBe(0);
    }
  });

  it.each([
    {
      label: 'horizontal',
      gfxIndex: 697,
      walk: [
        { dx: -2, dy: 0 },
        { dx: -1, dy: 0 },
        { dx: 0, dy: 0 },
        { dx: 1, dy: 0 },
        { dx: 2, dy: 0 },
      ],
      outside: [
        { hx: 7, hy: 10 },
        { hx: 13, hy: 10 },
      ],
    },
    {
      label: 'falling diagonal',
      gfxIndex: 696,
      walk: [
        { dx: -1, dy: -2 },
        { dx: -1, dy: -1 },
        { dx: 0, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 1, dy: 2 },
      ],
      outside: [
        { hx: 8, hy: 7 },
        { hx: 11, hy: 13 },
      ],
    },
    {
      label: 'rising diagonal',
      gfxIndex: 698,
      walk: [
        { dx: 1, dy: -2 },
        { dx: 0, dy: -1 },
        { dx: 0, dy: 0 },
        { dx: -1, dy: 1 },
        { dx: -1, dy: 2 },
      ],
      outside: [
        { hx: 11, hy: 7 },
        { hx: 8, hy: 13 },
      ],
    },
  ])('joins outside walls to both $label gate terminals without filling the passage', (spec) => {
    const gate = palisade(2, 10, 10, ONE, spec.gfxIndex);
    const items = buildSpriteScene(
      snapshotOf([
        palisade(1, spec.outside[0]?.hx ?? 0, spec.outside[0]?.hy ?? 0),
        {
          ...gate,
          components: {
            ...gate.components,
            Palisade: {
              ...gate.components.Palisade,
              walk: spec.walk,
              gate: { open: false, counterpartGfxIndex: spec.gfxIndex + 4 },
            },
          },
        },
        palisade(3, spec.outside[1]?.hx ?? 0, spec.outside[1]?.hy ?? 0),
      ]),
    );
    expect(items.find((item) => item.ref === 1)?.palisadePosts).toHaveLength(3);
    expect(items.find((item) => item.ref === 2)?.palisadePosts).toBeUndefined();
    expect(items.find((item) => item.ref === 3)?.palisadePosts).toHaveLength(3);
    const collars = items.flatMap((item) => item.palisadePosts ?? []);
    expect(collars).toHaveLength(6);
    expect(collars.filter((post) => post.variantStep === 3)).toHaveLength(2);
  });

  it('leaves the collar off a gate terminal a wall still stands on, so no post is drawn twice', () => {
    const gate = damagedPalisade(20, 10, 10, 30);
    const walls = [6, 7, 8, 12, 13, 14].map((hx) => palisade(hx, hx, 10));
    const items = buildSpriteScene(
      snapshotOf([
        ...walls,
        {
          ...gate,
          components: {
            ...gate.components,
            Palisade: {
              ...gate.components.Palisade,
              gfxIndex: 697,
              walk: [-2, -1, 0, 1, 2].map((dx) => ({ dx, dy: 0 })),
              gate: { open: false, counterpartGfxIndex: 701 },
            },
          },
        },
      ]),
    );
    const posts = items.flatMap((item) => item.palisadePosts ?? []);
    // Two posts on each of the four wall edges, and none in the gate's damage state.
    expect(posts).toHaveLength(8);
    expect(posts.every((post) => post.builtPct === undefined)).toBe(true);
  });
});
