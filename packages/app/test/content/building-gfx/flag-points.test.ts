import { describe, expect, it } from 'vitest';
import { GARRISON_FINIALS, PLACED_GARRISON_MASTS } from '../../../src/catalog/building-tweaks.js';
import { lookSignAnchors } from '../../../src/content/building-gfx/flag-points.js';
import type { LookSource } from '../../../src/content/building-gfx/look-art.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';

const WONDERS = 5;
const PYRAMID = 53;
const RECORD = 'wonder pyramid';

describe('lookSignAnchors', () => {
  const ir: ContentIr = {
    buildingFlagPoints: [
      { tribeId: WONDERS, typeId: PYRAMID, level: 0, x: 250, y: -156, editName: RECORD },
      { tribeId: WONDERS, typeId: PYRAMID, level: 1, x: 11, y: 37, editName: RECORD },
    ],
  };
  const PYRAMID_LOOK = 0;
  const BARE_LOOK = 1;
  const source = (stageLevels: number[], editName = RECORD): LookSource => ({
    typeId: PYRAMID,
    record: { tribeId: WONDERS, editName },
    stageLevels,
    level: 0,
  });
  const anchorsOf = lookSignAnchors(ir, [source([0, 1, 2]), source([0], 'wonder sphinx')]);

  it("plants the sign at the point the record authors on the stage's own body", () => {
    expect(anchorsOf(PYRAMID_LOOK, 0).flagPoint).toEqual({ x: 250, y: -156 });
    expect(anchorsOf(PYRAMID_LOOK, 1).flagPoint).toEqual({ x: 11, y: 37 });
  });

  it("takes the record's top point for a stage it authors none at, and for a level-less ask", () => {
    expect(anchorsOf(PYRAMID_LOOK, 2).flagPoint).toEqual({ x: 11, y: 37 });
    expect(anchorsOf(PYRAMID_LOOK, undefined).flagPoint).toEqual({ x: 11, y: 37 });
  });

  it("borrows no other record's point for a look whose record authors none", () => {
    expect(anchorsOf(BARE_LOOK, 0)).toEqual({});
  });

  it('flies a garrison flag from the placed mast of a tower record that authors none', () => {
    const SARACEN = 4;
    const VIKING = 1;
    const TOWER = 40;
    const SARACEN_TOWER = 'saracen tower';
    const authored = { tribeId: VIKING, typeId: TOWER, level: 0, x: -6, y: -239, editName: SARACEN_TOWER };
    const tower = (tribeId: number): LookSource => ({
      typeId: TOWER,
      record: { tribeId, editName: SARACEN_TOWER },
      stageLevels: [0],
      level: 0,
    });
    // The viking record reuses the name only to prove an authored mast outranks a placed one.
    const masts = lookSignAnchors({ buildingSoldierFlagPoints: [authored] }, [tower(SARACEN), tower(VIKING)]);
    expect(masts(0, 0).mastPoint).toEqual({
      ...PLACED_GARRISON_MASTS.get(SARACEN_TOWER),
      replaces: GARRISON_FINIALS.get(SARACEN_TOWER),
    });
    expect(masts(1, 0).mastPoint).toEqual({
      x: authored.x,
      y: authored.y,
      replaces: GARRISON_FINIALS.get(SARACEN_TOWER),
    });
  });
});
