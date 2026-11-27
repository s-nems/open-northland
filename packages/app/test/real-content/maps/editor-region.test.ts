import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mapLobbySlots } from '@open-northland/data';
import {
  BriefingDocument,
  encodeTerrain,
  type MapFiles,
  MetaDocument,
  ScriptDocument,
  StringsDocument,
  TerrainDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import {
  decodedTerrainOf,
  halfTurnedRegion,
  holdsNode,
  IN_SET,
  type MapModel,
  type MapScopeModel,
  mirroredRegion,
  NO_OWNER,
  openMapModel,
  placedBox,
  placeFits,
  placeNear,
  placeOfCells,
  quarterTurnedRegion,
  type Region,
  type RegionPlace,
  stepsOfNode,
} from '@open-northland/editor/model';
import { headquartersOf } from '@open-northland/editor/players';
import {
  beginFill,
  commitRegionEdit,
  copyRegion,
  fillCount,
  groundCounts,
  planRegionEdit,
  type SelectionFill,
} from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import { nodeOfPosition } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  decodeTerrainDocument,
  lowerMapScript,
  lowerMapTerrain,
  mapContentNamesOf,
} from '../../../src/content/map/loader.js';
import { mapFetch } from '../../../src/content/map-source/index.js';
import { loadMapDocuments } from '../../../src/entries/editor/save/documents.js';
import { playerChoices } from '../../../src/entries/editor/stages/players/choices.js';
import { groundRulesOf } from '../../../src/entries/editor/view/scene.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import {
  isBuilding,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  positionOf,
} from '../../../src/game/snapshot/index.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * A village of a served map copied as a region: a mirror twice and a half turn twice give it back
 * exactly, and pasted elsewhere, as it is and turned by half, the map reads as before and the game's full
 * load of it stands the pasted village. Copied on one map and pasted on another, as it is and turned a
 * quarter, it leaves out what belongs to a seat the other map lacks, and that map reads and plays too.
 * Filled with a land ground or one height, or with its commonest ground replaced over the whole map, it
 * reads as before and the game still stands every unit it stood.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => ({
  ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
  mapFetch: async () => async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file, 'utf8')) : new Response(null, { status: 404 });
  },
}));

/** The map with the longest script, a campaign map with sub-maps and roads, a siege map with heroes,
 *  and the map of 250 x 250 with the most road. */
const SAMPLE_MAPS = ['walhalla', 'wonder-campaign_03_03', 'specjalna_forteca_ragnarok', 'boso_przez_swiat'];
const SAMPLE_TIMEOUT_MS = 600_000;
/** How many cells the village reaches round its headquarters each way, and a region round a road, a
 *  wall or a shoal. */
const VILLAGE_CELLS = 12;
const FEATURE_CELLS = 6;
/** A thing each sample map holds that a region carries besides its village. */
const FEATURES_OF = {
  walhalla: 'fish',
  'wonder-campaign_03_03': 'roads',
  specjalna_forteca_ragnarok: 'owned',
  boso_przez_swiat: 'roads',
} as const;
/** Where the tests try to paste, as shares of the map's lattice, in turn. */
const DROPS = [
  [0.5, 0.5],
  [0.3, 0.7],
  [0.7, 0.3],
  [0.25, 0.25],
  [0.75, 0.75],
] as const;

async function openSample(mapId: string) {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const loaded = await loadMapDocuments(mapId, names, await mapFetch(mapId));
  if (loaded.map === null) throw new Error(`${mapId} does not open in the editor`);
  return { ir, names, model: openMapModel(loaded.map, loaded.assets) };
}

const scopeTexts = (scope: MapScopeModel) => ({
  terrain: writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(scope.terrain))),
  script: writeMapDocument(ScriptDocument, scope.script),
  strings: writeMapDocument(StringsDocument, scope.strings),
  briefing: writeMapDocument(BriefingDocument, scope.briefing),
});

function filesOf(model: MapModel): MapFiles & { readonly copy: 'whole' } {
  return {
    copy: 'whole',
    documents: { ...scopeTexts(model.main), meta: writeMapDocument(MetaDocument, model.meta) },
    subMaps: new Map([...model.subMaps].map(([id, scope]) => [id, scopeTexts(scope)])),
    assets: null,
  };
}

/** Why the map's files are refused, by reason alone: a paste moves the units' places in their list. */
function refusalsOf(model: MapModel, names: Parameters<typeof validateMap>[1]): string[] {
  const read = validateMap(filesOf(model), names);
  return read.ok ? [] : [...new Set(read.refusals.map((refusal) => refusal.reason))].sort();
}

