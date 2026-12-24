import {
  type BuildingLook,
  type BuildingSet,
  type ContentSet,
  type CustomGraphic,
  type CustomPeople,
  customBuildingSetId,
  type PersonalNamePool,
  type TribeType,
} from '@open-northland/data';
import type { ContentIr } from '../ir/rows.js';
import { bmdFileName, customGraphicPath, isCustomGraphicFor, isCustomGraphicPath } from './sources.js';

export { customBuildingSetId };

/** Why a custom people could not be compiled completely. */
export interface CustomPeopleProblem {
  readonly people: string;
  readonly code: 'unknownBase' | 'unknownSource' | 'collision' | 'noLook';
  readonly message: string;
}

/** The content with a map's custom peoples compiled into normal content rows. */
export interface ResolvedCustomPeoples<Set extends ContentSet | null> {
  readonly ir: ContentIr;
  readonly content: Set;
  readonly problems: readonly CustomPeopleProblem[];
}

type LookRow = Pick<BuildingLook, 'set' | 'typeId' | 'record' | 'stageLevels'> & {
  readonly variant?: string | undefined;
  readonly mapOnly?: true | undefined;
};

/** The building types a content people may build: every non-map-only look of its set and the shared
 *  sets, each type once, in the content's order. */
export function buildableBuildingTypes(content: ContentSet, tribe: string): readonly number[] {
  const row = content.tribes.find((candidate) => candidate.id === tribe);
  if (row === undefined) return [];
  const sets = new Set<string>();
  if (row.buildingSet !== undefined) sets.add(row.buildingSet);
  for (const set of content.buildingSets) if (set.nation === undefined) sets.add(set.id);
  const types = new Set<number>();
  for (const look of content.buildingLooks) {
    if (sets.has(look.set) && look.mapOnly !== true) types.add(look.typeId);
  }
  return [...types].sort((a, b) => a - b);
}

interface TribeRowLike {
  readonly typeId?: number | undefined;
  readonly id?: string | undefined;
  readonly kind?: string | undefined;
  readonly buildingSet?: string | undefined;
  readonly permissions?:
    | {
        readonly job?: readonly number[] | undefined;
        readonly house?: readonly number[] | undefined;
        readonly good?: readonly number[] | undefined;
      }
    | undefined;
}

interface WeaponRowLike {
  readonly typeId?: number | undefined;
  readonly tribeType?: number | undefined;
  readonly goodType?: number | undefined;
  readonly jobType?: number | undefined;
  readonly id?: string | undefined;
}

interface TribeRows {
  readonly tribes: readonly TribeRowLike[];
  readonly jobs: readonly { readonly typeId?: number | undefined }[];
  readonly goods: readonly { readonly typeId?: number | undefined }[];
  readonly buildings: readonly {
    readonly typeId?: number | undefined;
    readonly upgradeTarget?: number | undefined;
  }[];
  readonly buildingSets: readonly BuildingSet[];
  readonly buildingLooks: readonly LookRow[];
  readonly weapons: readonly WeaponRowLike[];
  readonly buildingBobs: readonly NonNullable<ContentIr['buildingBobs']>[number][];
  readonly constructionLayers: readonly NonNullable<ContentIr['constructionLayers']>[number][];
  readonly buildingOverlays: readonly NonNullable<ContentIr['buildingOverlays']>[number][];
  readonly buildingDoors: readonly NonNullable<ContentIr['buildingDoors']>[number][];
  readonly buildingFlagPoints: readonly NonNullable<ContentIr['buildingFlagPoints']>[number][];
  readonly buildingSoldierFlagPoints: readonly NonNullable<ContentIr['buildingSoldierFlagPoints']>[number][];
  readonly buildingHolyFirePoints: readonly NonNullable<ContentIr['buildingHolyFirePoints']>[number][];
  readonly buildingLandscapeOverlays: readonly NonNullable<ContentIr['buildingLandscapeOverlays']>[number][];
  readonly buildingChimneyPoints: readonly NonNullable<ContentIr['buildingChimneyPoints']>[number][];
}

