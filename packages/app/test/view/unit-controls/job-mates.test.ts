import {
  GOOD_BOW_LONG,
  GOOD_BOW_SHORT,
  GOOD_SPEAR_IRON,
  GOOD_SWORD_LONG,
  GOOD_SWORD_SHORT,
} from '@open-northland/content/catalog/ids/index';
import {
  JOB_BUILDER,
  JOB_CIVILIST,
  JOB_COLLECTOR,
  JOB_HERO,
  JOB_HEROINE_BOW,
  JOB_HUNTER,
} from '@open-northland/content/catalog/jobs';
import type { ContentSet } from '@open-northland/data';
import type { EntityBounds } from '@open-northland/render';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { hero, settler, snapshotOf, soldier } from '../../../../world/test/support/snapshot.js';
import { jobMateArea, jobMatesIn } from '../../../src/view/unit-controls/job-mates.js';

const content = sandboxContent();
const UNARMED_HERO = 1;
const XENA = 5;

const drawn = (ref: number, x: number, y: number, box?: EntityBounds): Pickable => ({
  ref,
  x,
  y,
  kind: 'settler',
  box,
});

describe('double-click job mates', () => {
  const AREA = { minX: 600, minY: 700, maxX: 1400, maxY: 1300 };

  it('gathers the clicked trade whose sprite touches the area', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_BUILDER, null),
      settler(2, JOB_BUILDER, null),
      settler(3, JOB_COLLECTOR, null),
      settler(4, JOB_BUILDER, null),
      settler(5, JOB_BUILDER, null),
      settler(6, JOB_BUILDER, null),
    ]);
    const settlers = [
      drawn(1, 1000, 1040),
      drawn(2, 1400, 1300), // feet on the area's corner, no bounds
      drawn(3, 1010, 1010), // another trade
      drawn(4, 1450, 1000, { minX: 1430, minY: 930, maxX: 1470, maxY: 1000 }), // wholly past the side
      // Feet past the bottom, but drawn up a hill with its body inside.
      drawn(5, 1000, 1360, { minX: 980, minY: 1250, maxX: 1020, maxY: 1320 }),
      // 6 is a builder the frame did not draw, so it is no candidate at all
    ];

    expect(jobMatesIn(settlers, 1, AREA, snapshot, content)).toEqual([1, 2, 5]);
  });

  it('grows the screen by the same screen-px margin at every zoom', () => {
    const MARGIN = 96;
    const SCREEN = { width: 1280, height: 800 };
    for (const scale of [0.5, 1, 2]) {
      const camera = { offsetX: -100, offsetY: -50, scale };
      const area = jobMateArea(camera, SCREEN.width, SCREEN.height);
      const toScreenX = (x: number): number => x * scale + camera.offsetX;
      const toScreenY = (y: number): number => y * scale + camera.offsetY;
      expect([
        toScreenX(area.minX),
        toScreenX(area.maxX),
        toScreenY(area.minY),
        toScreenY(area.maxY),
      ]).toEqual([-MARGIN, SCREEN.width + MARGIN, -MARGIN, SCREEN.height + MARGIN]);
    }
  });

  it('keeps weapon families apart, joins their tiers, and keeps heroes and workers separate', () => {
    // The sandbox catalog holds no hero; the served content names every job one is played as `hero*`.
    const withHeroes: ContentSet = {
      ...content,
      jobs: content.jobs.flatMap((job) =>
        job.typeId === JOB_CIVILIST
          ? [
              job,
              {
                ...job,
                id: 'hero_unarmed',
                typeId: JOB_HERO,
                plays: { profession: JOB_HERO, hero: UNARMED_HERO },
              },
              {
                ...job,
                id: 'heroine_bow_xena',
                typeId: JOB_HEROINE_BOW,
                plays: { profession: JOB_HERO, hero: XENA },
              },
            ]
          : [job],
      ),
      heroes: [
        { typeId: UNARMED_HERO, id: 'unarmed', playedJob: JOB_HERO },
        { typeId: XENA, id: 'xena', playedJob: JOB_HEROINE_BOW, female: true },
      ],
    };
    const snapshot = snapshotOf(
      [
        hero(1, UNARMED_HERO),
        hero(2, XENA),
        soldier(3, GOOD_BOW_SHORT, null),
        soldier(4, GOOD_SWORD_SHORT, null),
        settler(5, JOB_BUILDER, null),
        soldier(6, GOOD_BOW_LONG, null),
        soldier(7, GOOD_SPEAR_IRON, null),
        soldier(8, GOOD_SWORD_LONG, null),
        settler(9, JOB_HUNTER, null),
      ].map((e) => ({
        ...e,
        components: { ...e.components, Settler: { ...(e.components.Settler as object), tribe: 1 } },
      })),
    );
    const settlers = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((ref) => drawn(ref, 900 + ref * 30, 1000));

    expect(jobMatesIn(settlers, 1, AREA, snapshot, withHeroes)).toEqual([1, 2]);
    expect(jobMatesIn(settlers, 3, AREA, snapshot, withHeroes)).toEqual([3, 6]);
    expect(jobMatesIn(settlers, 4, AREA, snapshot, withHeroes)).toEqual([4, 8]);
    expect(jobMatesIn(settlers, 7, AREA, snapshot, withHeroes)).toEqual([7]);
    expect(jobMatesIn(settlers, 9, AREA, snapshot, withHeroes)).toEqual([9]);
  });

  it('matches vehicles by type without gathering settlers or unknown entities', () => {
    const snapshot = snapshotOf([
      { id: 1, components: { Vehicle: { vehicleType: 5 } } },
      { id: 2, components: { Vehicle: { vehicleType: 5 } } },
      { id: 3, components: { Vehicle: { vehicleType: 1 } } },
      soldier(4, GOOD_BOW_SHORT, null),
      { id: 5, components: {} },
      { id: 6, components: {} },
    ]);
    const units = [1, 2, 3, 4, 5, 6].map((ref) => ({
      ...drawn(ref, 1000, 1000),
      kind: ref <= 3 ? ('vehicle' as const) : ('settler' as const),
    }));
    expect(jobMatesIn(units, 1, AREA, snapshot, content)).toEqual([1, 2]);
    expect(jobMatesIn(units, 3, AREA, snapshot, content)).toEqual([3]);
    expect(jobMatesIn(units, 5, AREA, snapshot, content)).toBeNull();
  });

  it('plays a soldier of a people that binds no weapon bare-handed, and respects tribe-scoped data', () => {
    const snapshot = snapshotOf(
      [GOOD_BOW_SHORT, GOOD_BOW_LONG, GOOD_SWORD_SHORT].map((weapon, i) => {
        const e = soldier(i + 1, weapon, null);
        return {
          ...e,
          components: { ...e.components, Settler: { ...(e.components.Settler as object), tribe: 2 } },
        };
      }),
    );
    const units = [1, 2, 3].map((ref) => drawn(ref, 1000, 1000));
    const weapons = content.weapons.filter((w) => w.tribeType === 1);
    expect(jobMatesIn(units, 1, AREA, snapshot, { ...content, weapons })).toEqual([1, 2, 3]);
    const archer = weapons.find((w) => w.goodType === GOOD_BOW_SHORT);
    const longbow = weapons.find((w) => w.goodType === GOOD_BOW_LONG);
    if (archer === undefined || longbow === undefined) throw new Error('missing bow fixtures');
    const scoped = {
      ...content,
      weapons: [
        ...weapons,
        { ...archer, tribeType: 2, mainType: 12 },
        { ...longbow, tribeType: 2, mainType: 13 },
      ],
    };
    expect(jobMatesIn(units, 1, AREA, snapshot, scoped)).toEqual([1]);
  });

  it('answers null for a click that did not land on a drawn settler', () => {
    const snapshot = snapshotOf([settler(1, JOB_BUILDER, null), settler(2, JOB_BUILDER, null)]);
    // 2 is selected but not drawn, like a settler picked through its house's door sign.
    expect(jobMatesIn([drawn(1, 1000, 1000)], 2, AREA, snapshot, content)).toBeNull();
  });
});