function kindOf(entity: Parameters<typeof positionOf>[0]): string {
  if (isBuilding(entity)) return 'building';
  if (isVehicle(entity)) return 'vehicle';
  if (isSignpost(entity)) return 'signpost';
  if (isWildlife(entity)) return 'animal';
  return isSettler(entity) ? 'person' : 'other';
}

/** Every unit of the game's full load of the model's documents, as the game reads their text, as
 *  `kind hx,hy`. */
async function stoodUnits(model: MapModel, ir: ContentIr): Promise<Set<string>> {
  const { merge } = await loadContentUnderTest();
  const texts = scopeTexts(model.main);
  const lowered = lowerMapScript(ScriptDocument.parse(JSON.parse(texts.script)), ir, {
    strings: model.main.strings,
    meta: model.meta,
  });
  const { sim } = buildMapWorldFromInputs({
    map: lowerMapTerrain(decodeTerrainDocument(JSON.parse(texts.terrain)), ir),
    ir,
    script: lowered.script,
    entities: lowered.entities,
    content: merge.content,
    session: mapSession(
      new URLSearchParams({ player: 'observer', seed: '1' }),
      lowered.script === null ? [] : mapLobbySlots(lowered.script),
    ),
    missions: false,
    save: null,
  });
  return new Set(
    sim.snapshot().entities.flatMap((entity) => {
      const at = positionOf(entity);
      if (at === undefined) return [];
      const node = nodeOfPosition(at.x, at.y);
      return [`${kindOf(entity)} ${node.hx},${node.hy}`];
    }),
  );
}

/** The cells within `reach` of node `(hx, hy)` each way, inside the map. */
function boxAround(
  hx: number,
  hy: number,
  reach: number,
  size: { readonly width: number; readonly height: number },
) {
  const clamp = (value: number, last: number) => Math.min(Math.max(value, 0), last);
  const [column, row] = [Math.floor(hx / 2), Math.floor(hy / 2)];
  return {
    minCol: clamp(column - reach, size.width - 1),
    maxCol: clamp(column + reach, size.width - 1),
    minRow: clamp(row - reach, size.height - 1),
    maxRow: clamp(row + reach, size.height - 1),
  };
}

/** The first place of {@link DROPS} where `region` fits on the model's main map. */
function dropOf(model: MapModel, region: Region) {
  const { terrain } = model.main;
  const place = DROPS.map(([x, y]) =>
    placeNear(region, Math.round(2 * terrain.width * x), Math.round(2 * terrain.height * y)),
  ).find((at) => placeFits(region, at, terrain));
  if (place === undefined) throw new Error('the region fits nowhere');
  return place;
}

/** What the nodes `region` holds at `place` carry: road nodes, owned objects and shoals. */
function carried(model: MapModel, region: Region, place: RegionPlace) {
  const { terrain } = model.main;
  const nodeWidth = 2 * terrain.width;
  let [roads, owned] = [0, 0];
  const box = placedBox(region, place);
  for (let hy = 2 * box.minRow; hy <= 2 * box.maxRow; hy++) {
    for (let hx = Math.max(0, 2 * box.minCol - 1); hx <= Math.min(nodeWidth - 1, 2 * box.maxCol + 2); hx++) {
      if (!holdsNode(region, ...stepsOfNode(place, hx, hy))) continue;
      if (terrain.lanes.roads[hy * nodeWidth + hx] === IN_SET) roads++;
      if (terrain.lanes.objectOwner[hy * nodeWidth + hx] !== NO_OWNER) owned++;
    }
  }
  const fish = terrain.fish.filter((shoal) =>
    holdsNode(region, ...stepsOfNode(place, shoal.hx, shoal.hy)),
  ).length;
  return { roads, owned, fish };
}

