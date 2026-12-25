import { draftEntry } from '@open-northland/client-shell/address/editor-address';
import {
  type BootPhase,
  type BootProgress,
  mountBootProgress,
} from '@open-northland/client-shell/boot/progress';
import { readStoredSettings, windowBacking } from '@open-northland/client-shell/settings/store';
import { clearLocalAtlasSources } from '@open-northland/content/atlas-sheet/index';
import { clearLocalBobAtlases } from '@open-northland/content/bob-atlases';
import { resolveMapContent } from '@open-northland/content/custom-items/resolve';
import { loadIr } from '@open-northland/content/ir/load';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { type ReadMapFiles, readMapFiles } from '@open-northland/content/map/documents';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { lowerMapScript, MapScriptUnreadable } from '@open-northland/content/map/loader';
import { refusalDiagnosis } from '@open-northland/content/map/refusal-diagnosis';
import { refusalNamingOf, refusalText } from '@open-northland/content/map/refusal-text';
import { loadRealTerrain, MissingTerrainError } from '@open-northland/content/map/terrain';
import { readMapGraphicAssets } from '@open-northland/content/map-graphics/read';
import { registerMapGraphics } from '@open-northland/content/map-graphics/register';
import { assetFileSuffix, mapFilePath } from '@open-northland/content/map-source/files';
import { findMapSource, type ServedMap } from '@open-northland/content/map-source/index';
import { mapFileSource } from '@open-northland/content/map-source/sources';
import type { LoadedMapObjects } from '@open-northland/content/object-gfx/objects';
import type { GrowingSpriteSheet } from '@open-northland/content/sprite-sheet/index';
import {
  deliveredMapFiles,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
} from '@open-northland/content/transfer/index';
import { contentUrl } from '@open-northland/content/url';
import {
  type LoweredMapScript,
  mapLobbySlots,
  type SubMapId,
  type TerrainMapFile,
} from '@open-northland/data';
import { type GameSession, seatColourOf } from '@open-northland/lockstep';
import {
  type BriefingDocument,
  decodeTerrain,
  listedForMultiplayer,
  type MapDocuments,
  type MetaDocument,
  type ScriptDocument,
  type TextsDocument,
  validateMap,
} from '@open-northland/map-format';
import { webglAvailable } from '@open-northland/platform/browser-support';
import { type DiagEntry, diag } from '@open-northland/platform/log';
import {
  createWindowPixiApp,
  type ElevationField,
  type GroundWave,
  makeElevationField,
  type SceneTerrain,
  type ShaderWarmup,
  type TerrainTextureSet,
  type WorldRenderer,
} from '@open-northland/render';
import type { MatchRulesView, SaveGame, SaveGameHeader } from '@open-northland/sim';
import { hashTraceFor, setDiagGameSession } from '@open-northland/world/diag/session';
import { assertMultiplayerMap } from '@open-northland/world/game/map/multiplayer';
import { sessionSeating } from '@open-northland/world/game/match/seat-tribes';
import { onOffParam } from '@open-northland/world/game/match/session-rules';
import type { SessionRosterSlot } from '@open-northland/world/game/match/session-url';
import { sandboxGoods } from '@open-northland/world/game/sandbox/index';
import { terrainSceneFor } from '@open-northland/world/game/world/index';
import { worldLooks } from '@open-northland/world/game/world-looks';
import { authoredLooks, worldTribes } from '@open-northland/world/game/world-tribes';
import type { SessionHost } from '@open-northland/world/session/index';
import type { MapWorldDocuments } from '@open-northland/world/session/worker/map-world-boot';
import { registerCustomItemIcons } from '@open-northland/world-view/art/good-art';
import { graphicsShaderWarmup } from '@open-northland/world-view/graphics/shader-warmup';
import { drawMapLandscape } from '@open-northland/world-view/map-objects/landscape';
import type { PresentationPack } from '@open-northland/world-view/presentation-pack';
import {
  CONTENT_HALTED,
  createWorldRenderer,
  loadLocalizedRealContentOrHalt,
} from '@open-northland/world-view/runtime/world/bootstrap';
import {
  haltOnFailedRestore,
  haltOnMissingContent,
  haltOnMissingGraphics,
  haltOnUnknownSubMap,
  haltOnUnreadableScript,
} from '@open-northland/world-view/runtime/world/halt';
import { loadWorldSpriteSheet, standingLooks } from '@open-northland/world-view/runtime/world/sheet';
import type { Application } from 'pixi.js';
import { WorldNotAdoptedError } from '../../net/relayed-worlds.js';
import { presentationPack } from '../../presentation/pack.js';
import { HERO_PRESETS } from '../../view/admin-debug/spawn-catalog.js';
import { worldTokenOf } from '../../view/runtime/save-load/world-names.js';
import { haltOnRefusedMap } from './refused.js';

