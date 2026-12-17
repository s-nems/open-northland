import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapScript, MapScriptUnreadable } from '@open-northland/content/map/loader';
import type { ContentSet, SubMapId } from '@open-northland/data';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { drawnScript } from '@open-northland/editor/rules';
import {
  createScriptLowerer,
  type LoweredScript,
  type ScriptDocument,
  type ScriptLowerer,
} from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { type StampedWorld, type WorldDocuments, worldDocumentsOf } from './documents.js';
import {
  closeParkedWorker,
  createEditorWorldHost,
  type EditorWorldHost,
  type ParkedWorker,
} from './index.js';
import type { EditorWorldRequest } from './rebuild.js';
import { createTerrainOutbox, type TerrainOutbox } from './terrain-post.js';

/** The script of the main map or sub-map `subMap` as the world build reads it (`drawnScript`), null for
 *  one the content cannot lower: the loader has warned, and the map draws without its script. `lower`
 *  keeps the rules of the scripts it lowered before. */
export function loweredScript(
  model: MapModel,
  subMap: SubMapId | null,
  ir: ContentIr,
  lower?: ScriptLowerer,
): LoweredScript | null {
  const scope = scopeOf(model, subMap);
  try {
    const script = drawnScript(scope.script);
    return lowerMapScript(script, ir, {
      texts: scope.texts,
      meta: model.meta,
      mainScript: model.main.script,
      ...(lower ? { lower } : {}),
    });
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
    return null;
  }
}

type SharedCounters = ScriptDocument['sharedCounters'];

/** A world built in the worker, with the request it was built from and the documents it read. */
export interface BuiltWorld extends StampedWorld {
  readonly request: EditorWorldRequest;
}

/** The worlds of one scope, built off the main thread. */
export interface StartedWorld {
  /** Its `park` keeps an idle worker, with what its terrain changed in since, for the next world of
   *  the same scope and content that starts; {@link dropParkedWorld} ends one none took. */
  readonly host: EditorWorldHost;
  readonly first: Promise<BuiltWorld>;
  /** The newest world built, null before the first. */
  newest(): BuiltWorld | null;
  /** The script of the documents as they stand, as {@link loweredScript} lowers it. */
  lowered(): LoweredScript | null;
}

/** A world's worker a view built anew in place let go of, which still holds the terrain the outbox
 *  last gave it. */
interface ParkedWorld {
  readonly model: MapModel;
  readonly subMap: SubMapId | null;
  readonly worker: ParkedWorker;
  readonly terrain: TerrainOutbox;
}

let parked: ParkedWorld | null = null;

/** Ends the world's worker a view parked, unless a world started on it. */
export function dropParkedWorld(): void {
  if (parked === null) return;
  closeParkedWorker(parked.worker);
  parked.terrain.dispose();
  parked = null;
}

/** The world of the documents of the main map or sub-map `subMap` as they stand, built off the main
 *  thread; `onLater` takes every world after the first. A worker parked for the same scope goes on
 *  with the terrain it holds, so documents it kept a world of get that world without a build. */
export function startWorld(
  model: MapModel,
  subMap: SubMapId | null,
  ir: ContentIr,
  content: ContentSet | null,
  onLater: (built: BuiltWorld) => void,
): StartedWorld {
  const resumed =
    parked !== null &&
    parked.model === model &&
    parked.subMap === subMap &&
    parked.worker.content.ir === ir &&
    parked.worker.content.content === content
      ? parked
      : null;
  if (resumed === null) dropParkedWorld();
  parked = null;
  const terrain = resumed?.terrain ?? createTerrainOutbox(model, subMap);
  /** Lowers a script edit's changed rules alone. */
  const lower = createScriptLowerer();
  /** The script lowered last, with the documents it was lowered from: a terrain edit lowers none. */
  let lowering: {
    readonly from: readonly [ScriptDocument, MapScopeModel['texts'], MapModel['meta'], SharedCounters];
    readonly lowered: LoweredScript | null;
  } | null = null;
  const scriptNow = (): LoweredScript | null => {
    const scope = scopeOf(model, subMap);
    const from = [scope.script, scope.texts, model.meta, model.main.script.sharedCounters] as const;
    if (lowering === null || from.some((document, at) => document !== lowering?.from[at]))
      lowering = { from, lowered: loweredScript(model, subMap, ir, lower) };
    return lowering.lowered;
  };
  /** The documents each request was read from. */
  const documentsOf = new WeakMap<EditorWorldRequest, WorldDocuments>();
  let newest: BuiltWorld | null = null;
  let settled = false;
  let resolve: (first: BuiltWorld) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const first = new Promise<BuiltWorld>((onWorld, onError) => {
    resolve = onWorld;
    reject = onError;
  });
  // A boot that halts before it awaits the world must not report the world's failure as unhandled.
  first.catch(() => undefined);
  const host = createEditorWorldHost(
    {
      ir,
      content,
      read() {
        const lowered = scriptNow();
        const request = {
          terrain: terrain.take(),
          script: lowered?.script ?? null,
          entities: lowered?.entities ?? null,
        };
        documentsOf.set(request, worldDocumentsOf(model, subMap));
        return request;
      },
      onWorld(world, request) {
        const documents = documentsOf.get(request);
        if (documents === undefined) return;
        const built = { world, request, documents };
        newest = built;
        if (settled) onLater(built);
        else resolve(built);
        settled = true;
      },
      onFailure(error) {
        // The documents as they stand build no world: the view keeps the one it draws.
        if (settled) diag.warn('content', `the editor world was not built (${error.message})`);
        else reject(error);
        settled = true;
      },
    },
    resumed?.worker,
  );
  host.request();
  return {
    host: {
      ...host,
      dispose() {
        terrain.dispose();
        host.dispose();
      },
      park() {
        const worker = host.park();
        dropParkedWorld();
        if (worker === null) terrain.dispose();
        else parked = { model, subMap, worker, terrain };
        return worker;
      },
    },
    first,
    newest: () => newest,
    lowered: scriptNow,
  };
}
