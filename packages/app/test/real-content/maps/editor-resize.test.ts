import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { callbackView, HALF_CELLS_PER_CELL, mapLobbySlots } from '@open-northland/data';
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
  type MapModel,
  type MapScopeModel,
  openMapModel,
  type ResizeRequest,
} from '@open-northland/editor/model';
import { deleteRules, hasEmptyField } from '@open-northland/editor/rules';
import { commitResize, losesAnything, planResize, previewResize } from '@open-northland/editor/terrain';
import { fx } from '@open-northland/sim';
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
import { groundRulesOf } from '../../../src/entries/editor/view/scene.js';
import { drawnScript } from '../../../src/entries/editor/view/world/drawn-script.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import {
  isBuilding,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  ownerPlayerOf,
  positionOf,
} from '../../../src/game/snapshot/index.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * A resize of a served map as the game then loads it: grown and cropped on a side, its documents read
 * as a store's files and refused for nothing the map was not refused for before, and the match an
 * observer starts on them holds what the frame keeps, at its moved node.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => ({
  ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
  mapFetch: async () => async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file, 'utf8')) : new Response(null, { status: 404 });
  },
}));

/** A siege map with heroes, a campaign map with sub-maps and briefings, and the map with the longest
 *  script. */
const SAMPLE_MAPS = ['specjalna_forteca_ragnarok', 'wonder-campaign_03_03', 'walhalla'];
const SAMPLE_TIMEOUT_MS = 600_000;
/** The cells the growth adds on the west and north and the crop takes from every side. */
const GROWN = 20;
const CUT = 30;

async function openSample(mapId: string) {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const loaded = await loadMapDocuments(mapId, names, await mapFetch(mapId));
  if (loaded.map === null) throw new Error(`${mapId} does not open in the editor`);
  return { ir, names, model: openMapModel(loaded.map, loaded.assets) };
}

/** The documents of the main map or a sub-map in canonical form. */
const scopeTexts = (scope: MapScopeModel) => ({
  terrain: writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(scope.terrain))),
  script: writeMapDocument(ScriptDocument, scope.script),
  strings: writeMapDocument(StringsDocument, scope.strings),
  briefing: writeMapDocument(BriefingDocument, scope.briefing),
});

/** The model's documents as a store's files, in canonical form. */
function filesOf(model: MapModel): MapFiles & { readonly copy: 'whole' } {
  return {
    copy: 'whole',
    documents: { ...scopeTexts(model.main), meta: writeMapDocument(MetaDocument, model.meta) },
    subMaps: new Map([...model.subMaps].map(([id, scope]) => [id, scopeTexts(scope)])),
    assets: null,
  };
}

/** Why the map's files are refused, by reason and path, the identity's own stamps left aside. */
function refusalsOf(model: MapModel, names: Parameters<typeof validateMap>[1]): string[] {
  const read = validateMap(filesOf(model), names);
  return read.ok ? [] : read.refusals.map((refusal) => `${refusal.reason} ${refusal.path.join('.')}`);
}

/** A snapshot entity's kind as the script's units name it. */
function kindOf(entity: Parameters<typeof positionOf>[0]): string {
  if (isBuilding(entity)) return 'building';
  if (isVehicle(entity)) return 'vehicle';
  if (isSignpost(entity)) return 'signpost';
  if (isWildlife(entity)) return 'animal';
  return isSettler(entity) ? 'person' : 'other';
}

/** The units of the match an observer starts on the model's documents as the game reads their text,
 *  its script as `read` takes it, each as `kind owner x y` with its place moved on by `moved` cells,
 *  sorted. */