export { type MapRuntime, presentMapWorld } from './present.js';

import type { WorldTribes } from '@open-northland/content/catalog/civilizations';
import type { MapWorldPlacements } from '@open-northland/world/game/world/map-world-inputs';

export const MAP_BOOT_PHASES = [
  'graphics',
  'map',
  'content',
  'sprites',
  'terrain',
  'world',
  'objects',
  'minimap',
  'shaders',
  'nightShaders',
  'hud',
] as const satisfies readonly BootPhase[];

/** A relayed map's card stays up until every member shows its world, so they start together. */
export const RELAYED_MAP_BOOT_PHASES = [
  ...MAP_BOOT_PHASES,
  'players',
] as const satisfies readonly BootPhase[];

/** The running world as the presentation half reads it, whichever thread its sim runs on. */
export interface HostedMapWorld {
  readonly host: SessionHost;
  readonly placements: MapWorldPlacements;
  /** As the world stood when built, for the briefing's skirmish goal. */
  readonly matchRules: MatchRulesView;
  readonly seed: number;
  /** The worker's diag ring, where the world runs in one. */
  readonly workerLog?: () => Promise<readonly DiagEntry[]>;
}

/** What the boot reads of the save a world restores from; the host holds the save itself. */
export interface RestoredSave {
  readonly header: Pick<SaveGameHeader, 'tick' | 'mapId' | 'view'>;
  /** The saving client's presentation memory (`SaveGame.presentation`). */
  readonly presentation: string | null;
  /** The mission save a sub-mission's save continues. */
  readonly parent?: SaveGame;
}

export interface MapBootPlan<H extends HostedMapWorld> {
  /** Stands the world up from the loaded documents; a rejection of a staged save halts the boot. */
  readonly hostWorld: (inputs: MapWorldDocuments) => Promise<H>;
  readonly multiplayer?: boolean;
  /** Hears the card's progress at each boot step, as the fraction of the bar done. */
  readonly onBootProgress?: (fraction: number) => void;
  readonly mapId: string | null;
  /** The sub-map of that map the world plays; absent for its main map. */
  readonly subMapId?: SubMapId;
  /** Where a local world's map files load from, with their rules fingerprint; absent for a relayed
   *  world, which plays its verified copy, and for a world with no map. */
  readonly served?: ServedMap;
  readonly stagedSave: RestoredSave | null;
  /** A staged recording is consumed like a staged save: a failed boot of one halts too. */
  readonly stagedReplay?: boolean;
  readonly verifiedMap?: VerifiedMapDocuments;
  /** The session once the map's roster is known. A relayed boot ignores the roster: its descriptor was
   *  broadcast whole. */
  readonly sessionFor: (roster: readonly SessionRosterSlot[]) => GameSession;
}

type LoadedMap = TerrainMapFile | null;

