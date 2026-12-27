import { fx } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import {
  type AdminEntityPickerDeps,
  createAdminEntityPicker,
} from '../../../src/view/admin-debug/entity-picker.js';

const FRONT = 1;
const BEHIND = 2;
/** Drawn bounds both houses share, so every press lands on the two of them. */
const BOUNDS = { minX: 0, minY: 0, maxX: 400, maxY: 400 };
const AT = 200;

it('picks the house in front, and the one behind it through the see-through view', () => {
  const house = (id: number, row: number) => ({
    id,
    components: { Building: {}, Position: { x: fx.fromInt(3), y: fx.fromInt(row) } },
  });
  const snapshot = snapshotOf([house(FRONT, 6), house(BEHIND, 4)]);
  const pick = (seeThrough: boolean): number | null =>
    createAdminEntityPicker({
      host: { snapshot: () => snapshot },
      app: { screen: { width: 800, height: 600 } },
      camera: { camera: () => ({ offsetX: 0, offsetY: 0, scale: 1 }) },
      toScreen: (x: number, y: number) => ({ x, y }),
      boundsOf: () => BOUNDS,
      pixelHitOf: () => undefined,
      seeThrough: () => seeThrough,
    } as unknown as AdminEntityPickerDeps)(AT, AT, 'building');
  expect(pick(false)).toBe(FRONT);
  expect(pick(true)).toBe(BEHIND);
});