function findLook(
  rows: TribeRows,
  typeId: number,
  preferredSets: readonly string[],
): { set: string; row: LookRow } | undefined {
  const usable = rows.buildingLooks.filter((look) => look.typeId === typeId && look.mapOnly !== true);
  const pick = (set: string): LookRow | undefined =>
    usable.find((look) => look.set === set && look.variant === undefined) ??
    usable.find((look) => look.set === set);
  for (const set of preferredSets) {
    const row = pick(set);
    if (row !== undefined) return { set, row };
  }
  for (const set of rows.buildingSets) {
    const row = pick(set.id);
    if (row !== undefined) return { set: set.id, row };
  }
  return undefined;
}

function sourceSetOrder(
  rows: TribeRows,
  sourceTribe: string,
): { tribeId: number | undefined; sets: readonly string[] } {
  const source = rows.tribes.find((tribe) => tribe.id === sourceTribe);
  if (source === undefined) return { tribeId: undefined, sets: [] };
  const sets: string[] = [];
  if (source.buildingSet !== undefined) sets.push(source.buildingSet);
  for (const set of rows.buildingSets) {
    if (set.nation === source.typeId && !sets.includes(set.id)) sets.push(set.id);
  }
  for (const set of rows.buildingSets) {
    if (set.nation === undefined && !sets.includes(set.id)) sets.push(set.id);
  }
  if (sets.length === 0) for (const set of rows.buildingSets) sets.push(set.id);
  return { tribeId: source.typeId, sets };
}

/**
 * Adds the map's custom peoples to `ir` and `content` as ordinary content rows: a tribe, a building
 * set with cloned looks, copied job art, soldier bindings and personal-name pools. The base content
 * is not changed. A custom people with a bad base or a colliding id or number is left out and named
 * in `problems`.
 */