/** Everything the presentation half needs from the assembly half. */
export interface AssembledMapWorld<H extends HostedMapWorld = HostedMapWorld> {
  readonly app: Application;
  readonly canvas: HTMLCanvasElement;
  readonly params: URLSearchParams;
  readonly boot: BootProgress;
  readonly plan: MapBootPlan<H>;
  readonly session: GameSession;
  /** Its host is the one object the presentation half and the diag session share. */
  readonly hosted: H;
  readonly renderer: WorldRenderer;
  /** Links the programs the world draws with while the rest loads; awaited before the first frame. */
  readonly shaders: ShaderWarmup;
  /** The world's art, which takes the looks of the houses raised later as they are raised. */
  readonly sheet: GrowingSpriteSheet;
  readonly pack: PresentationPack | null;
  readonly terrainGrid: SceneTerrain;
  readonly terrain: TerrainTextureSet;
  readonly elevation: ElevationField;
  readonly loaded: LoadedMap;
  readonly ir: ContentIr | null;
  readonly script: LoweredMapScript | null;
  /** The rules fingerprint of the map files the world was built from; null for a map with none. */
  readonly mapRulesFingerprint: string | null;
  readonly meta: MetaDocument | null;
  /** The sub-map the world plays as the map's meta lists it; null for the main map. */
  readonly subMap: MetaDocument['subMaps'][number] | null;
  readonly briefing: BriefingDocument | null;
  readonly texts: TextsDocument | null;
  /** The script's groups, whose numbers a briefing's view of a person draws by. */
  readonly groups: ScriptDocument['groups'];
  readonly tribes: WorldTribes;
  /** The roster as the session plays it, each seat on the civilization the lobby chose. */
  readonly seatedPlayers: LoweredMapScript['players'];
  readonly staticObjects: LoadedMapObjects | undefined;
  /** The map's shore waves by placement ordinal, the key a script's landscape removal names them by. */
  readonly groundWaves: ReadonlyMap<number, GroundWave>;
}

/**
 * Host the planned world; null when a staged save failed to restore, which halts the boot. A relayed
 * world's failure is its entry's to show, and a world the relay client dropped for a newer one, or on
 * leaving, failed no load: its entry settles it.
 */
export async function hostMapWorld<H extends HostedMapWorld>(
  plan: MapBootPlan<H>,
  documents: MapWorldDocuments,
): Promise<H | null> {
  try {
    return await plan.hostWorld(documents);
  } catch (err) {
    return failedHosting(plan, err);
  }
}

/** A hosting failure: halt on a staged save or recording that did not stand up, else throw for the
 *  entry. */
function failedHosting<H extends HostedMapWorld>(plan: MapBootPlan<H>, err: unknown): null {
  const staged = plan.stagedSave !== null || plan.stagedReplay === true;
  if (!staged || plan.multiplayer === true || err instanceof WorldNotAdoptedError) throw err;
  haltOnFailedRestore(err);
  return null;
}

type HostingOutcome<H> =
  | { readonly ok: true; readonly hosted: H }
  | { readonly ok: false; readonly error: unknown };

/**
 * A world hosted while the boot loads the art. Its outcome is acted on only where the boot looks at it,
 * so a failure stops the art load at the next step and only one notice is ever shown.
 */
class EarlyHosting<H extends HostedMapWorld> {
  private outcome: HostingOutcome<H> | null = null;
  private readonly settled: Promise<HostingOutcome<H>>;

  constructor(
    private readonly plan: MapBootPlan<H>,
    documents: MapWorldDocuments,
  ) {
    this.settled = plan.hostWorld(documents).then(
      (hosted): HostingOutcome<H> => (this.outcome = { ok: true, hosted }),
      (error: unknown): HostingOutcome<H> => (this.outcome = { ok: false, error }),
    );
  }

  get failed(): boolean {
    return this.outcome?.ok === false;
  }

  /** The hosted world, or null once its failure halted the boot; throws a failure that is not a halt. */
  async world(): Promise<H | null> {
    const outcome = await this.settled;
    return outcome.ok ? outcome.hosted : failedHosting(this.plan, outcome.error);
  }

  /** The exit of a boot whose world failed: null after the halt notice, or the failure thrown. */
  stop(): null {
    if (this.outcome?.ok !== false) throw new Error('the hosted world has not failed');
    return failedHosting(this.plan, this.outcome.error);
  }

  /** Wait for the worker on a boot that stops for another reason; its failure then shows nothing. */
  async drain(): Promise<void> {
    await this.settled;
  }
}

/** Stands for a map the game refused to load, whose boot halted with the reason. */
const REFUSED = Symbol('refused');

/**
 * The documents of map `mapId` as the format's stages check them against the content, or null for
 * content without the names they are checked by, on which the boot halts for its missing terrain. A map
 * the stages refuse halts the boot with the first reason, naming its player from the map's list row as
 * the lobby does.
 */
