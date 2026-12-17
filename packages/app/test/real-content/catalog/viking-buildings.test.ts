import { VIKING, VIKING_BUILDINGS } from '@open-northland/content/catalog/buildings';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/**
 * Pins the committed viking-building catalog (the single source of truth for name → typeId) back to
 * the pipeline's real output so it cannot silently drift: every catalog entry must match ir.json's
 * building `id`, `kind`, bio-pattern, collect action and defence flags, and every catalog typeId must have a viking
 * `buildingBobs` row (a bound bob → "graphics in place"). The catalog's pure lookup tests live with the
 * fixture suite (`test/catalog/buildings.test.ts` of `packages/content`); this is their real-content half.
 */

interface IrBuilding {
  readonly typeId: number;
  readonly id: string;
  readonly kind: string;
  readonly buildOnBioPattern?: boolean;
  readonly collectAtomic?: number;
  readonly refillsOwnStock?: boolean;
  readonly prayerSite?: string;
  readonly canEnableDefenceMode?: boolean;
}
interface IrBuildingBob {
  readonly tribeId: number;
  readonly typeId: number;
}
interface Ir {
  readonly buildings: readonly IrBuilding[];
  readonly buildingBobs: readonly IrBuildingBob[];
}

describe.runIf(hasRealIr())('viking building catalog vs real IR', () => {
  it('matches ir.json building id, kind, collect action and placement/defence flags for every entry', () => {
    const ir = rawIrUnderTest() as Ir;
    const byTypeId = new Map(ir.buildings.map((b) => [b.typeId, b]));
    for (const cat of VIKING_BUILDINGS) {
      const real = byTypeId.get(cat.typeId);
      expect(real, `typeId ${cat.typeId} (${cat.id}) missing from ir.json`).toBeDefined();
      expect(real?.id, `id for typeId ${cat.typeId}`).toBe(cat.id);
      expect(real?.kind, `kind for ${cat.id}`).toBe(cat.kind);
      // The extracted `logicbuildonbiopattern`: exactly the well and hive.
      expect(real?.buildOnBioPattern ?? false, `bio-pattern flag for ${cat.id}`).toBe(
        cat.buildOnBioPattern === true,
      );
      // The engine's per-type shelf pick-up: the well pump and the hive pick-up, nothing else.
      expect(real?.collectAtomic, `collect atomic for ${cat.id}`).toBe(cat.collectAtomic);
      // The engine's self-filling stock: again the well and the hive.
      expect(real?.refillsOwnStock ?? false, `self-filling flag for ${cat.id}`).toBe(
        cat.refillsOwnStock === true,
      );
      // The engine's prayer sites: the temple and the headquarters.
      expect(real?.prayerSite, `prayer site for ${cat.id}`).toBe(cat.prayerSite);
      // The extracted `logicCanEnableDefenceMode`: exactly the headquarters, barracks and both towers.
      expect(real?.canEnableDefenceMode ?? false, `defence flag for ${cat.id}`).toBe(
        cat.canEnableDefenceMode === true,
      );
    }
  });

  it('every catalog typeId has a bound viking bob (graphics in place)', () => {
    const ir = rawIrUnderTest() as Ir;
    const boundTypeIds = new Set(ir.buildingBobs.filter((r) => r.tribeId === VIKING).map((r) => r.typeId));
    for (const cat of VIKING_BUILDINGS) {
      expect(boundTypeIds.has(cat.typeId), `${cat.id} (typeId ${cat.typeId}) has no buildingBobs row`).toBe(
        true,
      );
    }
  });
});
