import {
  type BuildingLook,
  type BuildingType,
  buildingFootprintFor,
  buildingHitpointsFor,
  buildingLooks,
  contentJoins,
  sameFootprintCells,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/** The served lanes these checks read. */
interface ServedRows {
  readonly buildings: readonly Pick<
    BuildingType,
    'typeId' | 'id' | 'footprint' | 'hitpoints' | 'tribeVariants' | 'recordFootprints'
  >[];
  readonly tribes: readonly { readonly typeId: number; readonly id: string; readonly buildingSet?: string }[];
  readonly buildingSets: readonly { readonly id: string; readonly nation?: number }[];
  readonly buildingLooks: readonly BuildingLook[];
  readonly buildingBobs: readonly {
    readonly tribeId: number;
    readonly editName: string;
    readonly level: number;
    readonly typeId: number;
    readonly bmd: string;
    readonly paletteName: string;
    readonly bobId: number;
  }[];
  readonly buildingFlagPoints: readonly {
    readonly tribeId: number;
    readonly editName: string;
    readonly typeId: number;
    readonly level: number;
    readonly x: number;
    readonly y: number;
  }[];
}

/** The nations' own copies of the two wall records. The viking copy comes first under each name, so an
 *  original map cannot name these, and the walls set holds the viking copies only. */
const WALL_COPIES = ['frank', 'byzantine', 'saracen', 'egypt'].flatMap((tribe) =>
  ['Mur h', 'Mur V'].map((house) => `${tribe} ${house}`),
);

describe.runIf(hasRealIr())('the building sets over the served house table', () => {
  const rows = rawIrUnderTest() as ServedRows;
  const looks = buildingLooks(rows);
  const tribeSlug = new Map(rows.tribes.map((t) => [t.typeId, t.id]));
  const recordLevels = [
    ...new Map(rows.buildingBobs.map((b) => [`${b.tribeId}\u0000${b.editName}\u0000${b.level}`, b])).values(),
  ];

  it('reaches every house record at each level through exactly one look, but the wall copies', () => {
    const unreached: string[] = [];
    for (const { tribeId, editName, level, typeId } of recordLevels) {
      const reaching = rows.buildingLooks.filter(
        (look) =>
          look.record.tribeId === tribeId &&
          look.record.editName === editName &&
          look.typeId === typeId &&
          look.stageLevels.includes(level),
      );
      if (reaching.length === 0) unreached.push(`${tribeSlug.get(tribeId)} ${editName}`);
      else expect(reaching, `${editName} L${level}`).toHaveLength(1);
    }
    expect(unreached.sort()).toEqual([...WALL_COPIES].sort());
  });

  it('resolves every stage of every look back to the identity its record level gives', () => {
    for (const look of looks.sets.flatMap((set) => looks.looksOf(set.id))) {
      for (const [stage, level] of look.stageLevels.entries()) {
        const identity = looks.ofRecord(look.record.tribeId, look.record.editName, level);
        expect(identity, `${look.record.editName} L${level}`).toEqual({
          houseType: look.houseType,
          set: look.set,
          ...(look.variant === undefined ? {} : { variant: look.variant }),
          ...(stage === 0 ? {} : { stage }),
        });
        if (identity === undefined) continue;
        expect(looks.resolve(identity)).toMatchObject({
          typeId: look.typeId,
          tribeId: look.record.tribeId,
          editName: look.record.editName,
          level,
          stages: look.stageLevels.length,
        });
      }
    }
  });

  it('stands every look on the footprint and hit points the per-tribe lanes give its record', () => {
    const typeById = new Map(rows.buildings.map((b) => [b.typeId, b]));
    for (const look of rows.buildingLooks) {
      const name = `${look.set}/${look.typeId}#${look.variant ?? ''}`;
      const type = typeById.get(look.typeId);
      if (type === undefined) throw new Error(`${name} names no building row`);
      const { tribeId, editName } = look.record;
      const footprint = buildingFootprintFor(type, tribeId, editName);
      expect(look.footprint === undefined, `${name} footprint`).toBe(footprint === undefined);
      if (look.footprint !== undefined && footprint !== undefined)
        expect(sameFootprintCells(look.footprint, footprint), `${name} footprint`).toBe(true);
      expect(look.hitpoints, `${name} hitpoints`).toBe(buildingHitpointsFor(type, tribeId));
    }
  });

  it('stands every house name at a level as the first record of that name, as the name join does', () => {
    const joins = contentJoins(rows);
    for (const { tribeId, editName, level } of recordLevels) {
      const old = joins.buildingBob(editName, level);
      const identity = looks.ofRecord(tribeId, editName, level);
      if (identity === undefined) continue;
      const resolved = looks.resolve(identity);
      if ('miss' in resolved) throw new Error(`${editName} L${level} misses: ${resolved.miss}`);
      expect({ typeId: resolved.typeId, tribeId: resolved.tribeId }, `${editName} L${level}`).toEqual({
        typeId: old?.typeId,
        tribeId: old?.tribeId,
      });
    }
  });
});