async function openedMap(
  mapId: string,
  stored: ReadMapFiles,
  ir: ContentIr,
): Promise<MapDocuments | typeof REFUSED | null> {
  const names = mapContentNamesOf(ir);
  if (names === null) return null;
  const checked = validateMap(stored.files, names);
  if (checked.ok) {
    if (checked.warnings.length > 0)
      diag.info('content', `map ${mapId} loads with warnings`, {
        count: checked.warnings.length + checked.omittedWarnings,
        first: checked.warnings[0]?.warning,
      });
    return checked.map;
  }
  const source = await findMapSource(mapId).catch(() => null);
  // The author fixes a map of the editor there; a newer one this build cannot edit either.
  const editable = source?.editor === true && checked.stage !== 'version';
  haltOnRefusedMap(
    mapId,
    refusalText(checked, refusalNamingOf(source)),
    editable ? draftEntry(mapId) : null,
    refusalDiagnosis(checked, stored.absent, source),
  );
  return REFUSED;
}

/** Assemble the map's world up to a sim standing at a tick boundary; null when the boot halted. */
export async function assembleMapWorld<H extends HostedMapWorld>(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  plan: MapBootPlan<H>,
): Promise<AssembledMapWorld<H> | null> {
  const { mapId, stagedSave } = plan;
  const subMapId = plan.subMapId ?? null;
  const pack = presentationPack(params);
  if (plan.verifiedMap !== undefined && mapId === null) throw new Error('Verified map requires a map id');
  const verified =
    plan.verifiedMap !== undefined && mapId !== null
      ? readVerifiedMapDocuments(plan.verifiedMap, mapId)
      : undefined;
  const boot = mountBootProgress(
    plan.multiplayer === true ? RELAYED_MAP_BOOT_PHASES : MAP_BOOT_PHASES,
    plan.onBootProgress,
  );
  await boot.begin('graphics');
  if (!webglAvailable()) {
    haltOnMissingGraphics();
    return null;
  }
  // Before the renderer starts, so a map opened by its link compiles through every loading step.
  const shaders = graphicsShaderWarmup();
  const app = await createWindowPixiApp(canvas, windowBacking(readStoredSettings(), window.devicePixelRatio));
  let assembled = false;
  let early: EarlyHosting<H> | null = null;
  try {
    await boot.begin('map');
    // An installed catalogue map loads from its own store; every other map from the page's `/maps/`.
    const stored =
      verified === undefined && mapId !== null && plan.served !== undefined
        ? await readMapFiles(mapId, plan.served.fetch, plan.served.editorDocument)
        : null;
    // The rules of the very files the world is built from, which its saves record: for a relayed world
    // the room fingerprint, which every member holds of the main map a room plays.
    const mapRulesFingerprint = plan.verifiedMap?.fingerprint ?? plan.served?.rules ?? null;
    await boot.begin('content');
    // Started before the content await rather than after it: the sheet cannot pick its tribes until the
    // IR lands, so serialising the two documents would push every atlas fetch back by one round trip.
    const irLoad = loadIr();
    const realContent = await loadLocalizedRealContentOrHalt(params);
    if (realContent === CONTENT_HALTED) return null;
    const baseIr = await irLoad;
    const opened =
      stored === null || mapId === null || baseIr === null ? null : await openedMap(mapId, stored, baseIr);
    if (opened === REFUSED) return null;
    const scope =
      opened === null || subMapId === null ? (opened?.main ?? null) : (opened.subMaps.get(subMapId) ?? null);
    const meta = verified !== undefined ? verified.meta : (opened?.meta ?? null);
    const subMap =
      subMapId === null ? null : (meta?.subMaps.find((listed) => listed.id === subMapId) ?? null);
    // The map's own items and peoples compile into ordinary content rows, then its balancing replaces
    // standard content values for this map alone, before anything reads the content.
    const resolved =
      baseIr === null
        ? null
        : resolveMapContent(baseIr, realContent?.content ?? null, {
            items: meta?.items,
            peoples: meta?.peoples,
            balance: meta?.balance,
          });
    const ir = resolved === null ? baseIr : resolved.ir;
    const content = resolved === null ? (realContent?.content ?? null) : resolved.content;
    // Imported settler and building graphics join the map's local atlases before the sheet reads them.
    const delivered = plan.verifiedMap === undefined ? null : deliveredMapFiles(plan.verifiedMap);
    const mapFiles =
      delivered ?? (mapId === null ? null : mapFileSource(await findMapSource(mapId).catch(() => null)));
    if (meta !== null) {
      clearLocalBobAtlases();
      clearLocalAtlasSources();
      await registerMapGraphics(meta.peoples, readMapGraphicAssets(meta.assets, mapFiles), meta.items);
    }
    if (content !== null && meta?.items !== undefined && meta.items.length > 0) {
      const itemPictures = new Map(
        meta.assets.filter((asset) => asset.type.startsWith('image/')).map((asset) => [asset.id, asset]),
      );
      const urls = new Map<string, Promise<string | null>>();
      registerCustomItemIcons(content, meta.items, (assetId) => {
        let pending = urls.get(assetId);
        if (pending === undefined) {
          pending = (async () => {
            const asset = itemPictures.get(assetId);
            if (asset === undefined || mapFiles === null) return null;
            const path = mapFilePath(mapFiles.mapId, assetFileSuffix(asset));
            if (mapFiles.served) return contentUrl(path);
            try {
              const response = await mapFiles.fetch(path);
              if (!response.ok) return null;
              return URL.createObjectURL(await response.blob());
            } catch {
              return null;
            }
          })();
          urls.set(assetId, pending);
        }
        return pending;
      });
    }
    // Without content the map is not read, and the boot halts for its missing terrain.
    if (subMapId !== null && (verified !== undefined || opened !== null) && subMap === null) {
      haltOnUnknownSubMap(mapId, subMapId);
      return null;
    }
    const decoded = verified !== undefined ? decodeTerrain(verified.map) : (scope?.terrain ?? null);
    const scriptDocument = verified !== undefined ? verified.script : (scope?.script ?? null);
    const briefing = verified !== undefined ? verified.briefing : (scope?.briefing ?? null);
    const texts = verified !== undefined ? verified.texts : (scope?.texts ?? null);
    // A script lowers over the content, so the session it seats waits for the content too. A
    // roster-less map keeps the defaults: seat 0, and colour = slot id.
    const lowered =
      scriptDocument === null || ir === null
        ? null
        : lowerMapScript(scriptDocument, ir, {
            texts,
            meta,
            room: plan.multiplayer === true,
            mainScript: subMapId === null ? null : (opened?.main.script ?? null),
          });
    const script = lowered?.script ?? null;
    if (plan.multiplayer) assertMultiplayerMap(script);
    const session = plan.sessionFor(script === null ? [] : mapLobbySlots(script));
    const playerColourOf = seatColourOf(session);
    diag.info('boot', 'game start', { entry: 'map', decodedMap: decoded !== null, session });
    // Without content a map cannot be lowered; the boot then halts on the missing terrain set.
    const loaded = decoded === null || ir === null ? null : lowerMapTerrain(decoded, ir);
    const terrainGrid = terrainSceneFor(loaded ?? undefined);
    // Flat without a map. The renderer builds its own field for the ground mesh; this instance lifts
    // the map objects at load and drives elevation-aware picking.
    const elevation = makeElevationField(loaded?.elevation, loaded?.width ?? 0, loaded?.height ?? 0);
    const entities = lowered?.entities;
    // Every civilization the map fields brings its own building and settler pages, so the sheet loads
    // exactly the seats' and the authored entities' tribes.
    const seating = sessionSeating(session, script, ir ?? {});
    const tribes = worldTribes(
      script === null ? null : { players: seating.players, missions: script.missions, ai: script.ai },
      entities,
      ir ?? {},
      seating.remap,
    );
    // The admin panel's monster and hero presets and wonders draw only with their art loaded; those pages
    // are large, so they load when the admin tools were on at game start. A relayed game never mounts the panel.
    const adminTools = readStoredSettings().debugToolsEnabled && plan.multiplayer !== true;
    const documents: MapWorldDocuments = {
      map: loaded,
      ir,
      script,
      entities: entities ?? null,
      content,
      session,
      ...(mapRulesFingerprint === null ? {} : { mapRulesFingerprint }),
      // `?missions=off` is a local diagnostic; the descriptor carries no such rule, so a relayed
      // world never reads it.
      missions: plan.multiplayer ? null : onOffParam(params, 'missions'),
    };
    // A local world builds on its worker while this thread loads the art below. A relayed world keeps
    // its own step: its worker talks to the room while it builds.
    early = plan.multiplayer === true ? null : new EarlyHosting(plan, documents);
    await boot.begin('sprites');
    const goods = content?.goods ?? sandboxGoods();
    const adminCharacterTribes = adminTools
      ? [
          ...(ir?.tribes ?? []).flatMap(({ typeId, kind }) =>
            kind === 'monster' && typeId !== undefined ? [typeId] : [],
          ),
          ...HERO_PRESETS.map((preset) => preset.tribe),
        ]
      : [];
    const looks =
      content === null
        ? undefined
        : {
            content,
            load: worldLooks(content, tribes, authoredLooks(entities, ir ?? {}, seating.remap), adminTools),
          };
    let sheet: GrowingSpriteSheet;
    let terrain: TerrainTextureSet;
    try {
      sheet = await loadWorldSpriteSheet(pack, ir, goods, params, tribes, looks, adminCharacterTribes);
      if (early?.failed) return early.stop();
      await boot.begin('terrain');
      terrain = pack !== null ? await pack.terrain(app.renderer, ir) : await loadRealTerrain(ir);
    } catch (err) {
      // A world that failed while the art loaded owns the one notice; the art's own failure is moot.
      if (early?.failed) {
        diag.warn('content', `art load stopped after the world failed: ${String(err)}`);
        return early.stop();
      }
      if (!(err instanceof MissingTerrainError)) throw err;
      haltOnMissingContent(err);
      return null;
    }
    await boot.begin('world');
    const hosted = await (early?.world() ?? hostMapWorld(plan, documents));
    if (hosted === null) return null;
    const { host } = hosted;
    // A restored world may stand houses its map does not, raised in the game it was saved from.
    await sheet.growLooks(standingLooks(host.snapshot()));
    const renderer = await createWorldRenderer(app, params, sheet.sheet, playerColourOf);
    renderer.setTerrain(terrainGrid, terrain);
    await boot.begin('objects');
    const { staticObjects, groundWaves } = await drawMapLandscape(
      app,
      renderer,
      loaded,
      entities,
      ir,
      elevation,
      pack,
    );
    renderer.setWeatherSeed(hosted.seed);
    // Known terrain on a multiplayer map shows its start buildings; a restored or joined world is past
    // its start, where they could be ones raised since.
    if (subMapId === null && listedForMultiplayer(meta?.listing.types ?? []) && stagedSave === null)
      renderer.knowStartFogBuildings();
    setDiagGameSession({
      entry: 'map',
      worldId: worldTokenOf({ mapId, subMapId }),
      seed: hosted.seed,
      restoredAtTick: stagedSave !== null ? host.tick : null,
      host,
      hashTrace: hashTraceFor(params),
      ...(hosted.workerLog === undefined ? {} : { workerLog: hosted.workerLog }),
    });
    assembled = true;
    return {
      app,
      canvas,
      params,
      boot,
      plan,
      session,
      hosted,
      renderer,
      shaders,
      sheet,
      pack,
      terrainGrid,
      terrain,
      elevation,
      loaded,
      ir,
      script,
      mapRulesFingerprint,
      meta,
      subMap,
      briefing,
      texts,
      groups: scriptDocument?.groups ?? [],
      tribes,
      seatedPlayers: seating.players,
      staticObjects,
      groundWaves,
    };
  } catch (err) {
    // A relayed world's failure is its entry's to show.
    if (!(err instanceof MapScriptUnreadable) || plan.multiplayer === true) throw err;
    haltOnUnreadableScript();
    return null;
  } finally {
    if (!assembled) {
      app.destroy(false, { children: true });
      // A boot that stops early still lets its world stand up, so the entry that disposes it sees it.
      await early?.drain();
    }
  }
}