describe.skipIf(!hasRealIr())('a region of a served map', () => {
  it.each(SAMPLE_MAPS)(
    '%s: a village mirrors and turns back exactly, and pasted elsewhere the map reads and plays',
    async (mapId) => {
      const { ir, names, model } = await openSample(mapId);
      const { merge } = await loadContentUnderTest();
      const { isHeadquarters } = playerChoices(merge.content, {
        content: (_kind, slug) => slug,
        stance: (stance) => stance,
      });
      const rules = groundRulesOf(ir);
      const { terrain, script } = model.main;
      const seat = script.seats.find((entry) => headquartersOf(script.units, entry.seat, isHeadquarters));
      const headquarters = seat && headquartersOf(script.units, seat.seat, isHeadquarters);
      if (headquarters === undefined) throw new Error(`${mapId} has no headquarters`);
      const region = copyRegion(
        model.main,
        boxAround(headquarters.hx, headquarters.hy, VILLAGE_CELLS, terrain),
        rules,
      );
      expect(region.units.length).toBeGreaterThan(0);
      for (const axis of ['horizontal', 'vertical'] as const)
        expect(mirroredRegion(mirroredRegion(region, axis), axis)).toEqual(region);
      expect(halfTurnedRegion(halfTurnedRegion(region))).toEqual(region);

      const refusedBefore = refusalsOf(model, names);
      const original = filesOf(model);
      const history = createHistory();
      const paste = (pasted: Region) => {
        const edit = planRegionEdit(
          model,
          null,
          { region: pasted, from: null, to: dropOf(model, pasted), objects: true },
          rules,
          isHeadquarters,
        );
        if ('refused' in edit) throw new Error(`${mapId}: the paste is refused: ${edit.refused}`);
        commitRegionEdit(model, history, rules, edit);
        expect(refusalsOf(model, names)).toEqual(refusedBefore);
        return edit;
      };
      for (const pasted of [region, halfTurnedRegion(region)]) {
        const edit = paste(pasted);
        // The game stands every pasted building, person, cart and signpost on its node.
        const stood = await stoodUnits(model, ir);
        const missing = edit.script.units
          .slice(-edit.region.units.length)
          .filter((unit) => unit.kind !== 'animal')
          .map((unit) => `${unit.kind} ${unit.hx},${unit.hy}`)
          .filter((unit) => !stood.has(unit));
        expect(missing).toEqual([]);
        history.undo();
        expect(filesOf(model)).toEqual(original);
      }

      // Round the map's first road node, owned wall and shoal, each carried over by a turned paste.
      const nodeWidth = 2 * terrain.width;
      const road = terrain.lanes.roads.indexOf(IN_SET);
      const wall = terrain.lanes.objectOwner.findIndex((owner) => owner !== NO_OWNER);
      const [shoal] = terrain.fish;
      const features: {
        readonly what: keyof ReturnType<typeof carried>;
        readonly hx: number;
        readonly hy: number;
      }[] = [
        ...(road < 0
          ? []
          : [{ what: 'roads' as const, hx: road % nodeWidth, hy: Math.floor(road / nodeWidth) }]),
        ...(wall < 0
          ? []
          : [{ what: 'owned' as const, hx: wall % nodeWidth, hy: Math.floor(wall / nodeWidth) }]),
        ...(shoal === undefined ? [] : [{ what: 'fish' as const, ...shoal }]),
      ];
      for (const { what, hx, hy } of features) {
        const around = copyRegion(model.main, boxAround(hx, hy, FEATURE_CELLS, terrain), rules);
        expect(halfTurnedRegion(halfTurnedRegion(around)), what).toEqual(around);
        const turned = halfTurnedRegion(around);
        const at = placeOfCells(boxAround(hx, hy, FEATURE_CELLS, terrain));
        const there = carried(model, around, at)[what];
        expect(there, what).toBeGreaterThan(0);
        const edit = paste(turned);
        expect(carried(model, turned, edit.to ?? at)[what], what).toBe(there);
        history.undo();
        expect(filesOf(model)).toEqual(original);
      }
      expect(features.map(({ what }) => what)).toContain(FEATURES_OF[mapId as keyof typeof FEATURES_OF]);
    },
    SAMPLE_TIMEOUT_MS,
  );
});

/** The land grounds a fill of a village tries in turn, the first that changes a cell. */
const FILL_GROUNDS = ['meadow green', 'meadow dark'];
/** The height a fill sets the village to, the tools' design default. */
const FILL_HEIGHT = 50;
const FILL_STEP = { key: 'terrain.steps.fillGround', params: {} };

describe.skipIf(!hasRealIr())('a fill of a served map', () => {
  it.each(SAMPLE_MAPS)(
    '%s: a village filled with land or one height, and a ground replaced over the map, reads and stands every unit',
    async (mapId) => {
      const { ir, names, model } = await openSample(mapId);
      const { merge } = await loadContentUnderTest();
      const { isHeadquarters } = playerChoices(merge.content, {
        content: (_kind, slug) => slug,
        stance: (stance) => stance,
      });
      const rules = groundRulesOf(ir);
      const { terrain, script } = model.main;
      const seat = script.seats.find((entry) => headquartersOf(script.units, entry.seat, isHeadquarters));
      const headquarters = seat && headquartersOf(script.units, seat.seat, isHeadquarters);
      if (headquarters === undefined) throw new Error(`${mapId} has no headquarters`);
      const village = boxAround(headquarters.hx, headquarters.hy, VILLAGE_CELLS, terrain);
      const ground = FILL_GROUNDS.find(
        (material) => fillCount(terrain, village, { kind: 'ground', material }) > 0,
      );
      const [commonest] = [...groundCounts(terrain, village)].sort(([, a], [, b]) => b - a)[0] ?? [];
      if (ground === undefined || commonest === undefined) throw new Error(`${mapId}: no ground to fill`);
      const fills: readonly [CellBox | null, SelectionFill][] = [
        [village, { kind: 'ground', material: ground }],
        [village, { kind: 'height', height: FILL_HEIGHT }],
        [null, { kind: 'replace', from: commonest, to: commonest === ground ? 'meadow dark' : ground }],
      ];
      const refusedBefore = refusalsOf(model, names);
      const original = filesOf(model);
      const stoodBefore = await stoodUnits(model, ir);
      const history = createHistory();
      for (const [box, fill] of fills) {
        const run = beginFill(model, history, null, rules, box, fill, { protectHandPicked: true }, FILL_STEP);
        if ('refused' in run) throw new Error(`${mapId}: the ${fill.kind} fill is refused: ${run.refused}`);
        run.end();
        expect(refusalsOf(model, names), fill.kind).toEqual(refusedBefore);
        const stood = await stoodUnits(model, ir);
        expect(
          [...stoodBefore].filter((unit) => !stood.has(unit)),
          fill.kind,
        ).toEqual([]);
        history.undo();
        expect(filesOf(model), fill.kind).toEqual(original);
      }
    },
    SAMPLE_TIMEOUT_MS,
  );
});