async function matchUnits(
  model: MapModel,
  ir: ContentIr,
  moved: { readonly columns: number; readonly rows: number } = { columns: 0, rows: 0 },
  read: (script: ScriptDocument) => ScriptDocument = (script) => script,
): Promise<string[]> {
  const { merge } = await loadContentUnderTest();
  const texts = scopeTexts(model.main);
  const lowered = lowerMapScript(read(ScriptDocument.parse(JSON.parse(texts.script))), ir, {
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
  return sim
    .snapshot()
    .entities.flatMap((entity) => {
      const kind = kindOf(entity);
      const at = positionOf(entity);
      if (kind === 'other' || at === undefined) return [];
      return [
        `${kind} ${ownerPlayerOf(entity) ?? '-'} ${fx.toFloat(at.x) + moved.columns} ${fx.toFloat(at.y) + moved.rows}`,
      ];
    })
    .sort();
}

/** `script` with every computer plan's emptied soldiers' post left out, which then leaves the soldiers
 *  where they stand. */
function withoutEmptyPosts(script: ScriptDocument): ScriptDocument {
  const computer = script.computer.map((seat) => {
    if (seat.defaultPosition !== null) return seat;
    const { defaultPosition: _, ...rest } = seat;
    return rest;
  });
  return { ...script, computer };
}

/** The sides a growth adds to, by the side the map keeps. */
const GROWN_SIDES = { s: 'north', n: 'south', e: 'west', w: 'east' } as const;

/** Every view a scope's briefing centres on a node, as `language hx hy` in page order. */
function briefingViews(scope: MapScopeModel): string[] {
  return scope.briefing.pages.flatMap((page) =>
    'converted' in page
      ? Object.entries(page.converted).flatMap(([language, blocks]) =>
          (blocks ?? []).flatMap((block) => {
            const view = block.kind === 'callback' ? callbackView(block.args) : null;
            return view?.kind === 'node' ? [`${language} ${view.hx} ${view.hy}`] : [];
          }),
        )
      : [],
  );
}

describe.skipIf(!hasRealIr())('a resized served map', () => {
  it('northland-campaign_02_05 grown at the top and the left moves its briefing’s views with the map', async () => {
    const { ir, model } = await openSample('northland-campaign_02_05');
    const { width, height } = model.main.terrain;
    const before = briefingViews(model.main);
    expect(before.length).toBeGreaterThan(0);
    const plan = planResize(model, null, { width: width + GROWN, height: height + GROWN, anchor: 'se' });
    commitResize(model, createHistory(), groundRulesOf(ir), plan);
    const [dx, dy] = [plan.frame.west * HALF_CELLS_PER_CELL, plan.frame.north * HALF_CELLS_PER_CELL];
    expect(briefingViews(model.main)).toEqual(
      before.map((view) => {
        const [language, hx, hy] = view.split(' ');
        return `${language} ${Number(hx) + dx} ${Number(hy) + dy}`;
      }),
    );
  });

  it('walhalla grows on every side and loses nothing: its whole-map snow reaches the new edges', async () => {
    const { model } = await openSample('walhalla');
    const { width, height } = model.main.terrain;
    const [snow] = model.main.script.start.weather;
    // The original stores it from the first node to one past the last.
    expect(snow).toMatchObject({ min: { hx: 0, hy: 0 }, max: { hx: 2 * width, hy: 2 * height } });
    for (const [anchor, side] of Object.entries(GROWN_SIDES) as [keyof typeof GROWN_SIDES, string][]) {
      const request = { width: width + GROWN, height: height + GROWN, anchor };
      expect(losesAnything(previewResize(model, null, request).lost), side).toBe(false);
      const grown = {
        width: request.width * HALF_CELLS_PER_CELL,
        height: request.height * HALF_CELLS_PER_CELL,
      };
      expect(planResize(model, null, request).script.start.weather, side).toEqual([
        { ...snow, max: { hx: grown.width, hy: grown.height } },
      ]);
    }
  });

  it.each(SAMPLE_MAPS)(
    '%s: grows and crops as one step each, reads as a map and plays as the game loads it',
    async (mapId) => {
      const { ir, names, model } = await openSample(mapId);
      const rules = groundRulesOf(ir);
      const history = createHistory();
      const original = filesOf(model);
      const refusedBefore = refusalsOf(model, names);
      const { width, height } = model.main.terrain;

      // Growing on the west and the north moves everything by the cells added and loses nothing.
      const grow: ResizeRequest = { width: width + GROWN, height: height + GROWN, anchor: 'se' };
      const grown = planResize(model, null, grow);
      const moved = { columns: grown.frame.west, rows: grown.frame.north };
      const unitsBefore = await matchUnits(model, ir, moved);
      commitResize(model, history, rules, grown);
      expect(grown.lost.units).toEqual([]);
      expect(refusalsOf(model, names)).toEqual(refusedBefore);
      const dx = grown.frame.west * HALF_CELLS_PER_CELL;
      const dy = grown.frame.north * HALF_CELLS_PER_CELL;
      expect(model.main.script.units.map((unit) => [unit.id, unit.hx, unit.hy])).toEqual(
        grown.base.script.units.map((unit) => [unit.id, unit.hx + dx, unit.hy + dy]),
      );
      expect(unitsBefore.length).toBeGreaterThan(0);
      // An animal the game leaves out on the map's frame stands once the map grows past it, and the
      // animals of its herd step aside for it: animals compare by count, everything else by its place.
      const unitsAfter = await matchUnits(model, ir);
      const tame = (list: readonly string[]) => list.filter((unit) => !unit.startsWith('animal'));
      expect(tame(unitsAfter)).toEqual(tame(unitsBefore));
      expect(unitsAfter.length).toBeGreaterThanOrEqual(unitsBefore.length);

      history.undo();
      expect(filesOf(model)).toEqual(original);

      // A crop of every side takes out what stands outside, and the rules left with an empty field go,
      // as the dialog tells the author they would have to.
      const crop = planResize(model, null, { width: width - CUT, height: height - CUT, anchor: 'c' });
      commitResize(model, history, rules, crop);
      const kept = new Set(model.main.script.units.map((unit) => unit.id));
      expect(crop.lost.units.every((unit) => !kept.has(unit.id))).toBe(true);
      expect(model.main.script.units.length + crop.lost.units.length).toBe(crop.base.script.units.length);
      const emptied = model.main.script.folders.flatMap((folder) =>
        folder.rules.filter(hasEmptyField).map((rule) => rule.id),
      );
      // The editor's world draws what the crop keeps while those rules and plan fields wait to be filled
      // in (walhalla's centre crop empties 11 rules, the campaign map's 15 and a soldiers' post).
      const drawn = await matchUnits(model, ir, undefined, drawnScript);
      const fixed =
        emptied.length === 0 ? model.main.script : deleteRules(model.main.script, emptied, 'remove').script;
      model.setDocument(null, 'script', fixed, ['rules']);
      // What stays refused is a computer plan's field the crop emptied, each one the dialog named.
      const refusedNow = refusalsOf(model, names).filter((refusal) => !refusedBefore.includes(refusal));
      const planFields = crop.lost.places.reduce((sum, place) => sum + place.planFields, 0);
      expect(refusedNow.every((refusal) => refusal.startsWith('references.emptyField computer.'))).toBe(true);
      expect(refusedNow).toHaveLength(planFields);
      // The author then points the plans elsewhere; here their emptied soldiers' posts go.
      model.setDocument(null, 'script', withoutEmptyPosts(model.main.script), ['seats']);
      expect(refusalsOf(model, names).filter((refusal) => !refusedBefore.includes(refusal))).toEqual([]);
      const left = await matchUnits(model, ir);
      expect(left.length).toBeGreaterThan(0);
      expect(drawn).toEqual(left);
      expect(left.length).toBeLessThanOrEqual(unitsBefore.length);
    },
    SAMPLE_TIMEOUT_MS,
  );
});
