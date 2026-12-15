import type { ContentSet, SubMapId } from '@open-northland/data';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { drawnScript } from '@open-northland/editor/rules';
import type { LoweredScript, ScriptDocument } from '@open-northland/map-format';
import type { ContentIr } from '../../../content/ir/rows.js';
import { lowerMapScript, MapScriptUnreadable } from '../../../content/map/loader.js';
import { diag } from '../../../diag/index.js';
import { type StampedWorld, type WorldDocuments, worldDocumentsOf } from './documents.js';
import { createEditorWorldHost, type EditorWorldHost } from './index.js';
import type { EditorWorldRequest } from './rebuild.js';
import { createTerrainOutbox } from './terrain-post.js';

/** The script of the main map or sub-map `subMap` as the world build reads it (`drawnScript`), null for
 *  one the content cannot lower: the loader has warned, and the map draws without its script. */
export function loweredScript(model: MapModel, subMap: SubMapId | null, ir: ContentIr): LoweredScript | null {
  const scope = scopeOf(model, subMap);
  try {
    const script = drawnScript(scope.script);
    return lowerMapScript(script, ir, { texts: scope.texts, meta: model.meta });
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
    return null;
  }
}

/** A world built in the worker, with the request it was built from and the documents it read. */
export interface BuiltWorld extends StampedWorld {
  readonly request: EditorWorldRequest;
}

/** The worlds of one scope, built off the main thread. */
export interface StartedWorld {
  readonly host: EditorWorldHost;
  readonly first: Promise<BuiltWorld>;
  /** The newest world built, null before the first. */
  newest(): BuiltWorld | null;
}

/** The world of the documents of the main map or sub-map `subMap` as they stand, built off the main
 *  thread; `onLater` takes every world after the first. */
export function startWorld(
  model: MapModel,
  subMap: SubMapId | null,
  ir: ContentIr,
  content: ContentSet | null,
  onLater: (built: BuiltWorld) => void,
): StartedWorld {
  const terrain = createTerrainOutbox(model, subMap);
  /** The script lowered last, with the documents it was lowered from: a terrain edit lowers none. */
  let lowering: {
    readonly from: readonly [ScriptDocument, MapScopeModel['texts'], MapModel['meta']];
    readonly lowered: LoweredScript | null;
  } | null = null;
  const scriptNow = (): LoweredScript | null => {
    const scope = scopeOf(model, subMap);
    const from = [scope.script, scope.texts, model.meta] as const;
    if (lowering === null || from.some((document, at) => document !== lowering?.from[at]))
      lowering = { from, lowered: loweredScript(model, subMap, ir) };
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
  const host = createEditorWorldHost({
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
  });
  host.request();
  return {
    host: {
      ...host,
      dispose() {
        terrain.dispose();
        host.dispose();
      },
    },
    first,
    newest: () => newest,
  };
}