/** Pairs of served maps a village is copied between: vikings onto a map of saracens whose seats hold
 *  every seat of the first, and back from a seat the map of vikings does not have. */
const BETWEEN_MAPS = [
  { from: 'walhalla', to: 'boso_przez_swiat', foreignSeat: false },
  { from: 'boso_przez_swiat', to: 'walhalla', foreignSeat: true },
] as const;

describe.skipIf(!hasRealIr())('a region copied on one served map', () => {
  it.each(BETWEEN_MAPS)(
    'from $from pastes onto $to as it is and turned a quarter, and the game’s full load stands it',
    async ({ from, to, foreignSeat }) => {
      const source = await openSample(from);
      const target = await openSample(to);
      const { merge } = await loadContentUnderTest();
      const { isHeadquarters } = playerChoices(merge.content, {
        content: (_kind, slug) => slug,
        stance: (stance) => stance,
      });
      const rules = groundRulesOf(target.ir);
      const { model } = target;
      const seats = new Set(model.main.script.seats.map((entry) => entry.seat));
      // Round the first building of a seat the target lacks, else the first headquarters.
      const { script } = source.model.main;
      const seat = script.seats.find((entry) => headquartersOf(script.units, entry.seat, isHeadquarters));
      const centre =
        script.units.find(
          (unit) => unit.kind === 'building' && unit.seat !== 'wild' && !seats.has(unit.seat),
        ) ??
        (seat && headquartersOf(script.units, seat.seat, isHeadquarters));
      if (centre === undefined) throw new Error(`${from} has no headquarters`);
      const region = copyRegion(
        source.model.main,
        boxAround(centre.hx, centre.hy, VILLAGE_CELLS, source.model.main.terrain),
        rules,
      );
      const foreign = region.units.filter(({ unit }) => unit.seat !== 'wild' && !seats.has(unit.seat)).length;
      expect(foreign > 0).toBe(foreignSeat);
      expect(region.units.length).toBeGreaterThan(foreign);

      const refusedBefore = refusalsOf(model, target.names);
      const original = filesOf(model);
      const history = createHistory();
      for (const pasted of [region, quarterTurnedRegion(region)]) {
        const edit = planRegionEdit(
          model,
          null,
          { region: pasted, from: null, to: dropOf(model, pasted), objects: true },
          rules,
          isHeadquarters,
        );
        if ('refused' in edit) throw new Error(`${to}: the paste is refused: ${edit.refused}`);
        // A unit of a seat the target lacks stays behind and is counted; every other one lands.
        expect(edit.left.seatless).toBe(foreign);
        expect(edit.region.units).toHaveLength(pasted.units.length - foreign);
        commitRegionEdit(model, history, rules, edit);
        expect(refusalsOf(model, target.names)).toEqual(refusedBefore);
        const landed = edit.script.units.slice(-edit.region.units.length);
        expect(landed.every((unit) => unit.seat === 'wild' || seats.has(unit.seat))).toBe(true);
        const { objectOwner } = model.main.terrain.lanes;
        expect(objectOwner.every((owner) => owner === NO_OWNER || seats.has(owner))).toBe(true);
        // The game stands every pasted building, person, cart and signpost on its node.
        const stood = await stoodUnits(model, target.ir);
        const missing = landed
          .filter((unit) => unit.kind !== 'animal')
          .map((unit) => `${unit.kind} ${unit.hx},${unit.hy}`)
          .filter((unit) => !stood.has(unit));
        expect(missing).toEqual([]);
        history.undo();
        expect(filesOf(model)).toEqual(original);
      }
    },
    SAMPLE_TIMEOUT_MS,
  );
});