export function resolveCustomPeoples(
  ir: ContentIr,
  content: ContentSet | null,
  peoples: readonly CustomPeople[] | undefined,
): ResolvedCustomPeoples<ContentSet | null> {
  if (peoples === undefined || peoples.length === 0) return { ir, content, problems: [] };
  const problems: CustomPeopleProblem[] = [];
  const baseIrRows: TribeRows = {
    tribes: (ir.tribes ?? []) as TribeRows['tribes'],
    jobs: ir.jobs ?? [],
    goods: ir.goods ?? [],
    buildings: ir.buildings ?? [],
    buildingSets: ir.buildingSets ?? [],
    buildingLooks: ir.buildingLooks ?? [],
    weapons: (ir.weapons ?? []) as TribeRows['weapons'],
    buildingBobs: ir.buildingBobs ?? [],
    constructionLayers: ir.constructionLayers ?? [],
    buildingOverlays: ir.buildingOverlays ?? [],
    buildingDoors: ir.buildingDoors ?? [],
    buildingFlagPoints: ir.buildingFlagPoints ?? [],
    buildingSoldierFlagPoints: ir.buildingSoldierFlagPoints ?? [],
    buildingHolyFirePoints: ir.buildingHolyFirePoints ?? [],
    buildingLandscapeOverlays: ir.buildingLandscapeOverlays ?? [],
    buildingChimneyPoints: ir.buildingChimneyPoints ?? [],
  };
  const customIds = new Set(peoples.map((people) => people.id));
  const customTypeIds = new Set(peoples.map((people) => people.typeId));
  // A row already compiled by an earlier pass has both its custom slug and its custom number; any
  // other row is base content and a custom people may not take its slug or number.
  const compiledBefore = (tribe: TribeRowLike): boolean =>
    tribe.id !== undefined &&
    tribe.typeId !== undefined &&
    customIds.has(tribe.id) &&
    customTypeIds.has(tribe.typeId);
  const baseTribeIds = new Set(
    baseIrRows.tribes.flatMap((tribe) =>
      tribe.typeId === undefined || compiledBefore(tribe) ? [] : [tribe.typeId],
    ),
  );
  const baseTribeSlugs = new Set(
    baseIrRows.tribes.flatMap((tribe) => (tribe.id === undefined || compiledBefore(tribe) ? [] : [tribe.id])),
  );
  const customTribeIds: number[] = [];
  const customSlugs: string[] = [];
  const customSetIdsUsed: string[] = [];
  const newTribesIr: NonNullable<ContentIr['tribes']>[number][] = [];
  const newTribesContent: TribeType[] = [];
  const newSets: BuildingSet[] = [];
  const newLooks: BuildingLook[] = [];
  const newWeaponsIr: NonNullable<ContentIr['weapons']>[number][] = [];
  const newWeaponsContent: ContentSet['weapons'][number][] = [];
  const newJobGraphics: NonNullable<ContentIr['jobGraphics']>[number][] = [];
  const newBuildingBobs: NonNullable<ContentIr['buildingBobs']>[number][] = [];
  const newConstructionLayers: NonNullable<ContentIr['constructionLayers']>[number][] = [];
  const newBuildingOverlays: NonNullable<ContentIr['buildingOverlays']>[number][] = [];
  const newBuildingDoors: NonNullable<ContentIr['buildingDoors']>[number][] = [];
  const newBuildingFlagPoints: NonNullable<ContentIr['buildingFlagPoints']>[number][] = [];
  const newBuildingSoldierFlagPoints: NonNullable<ContentIr['buildingSoldierFlagPoints']>[number][] = [];
  const newBuildingHolyFirePoints: NonNullable<ContentIr['buildingHolyFirePoints']>[number][] = [];
  const newBuildingLandscapeOverlays: NonNullable<ContentIr['buildingLandscapeOverlays']>[number][] = [];
  const newBuildingChimneyPoints: NonNullable<ContentIr['buildingChimneyPoints']>[number][] = [];
  const newNames: PersonalNamePool[] = [];

  for (const people of peoples) {
    const baseSlug = people.base;
    const baseTribeIr = (ir.tribes ?? []).find((tribe) => tribe.id === baseSlug);
    const baseTribeContent = content?.tribes.find((tribe) => tribe.id === baseSlug);
    if (
      baseTribeIr === undefined ||
      baseTribeIr.typeId === undefined ||
      baseTribeIr.kind !== 'civilization' ||
      (content !== null && (baseTribeContent === undefined || baseTribeContent.kind !== 'civilization'))
    ) {
      problems.push({
        people: people.id,
        code: 'unknownBase',
        message: `base people "${baseSlug}" is not a content civilization`,
      });
      continue;
    }
    if (baseTribeIds.has(people.typeId) || baseTribeSlugs.has(people.id)) {
      problems.push({
        people: people.id,
        code: 'collision',
        message: `id "${people.id}" or type id ${people.typeId} is already a content people`,
      });
      continue;
    }
    if (customTribeIds.includes(people.typeId) || customSlugs.includes(people.id)) {
      problems.push({
        people: people.id,
        code: 'collision',
        message: `id "${people.id}" or type id ${people.typeId} is listed twice`,
      });
      continue;
    }
    const baseTypeId = baseTribeIr.typeId;
    const allJobs = baseIrRows.jobs.flatMap((job) => (job.typeId === undefined ? [] : [job.typeId]));
    const allGoods = baseIrRows.goods.flatMap((good) => (good.typeId === undefined ? [] : [good.typeId]));
    const allowed = [...new Set(people.buildings.allowed)];
    const setId = customBuildingSetId(people);
    const lookRows = baseIrRows;
    const baseSetOrder = sourceSetOrder(lookRows, baseSlug);
    const artLook = new Map<number, string>();
    const customLook = new Map<number, CustomGraphic>();
    for (const selection of people.buildings.looks) {
      if (selection.custom !== undefined) customLook.set(selection.typeId, selection.custom);
      else if (selection.tribe !== undefined) artLook.set(selection.typeId, selection.tribe);
    }
    const cloneRecordRows = <
      T extends {
        readonly tribeId: number;
        readonly typeId: number;
        readonly editName?: string | undefined;
      },
    >(
      rows: readonly T[] | undefined,
      source: { readonly tribeId: number; readonly editName: string },
      typeId: number,
    ): T[] =>
      (rows ?? [])
        .filter(
          (row) =>
            row.tribeId === source.tribeId && row.typeId === typeId && row.editName === source.editName,
        )
        .map((row) => ({ ...row, tribeId: people.typeId }));
    const cloneGraphicRows = (
      source: { readonly tribeId: number; readonly editName: string },
      typeId: number,
      graphic: CustomGraphic,
    ): void => {
      const remap = <T extends { readonly bmd: string }>(row: T): T =>
        isCustomGraphicFor(graphic, row.bmd) ? { ...row, bmd: customGraphicPath(graphic.asset) } : { ...row };
      for (const row of cloneRecordRows(lookRows.buildingBobs, source, typeId)) {
        newBuildingBobs.push(remap(row));
      }
      for (const row of cloneRecordRows(lookRows.constructionLayers, source, typeId)) {
        newConstructionLayers.push(remap(row));
      }
      for (const row of cloneRecordRows(lookRows.buildingOverlays, source, typeId)) {
        newBuildingOverlays.push(remap(row));
      }
      for (const row of cloneRecordRows(lookRows.buildingDoors, source, typeId)) {
        newBuildingDoors.push(remap(row));
      }
      for (const row of cloneRecordRows(lookRows.buildingFlagPoints, source, typeId)) {
        newBuildingFlagPoints.push(row);
      }
      for (const row of cloneRecordRows(lookRows.buildingSoldierFlagPoints, source, typeId)) {
        newBuildingSoldierFlagPoints.push(row);
      }
      for (const row of cloneRecordRows(lookRows.buildingHolyFirePoints, source, typeId)) {
        newBuildingHolyFirePoints.push(row);
      }
      for (const row of cloneRecordRows(lookRows.buildingLandscapeOverlays, source, typeId)) {
        newBuildingLandscapeOverlays.push(row);
      }
      const path = customGraphicPath(graphic.asset);
      for (const row of ir.buildingChimneyPoints ?? []) {
        if (isCustomGraphicFor(graphic, row.bmd)) newBuildingChimneyPoints.push({ ...row, bmd: path });
      }
    };
    const upgradeOf = new Map(
      lookRows.buildings.flatMap((building) =>
        building.typeId === undefined || building.upgradeTarget === undefined
          ? []
          : [[building.typeId, building.upgradeTarget] as const],
      ),
    );
    const clonedTypes = new Set<number>();
    const cloneLook = (typeId: number, sourceTribe: string, graphic?: CustomGraphic): boolean => {
      const source = sourceSetOrder(lookRows, sourceTribe);
      const found = findLook(lookRows, typeId, [...source.sets, ...baseSetOrder.sets]);
      if (found === undefined) return false;
      if (clonedTypes.has(typeId)) return true;
      const { set: _set, variant: _variant, mapOnly: _mapOnly, ...rest } = found.row;
      newLooks.push({
        ...rest,
        set: setId,
        typeId,
        ...(graphic === undefined ? {} : { record: { ...found.row.record, tribeId: people.typeId } }),
      });
      if (graphic !== undefined) cloneGraphicRows(found.row.record, typeId, graphic);
      clonedTypes.add(typeId);
      return true;
    };
    for (const typeId of allowed) {
      const graphic = customLook.get(typeId);
      const sourceTribe = graphic === undefined ? (artLook.get(typeId) ?? baseSlug) : baseSlug;
      if (!cloneLook(typeId, sourceTribe, graphic)) {
        problems.push({
          people: people.id,
          code: 'noLook',
          message: `building type ${typeId} has no look to copy`,
        });
        continue;
      }
      // Every tier above an allowed building needs a look in the same set, in case it is upgraded.
      let tier = upgradeOf.get(typeId);
      const seen = new Set<number>([typeId]);
      while (tier !== undefined && !seen.has(tier)) {
        seen.add(tier);
        cloneLook(tier, sourceTribe, customLook.get(tier));
        tier = upgradeOf.get(tier);
      }
    }
    newSets.push({ id: setId, nation: people.typeId });
    customSetIdsUsed.push(setId);

    const permissionsIr = {
      job: allJobs,
      house: allowed,
      good: allGoods,
    };
    const { permissions: _irPermissions, buildingSet: _irSet, ...irRest } = baseTribeIr;
    newTribesIr.push({
      ...irRest,
      typeId: people.typeId,
      id: people.id,
      name: people.name,
      kind: 'civilization',
      buildingSet: setId,
      permissions: permissionsIr,
    });

    if (baseTribeContent !== undefined) {
      const {
        monster: _monster,
        permissions: _permissions,
        buildingSet: _set,
        ...contentRest
      } = baseTribeContent;
      newTribesContent.push({
        ...contentRest,
        typeId: people.typeId,
        id: people.id,
        name: people.name,
        kind: 'civilization',
        buildingSet: setId,
        permissions: permissionsIr,
      });
    }

    // Soldier classes and weapons follow the base people.
    const baseWeaponsIr = (ir.weapons ?? []).filter((weapon) => weapon.tribeType === baseTypeId);
    for (const weapon of baseWeaponsIr) {
      newWeaponsIr.push({ ...weapon, tribeType: people.typeId });
    }
    if (content !== null) {
      for (const weapon of content.weapons.filter((row) => row.tribeType === baseTypeId)) {
        newWeaponsContent.push({ ...weapon, tribeType: people.typeId });
      }
    }

    // Settler art: copy the chosen source people's job graphics, falling back to the base people's.
    // Custom settler graphics keep the base people's job layout and replace matching `.bmd` files.
    const artSource =
      people.settlerArt.graphics !== undefined ? people.base : (people.settlerArt.tribe ?? people.base);
    const artSourceRow = baseIrRows.tribes.find((tribe) => tribe.id === artSource);
    const artSourceId = artSourceRow?.typeId;
    if (artSourceId === undefined) {
      problems.push({
        people: people.id,
        code: 'unknownSource',
        message: `settler art people "${artSource}" is not in the content`,
      });
    }
    const settlerGraphics = new Map<string, CustomGraphic>();
    for (const graphic of people.settlerArt.graphics ?? []) {
      settlerGraphics.set(bmdFileName(graphic.source).toLowerCase(), graphic);
    }
    const remapSettler = (bmd: string): string => {
      const graphic = settlerGraphics.get(bmdFileName(bmd).toLowerCase());
      return graphic === undefined ? bmd : customGraphicPath(graphic.asset);
    };
    const artRows = ir.jobGraphics ?? [];
    const rowsByTribe = new Map<number, Map<number, (typeof artRows)[number]>>();
    for (const row of artRows) {
      let rows = rowsByTribe.get(row.tribe);
      if (rows === undefined) {
        rows = new Map();
        rowsByTribe.set(row.tribe, rows);
      }
      if (!rows.has(row.job)) rows.set(row.job, row);
    }
    const sourceJobs = rowsByTribe.get(artSourceId ?? baseTypeId) ?? new Map();
    const baseJobs = rowsByTribe.get(baseTypeId) ?? new Map();
    const slotTribes = new Map<string, number>();
    for (const slot of people.settlerArt.slots ?? []) {
      if (slot.tribe === undefined) continue;
      const row = baseIrRows.tribes.find((tribe) => tribe.id === slot.tribe);
      if (row?.typeId === undefined) {
        problems.push({
          people: people.id,
          code: 'unknownSource',
          message: `settler art people "${slot.tribe}" is not in the content`,
        });
      } else {
        slotTribes.set(slot.tribe, row.typeId);
      }
    }
    const slotsByJob = new Map<string, NonNullable<typeof people.settlerArt.slots>[number]>();
    for (const slot of people.settlerArt.slots ?? []) {
      slotsByJob.set(`${slot.job}:${slot.part}`, slot);
    }
    const jobsWithGraphics = new Set([
      ...jobsWithGraphicOrder(artRows, artSourceId ?? baseTypeId),
      ...sourceJobs.keys(),
      ...baseJobs.keys(),
    ]);
    for (const job of jobsWithGraphics) {
      const source = sourceJobs.get(job) ?? baseJobs.get(job);
      if (source === undefined) continue;
      const baseRow = baseJobs.get(job) ?? source;
      const bodySlot = slotsByJob.get(`${job}:body`);
      const headSlot = slotsByJob.get(`${job}:head`);
      const bodySlotTribe = bodySlot?.tribe === undefined ? undefined : slotTribes.get(bodySlot.tribe);
      const headSlotTribe = headSlot?.tribe === undefined ? undefined : slotTribes.get(headSlot.tribe);
      const bodyRow =
        bodySlot === undefined
          ? source
          : bodySlotTribe === undefined
            ? baseRow
            : (rowsByTribe.get(bodySlotTribe)?.get(job) ?? baseRow);
      const headRow =
        headSlot === undefined
          ? source
          : headSlotTribe === undefined
            ? baseRow
            : (rowsByTribe.get(headSlotTribe)?.get(job) ?? baseRow);
      const customBody = bodySlot?.graphics?.[0];
      const customHeads = headSlot?.graphics ?? [];
      // A slot entry overrides the legacy file map for its part, including a pinned base slot; only a
      // job without a slot keeps the legacy remap.
      const body =
        customBody !== undefined
          ? customGraphicPath(customBody.asset)
          : bodySlot === undefined
            ? remapSettler(bodyRow.body)
            : bodyRow.body;
      const shadowRow = customBody === undefined ? bodyRow : baseRow;
      const shadowBody =
        shadowRow.shadowBody === undefined
          ? undefined
          : bodySlot === undefined
            ? remapSettler(shadowRow.shadowBody)
            : shadowRow.shadowBody;
      const heads =
        customHeads.length > 0
          ? customHeads.map((graphic) => customGraphicPath(graphic.asset))
          : headSlot === undefined
            ? headRow.heads.map(remapSettler)
            : headRow.heads;
      const paletteSource =
        bodySlotTribe !== undefined || headSlotTribe !== undefined ? (bodyRow ?? headRow) : source;
      newJobGraphics.push({
        ...paletteSource,
        tribe: people.typeId,
        job,
        body,
        ...(shadowBody === undefined ? {} : { shadowBody }),
        heads,
      });
    }

    // Personal-name pools: copied from the source people or authored by the map.
    if (content !== null) {
      const namesSourceRow = baseIrRows.tribes.find(
        (tribe) => tribe.id === (people.names.kind === 'source' ? people.names.tribe : baseSlug),
      );
      if (people.names.kind === 'source' && namesSourceRow === undefined) {
        problems.push({
          people: people.id,
          code: 'unknownSource',
          message: `name list people "${people.names.tribe}" is not in the content`,
        });
      }
      const sourceId = namesSourceRow?.typeId ?? baseTypeId;
      const poolOf = (sex: 'male' | 'female', from: number): string[] | undefined => {
        const pools = content.personalNames.filter((pool) => pool.tribe === from);
        return (pools.find((pool) => pool.sex === sex) ?? pools.find((pool) => pool.sex === 'neutral'))
          ?.names;
      };
      const male =
        people.names.kind === 'own'
          ? people.names.male
          : (poolOf('male', sourceId ?? baseTypeId) ?? poolOf('male', baseTypeId));
      const female =
        people.names.kind === 'own'
          ? people.names.female
          : (poolOf('female', sourceId ?? baseTypeId) ?? poolOf('female', baseTypeId));
      if (male !== undefined && female !== undefined) {
        newNames.push(
          { id: `${people.id}-male`, tribe: people.typeId, sex: 'male', names: [...male] },
          { id: `${people.id}-female`, tribe: people.typeId, sex: 'female', names: [...female] },
        );
      } else {
        problems.push({
          people: people.id,
          code: 'unknownSource',
          message: 'the chosen name list has no male and female names',
        });
      }
    }
    customTribeIds.push(people.typeId);
    customSlugs.push(people.id);
  }

  const customIdSet = new Set(customSlugs);
  const customTypeIdSet = new Set(customTribeIds);
  const customSetIdSet = new Set(customSetIdsUsed);
  const irOut: ContentIr = {
    ...ir,
    tribes: [
      ...(baseIrRows.tribes.filter(
        (tribe) =>
          !customIdSet.has(tribe.id ?? '') &&
          (tribe.typeId === undefined || !customTypeIdSet.has(tribe.typeId)),
      ) as NonNullable<ContentIr['tribes']>),
      ...newTribesIr,
    ],
    weapons: [
      ...(baseIrRows.weapons.filter(
        (weapon) => weapon.tribeType === undefined || !customTypeIdSet.has(weapon.tribeType),
      ) as NonNullable<ContentIr['weapons']>),
      ...newWeaponsIr,
    ],
    jobGraphics: [
      ...(ir.jobGraphics ?? []).filter((row) => !customTypeIdSet.has(row.tribe)),
      ...newJobGraphics,
    ],
    buildingBobs: [
      ...(ir.buildingBobs ?? []).filter(
        (row) => !customTypeIdSet.has(row.tribeId) && !isCustomGraphicPath(row.bmd),
      ),
      ...newBuildingBobs,
    ],
    constructionLayers: [
      ...(ir.constructionLayers ?? []).filter(
        (row) => !customTypeIdSet.has(row.tribeId) && !isCustomGraphicPath(row.bmd),
      ),
      ...newConstructionLayers,
    ],
    buildingOverlays: [
      ...(ir.buildingOverlays ?? []).filter(
        (row) => !customTypeIdSet.has(row.tribeId) && !isCustomGraphicPath(row.bmd),
      ),
      ...newBuildingOverlays,
    ],
    buildingDoors: [
      ...(ir.buildingDoors ?? []).filter(
        (row) => !customTypeIdSet.has(row.tribeId) && !isCustomGraphicPath(row.bmd),
      ),
      ...newBuildingDoors,
    ],
    buildingFlagPoints: [
      ...(ir.buildingFlagPoints ?? []).filter((row) => !customTypeIdSet.has(row.tribeId)),
      ...newBuildingFlagPoints,
    ],
    buildingSoldierFlagPoints: [
      ...(ir.buildingSoldierFlagPoints ?? []).filter((row) => !customTypeIdSet.has(row.tribeId)),
      ...newBuildingSoldierFlagPoints,
    ],
    buildingHolyFirePoints: [
      ...(ir.buildingHolyFirePoints ?? []).filter((row) => !customTypeIdSet.has(row.tribeId)),
      ...newBuildingHolyFirePoints,
    ],
    buildingLandscapeOverlays: [
      ...(ir.buildingLandscapeOverlays ?? []).filter((row) => !customTypeIdSet.has(row.tribeId)),
      ...newBuildingLandscapeOverlays,
    ],
    buildingChimneyPoints: [
      ...(ir.buildingChimneyPoints ?? []).filter((row) => !isCustomGraphicPath(row.bmd)),
      ...newBuildingChimneyPoints,
    ],
    buildingSets: [
      ...baseIrRows.buildingSets.filter(
        (set) => !customSetIdSet.has(set.id) && !isSetOfCustomSlug(set.id, customSlugs),
      ),
      ...newSets,
    ],
    buildingLooks: [...baseIrRows.buildingLooks.filter((look) => !customSetIdSet.has(look.set)), ...newLooks],
  };

  if (content === null) {
    return { ir: irOut, content: null, problems };
  }
  const contentOut: ContentSet = {
    ...content,
    tribes: [
      ...content.tribes.filter((tribe) => !customIdSet.has(tribe.id) && !customTypeIdSet.has(tribe.typeId)),
      ...newTribesContent,
    ],
    weapons: [
      ...content.weapons.filter(
        (weapon) => weapon.tribeType === undefined || !customTypeIdSet.has(weapon.tribeType),
      ),
      ...newWeaponsContent,
    ],
    buildingSets: [
      ...content.buildingSets.filter(
        (set) => !customSetIdSet.has(set.id) && !isSetOfCustomSlug(set.id, customSlugs),
      ),
      ...newSets,
    ],
    buildingLooks: [...content.buildingLooks.filter((look) => !customSetIdSet.has(look.set)), ...newLooks],
    personalNames: [
      ...content.personalNames.filter(
        (pool) =>
          !customTypeIdSet.has(pool.tribe) &&
          !customSlugs.some((id) => pool.id === `${id}-male` || pool.id === `${id}-female`),
      ),
      ...newNames,
    ],
  };
  return { ir: irOut, content: contentOut, problems };
}

/** Existing generated set ids of custom peoples no longer in the map are left out as well. */
function isSetOfCustomSlug(set: string, slugs: readonly string[]): boolean {
  if (!set.startsWith('custom_')) return false;
  return slugs.some((slug) => set.startsWith(`custom_${slug.replace(/-/g, '_')}_`));
}

function jobsWithGraphicOrder(rows: NonNullable<ContentIr['jobGraphics']>, tribe: number): number[] {
  return rows.filter((row) => row.tribe === tribe).map((row) => row.job);
}
