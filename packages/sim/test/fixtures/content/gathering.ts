/** The part of a goods row the gathering join reads. */
interface GatheredGood {
  readonly typeId: number;
  readonly id: string;
  readonly atomics?: { readonly harvest?: number | undefined };
  readonly gathering?: { readonly bioLandscape?: boolean } | undefined;
}

interface HarvestStage {
  readonly good: number;
  readonly landscapeType: number;
  readonly gfxIndices: readonly number[];
}

/** `goods` harvested from the landscapes of `stages`, and the pipeline rows that restate them, which
 *  content validation holds to the goods. */
export function withHarvestStages<Good extends GatheredGood>(
  goods: readonly Good[],
  stages: readonly HarvestStage[],
) {
  const landscapes = new Map(stages.map((stage) => [stage.good, stage.landscapeType]));
  return {
    goods: goods.map((good) => {
      const harvest = landscapes.get(good.typeId);
      return harvest === undefined ? good : { ...good, gathering: { ...good.gathering, harvest } };
    }),
    gatheringPipeline: stages.map(({ good: goodType, landscapeType, gfxIndices }) => {
      const good = goods.find((row) => row.typeId === goodType);
      if (good === undefined) throw new Error(`no fixture good ${goodType}`);
      return {
        goodType,
        goodId: good.id,
        harvestAtomic: good.atomics?.harvest,
        bioLandscape: good.gathering?.bioLandscape,
        harvest: { landscapeType, gfxIndices },
      };
    }),
  };
}
