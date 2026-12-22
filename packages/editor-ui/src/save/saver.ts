import type { AssetId } from '@open-northland/data';
import { markKey } from '@open-northland/editor/check';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { CopyStamp, SaveStamp, VersionName } from '@open-northland/editor/io';
import {
  type CatalogueText,
  changesOf,
  type EditedDocument,
  type EditorDocument,
  type MapModel,
  type PostedChange,
  postedMap,
} from '@open-northland/editor/model';
import type { RgbaImage } from '@open-northland/formats/image';
import type { LoweringRows, MapAssetFile, MapContentNames, MetaDocument } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import type { ZipExport } from '../map-file/refusal.js';
import type { VersionPut } from '../versions/store.js';
import type { SaveFailure, SaveRequest, SaveResponse } from './protocol.js';

/** The step a copy's name is in the history: the map's name changed, as the texts stage names it. */
const COPY_NAME_STEP: CatalogueText = { key: 'texts.steps.mapName', params: {} };

/** The page's end of the save worker. */
export interface SaveLink {
  post(request: SaveRequest, transfer?: Transferable[]): void;
  /** `receive` takes each answer; `failed` is told once when the worker died. */
  listen(receive: (response: SaveResponse) => void, failed: (error: Error) => void): void;
  close(): void;
}

export interface MapSaverDeps {
  readonly model: MapModel;
  /** Whether the library holds the map: false for a copy the editor made at open and not yet saved. */
  readonly stored: boolean;
  /** The stored map is one a restore just wrote, which versions already keep: no save keeps the
   *  session's version of it. */
  readonly restored?: boolean;
  /** The store revision the stored map opened at; null where the page does not know it. */
  readonly storeRevision?: string | null;
  /** The `documentsKey` of the stored map's documents as it opened; null where the page does not know
   *  it. */
  readonly storeKey?: string | null;
  readonly content: LoweringRows;
  /** The content's names, which each save checks the map against as the game's loader does. */
  readonly names: MapContentNames;
  /** Starts a save worker. */
  readonly connect: () => SaveLink;
  /** The shell's map store for the worker on desktop; null in a browser. */
  readonly desktopPort: () => MessagePort | null;
  /** The release and the instant a save is stamped with. */
  readonly stamp: () => SaveStamp;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
  /** The undo history every change of the model goes through, the copy's name too: undone back to
   *  its state at the last save, the map reads saved. Without it every change since that save counts. */
  readonly history?: History;
  /** The title a copy of a map titled `title` takes among the listed maps; null keeps the title. */
  readonly copyTitle: (title: MetaDocument['title']) => Promise<MetaDocument['title'] | null>;
  /** The intended marks a save keeps of the editor's document: a mark whose warning no longer fires
   *  is dropped. Without it every mark stays. */
  readonly keptMarks?: (intended: EditorDocument['intended']) => EditorDocument['intended'];
  /** The main map's terrain as the game's lists show a map without a picture of its own, baked as
   *  the view shows it; null where no view of the main map shows it. Without it no save stores one. */
  readonly preview?: () => Promise<RgbaImage | null>;
}

/** What the library's copy of the open map says of its identity. */
export type StoredIdentity = Pick<MetaDocument['identity'], 'revision' | 'version'>;

/** What the top bar's save state shows. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';

/** How a save ended: written or already there, or refused with the reason. */
export type SaveOutcome =
  | {
      readonly saved: true;
      readonly mapId: string;
      readonly title: MetaDocument['title'];
      /** How keeping the named version of a save that names one ended. */
      readonly named?: VersionPut;
      /** The session's automatic version of the map as it found it could not be made. */
      readonly sessionVersionLost?: true;
    }
  | { readonly saved: false; readonly failure: SaveFailure };

/**
 * The saves of the open map. It counts the model's changes since the last save the store took, and
 * on a save hands the worker what changed since; a refused save leaves that count as it was, so the
 * map stays unsaved and the next save carries the same changes again.
 */
export interface MapSaver {
  /** The id the map is stored under. */
  readonly mapId: string;
  readonly status: SaveStatus;
  /** Whether the library holds the map. */
  readonly stored: boolean;
  /** Whether the model holds changes no save has stored, or a field holds typing it has not taken. */
  readonly unsaved: boolean;
  /** The undos or redos that lead back to the map the library holds; null where the history cannot
   *  tell, as after a new step dropped the redos that led there. */
  readonly unsavedSteps: number | null;
  /** Why the last save was refused; null once a save succeeds. */
  readonly failure: SaveFailure | null;
  /** The instant of the newest save the library holds, UTC; null for a map it holds nothing of. */
  readonly savedAt: string | null;
  /** The revision of the map the library holds and the version it names; null for a map it holds
   *  nothing of. The model keeps the identity it opened with. */
  readonly storedIdentity: StoredIdentity | null;
  /** Saves the map. A save of the same kind already asked for answers this one too while it carries
   *  the model as it stands; otherwise this one runs after the saves before it. */
  save(): Promise<SaveOutcome>;
  /** Saves the map as it is open under a new identity, named as a copy, and leaves the stored one
   *  alone. A copy the editor opened takes its copy name in the model at its first save. */
  saveCopy(copy: CopyStamp): Promise<SaveOutcome>;
  /** Saves the map over its stored version in the bin, which takes it out of the bin; a plain save
   *  refuses a map somebody moved there. */
  restoreAndSave(): Promise<SaveOutcome>;
  /** Saves the map with version `name` given at the revision the save writes, then keeps the stored
   *  map as that named version (`named`). Naming takes no step of the history: no undo takes it back. */
  nameVersion(name: VersionName): Promise<SaveOutcome>;
  /** The map as it is open now in one zip, as a save of it now would leave the store, which it does
   *  not write: the stored map itself once a save stored every change; or the file of a picture or
   *  recording it lists that the editor lacks, or a failure. */
  exportZip(): Promise<ZipExport>;
  /** Stores the terrain preview alone, as a save stores it after the documents, when the library holds
   *  the map without a preview of its main terrain as it stands: for a stored map opened without one,
   *  as a restore leaves it. */
  storePreview(): Promise<void>;
  /** Resolves once nothing asked for so far writes the store any more: no save, and no preview after one. */
  settled(): Promise<void>;
  /** Whether a field holds typing of the map the model has not taken yet, which no save holds. */
  readonly typing: boolean;
  /** Tells whether a field holds typing of the map the model has not taken yet. */
  setTyping(typing: boolean): void;
  /** Calls `listener` whenever the status, `stored` or `failure` changed. */
  listen(listener: () => void): () => void;
  dispose(): void;
}

/** What a save writes: the open map, the open map out of the bin, a copy under a new identity, or the
 *  open map naming a version. */
type SaveKind = 'plain' | 'restore' | 'copy' | 'name';

/** A save asked for: the model's change count it carries once started, null while it waits. */
interface AskedSave {
  readonly at: number | null;
  readonly outcome: Promise<SaveOutcome>;
}

export function createMapSaver(deps: MapSaverDeps): MapSaver {
  const { model } = deps;
  const listeners = new Set<() => void>();
  /** The editor's document as a save writes it. */
  const savedEditor = (editor: EditorDocument): EditorDocument =>
    deps.keptMarks === undefined ? editor : { ...editor, intended: deps.keptMarks(editor.intended) };
  /** The intended marks of the editor's document the store holds, as the last save the store took
   *  wrote them; null for a map it holds nothing of. */
  let storedMarks: EditorDocument['intended'] | null = deps.stored ? model.editor.intended : null;
  /** What changed since the last save the store took, and the editor's document with any of it: every
   *  save that writes the map writes it, so one the store holds and this build dropped at open is
   *  replaced at the first. It goes alone where only the marks a save keeps differ from the store's. */
  const changes = (): PostedChange[] => {
    const edited = model.edited(savedGeneration);
    const marks = savedEditor(model.editor).intended;
    const moved = storedMarks === null || !sameMarks(marks, storedMarks);
    const editor = (moved || edited.length > 0) && !edited.some(({ document }) => document === 'editor');
    const posted: readonly EditedDocument[] = editor
      ? [...edited, { subMap: null, document: 'editor', lanes: [], dictionaries: [] }]
      : edited;
    return changesOf(model, posted, savedEditor);
  };
  /** The model's change count and the history's state the library holds, and the meta revision
   *  stored with them. */
  let savedGeneration = model.generation;
  let savedState = deps.history?.state;
  let storedRevision: number | null = deps.stored ? model.meta.identity.revision : null;
  /** The store revision of the stored map as the page last knew it: opened or written by this saver. */
  let storeAt: string | null = deps.stored ? (deps.storeRevision ?? null) : null;
  /** The documents' key at `storeAt` while that is still the revision the map opened at. */
  let storeKey: string | null = storeAt === null ? null : (deps.storeKey ?? null);
  let savedAt = deps.stored ? (model.meta.identity.saved?.at ?? null) : null;
  const { version } = model.meta.identity;
  /** The version the stored meta document names, as the last save the store took left it. */
  let storedVersion = deps.stored ? version : undefined;
  /** The assets the library is known to hold: of a stored map, the listed ones it opened with. */
  let storedAssets: ReadonlySet<AssetId> = new Set(
    deps.stored
      ? model.meta.assets.flatMap(({ id }) => (model.assetFiles.get(id) === undefined ? [] : [id]))
      : [],
  );
  /** The change count the stored terrain preview was baked at; null while the store holds none this
   *  saver wrote, so the next save bakes one. */
  let previewAt: number | null = null;
  /** Whether a save of the map as it stands needs a preview baked: the map has no picture of its own,
   *  and the store holds none of the main map's terrain as it now stands, which a copy never does. */
  const previewDue = (copy: boolean): boolean =>
    model.meta.picture === undefined &&
    (copy ||
      previewAt === null ||
      model.edited(previewAt).some(({ subMap, document }) => subMap === null && document === 'terrain'));
  let failure: SaveFailure | null = null;
  /** Whether a save of this session wrote over the stored map, the store held none of it or a restore
   *  wrote it: the session's version of the map as it found it is then no longer due. */
  let versioned = !deps.stored || deps.restored === true;
  /** The newest save of each kind not yet ended, which may answer the next one asked for. */
  const newest: Record<SaveKind, AskedSave | null> = { plain: null, restore: null, copy: null, name: null };
  /** Saves asked for and not yet ended; each starts once the one before it ended. */
  let asked = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let link: SaveLink | null = null;
  let nextId = 0;
  /** Each save posted and not yet answered, with the store revision of a plain one. */
  const pending = new Map<
    number,
    { readonly settle: (response: SaveResponse) => void; readonly own: string | null }
  >();
  /** The store revisions of plain saves a dead worker never answered, any of which the store may
   *  hold; known again once a save is answered. */
  let unanswered: readonly string[] = [];

  let typing = false;
  const unsaved = (): boolean =>
    typing ||
    (model.generation > savedGeneration && (savedState === undefined || deps.history?.state !== savedState));
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  let wasUnsaved = unsaved();
  const follow = (): void => {
    if (unsaved() === wasUnsaved) return;
    wasUnsaved = !wasUnsaved;
    tell();
  };
  let following = false;
  // Read once the change is over: an undo moves the history's state only after its last change.
  const stopModel = model.listen(() => {
    if (following) return;
    following = true;
    queueMicrotask(() => {
      following = false;
      follow();
    });
  });

  const connected = (): SaveLink => {
    if (link !== null) return link;
    const opened = deps.connect();
    opened.listen(
      (response) => {
        const waiting = pending.get(response.id);
        pending.delete(response.id);
        if (waiting !== undefined && waiting.own !== null && response.kind === 'saved') unanswered = [];
        waiting?.settle(response);
      },
      (error) => {
        // The next save starts another worker with the map as it then stands.
        if (link === opened) link = null;
        opened.close();
        for (const [id, { settle, own }] of pending) {
          if (own !== null) unanswered = [...unanswered, own];
          settle({ kind: 'refused', id, failure: failedOf(error) });
        }
        pending.clear();
      },
    );
    const desktop = deps.desktopPort();
    try {
      // The lowering tables travel with the map, cloned once per worker: a worker fetching the content
      // itself would parse the whole IR again and hold all of it for the few tables it reads.
      opened.post(
        {
          kind: 'open',
          map: postedMap(model),
          stored: storedRevision,
          storedAt: storeAt,
          storedKey: storeKey,
          own: unanswered,
          versioned,
          content: deps.content,
          names: deps.names,
          desktop,
        },
        desktop === null ? [] : [desktop],
      );
    } catch (error) {
      // A worker that never got the map answers no save: the next save starts another.
      opened.close();
      throw error;
    }
    link = opened;
    return opened;
  };
  /** Posts the request `made` makes of its id, its `transfer` buffers moved; `own` is the store
   *  revision a plain save writes. */
  const post = (
    made: (id: number) => SaveRequest,
    own: string | null,
    transfer: Transferable[] = [],
  ): Promise<SaveResponse> => {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, { settle: resolve, own });
      try {
        connected().post(made(id), transfer);
      } catch (error) {
        pending.delete(id);
        resolve({ kind: 'refused', id, failure: failedOf(error) });
      }
    });
  };
  const ask = async (
    order: Omit<Extract<SaveRequest, { kind: 'save' }>, 'kind' | 'id'>,
  ): Promise<SaveResponse> => {
    const response = await post(
      (id) => ({ kind: 'save', id, ...order }),
      order.copy === undefined ? order.revision : null,
      order.preview === undefined ? [] : [order.preview.rgba.buffer],
    );
    if (response.kind === 'saved' && response.wrote && order.copy === undefined) {
      storeAt = order.revision;
      storeKey = null;
    }
    return response;
  };
  /** The files of the listed assets the library is not known to hold; every listed one for a copy. */
  const assetsToSend = (all: boolean): Map<AssetId, MapAssetFile> => {
    const files = new Map<AssetId, MapAssetFile>();
    for (const { id } of model.meta.assets) {
      const file = all || !storedAssets.has(id) ? model.assetFiles.get(id) : undefined;
      if (file !== undefined) files.set(id, file);
    }
    return files;
  };
  /** The terrain preview baked now when one is due, else null; a bake that fails is passed over. */
  const bakedPreview = async (copy: boolean): Promise<RgbaImage | null> => {
    if (deps.preview === undefined || !previewDue(copy)) return null;
    try {
      return await deps.preview();
    } catch (error) {
      diag.warn('content', `the map's preview was not baked: ${String(error)}`);
      return null;
    }
  };
  /** Once a save stored the open map's documents, a save of its terrain preview alone when one is
   *  due; one that fails leaves the map saved without it, and the next save tries again. */
  const storePreview = async (): Promise<void> => {
    // A copy goes into the library only by a save the author asked for.
    if (storedRevision === null) return;
    const bakedAt = model.generation;
    const preview = await bakedPreview(false);
    if (preview === null) return;
    const response = await ask({
      revision: deps.revision(),
      changes: [],
      assets: new Map(),
      stamp: deps.stamp(),
      preview,
    });
    if (response.kind === 'saved') previewAt = response.preview ? bakedAt : null;
    else diag.warn('content', `the map's preview was not stored (${response.kind})`);
  };
  /** One save of the model as it stood at change count `at` and history state `state`. */
  const run = async (
    kind: SaveKind,
    copy: CopyStamp | undefined,
    at: number,
    state: object | undefined,
    versionName: VersionName | undefined,
  ): Promise<SaveOutcome> => {
    const stamp = deps.stamp();
    const posted = changes();
    // A copy takes its preview along, this being the copy's only save; the open map's documents never
    // wait for one, which `storePreview` writes after them. Baked after the changes are read, a copy's
    // picture may show a stroke ended since.
    const preview = copy === undefined ? null : await bakedPreview(true);
    const response = await ask({
      revision: deps.revision(),
      changes: posted,
      assets: assetsToSend(copy !== undefined),
      stamp,
      ...(copy === undefined ? {} : { copy }),
      ...(kind === 'restore' ? { restore: true } : {}),
      ...(versionName === undefined ? {} : { versionName }),
      ...(preview === null ? {} : { preview }),
    });
    if (response.kind !== 'saved') {
      failure =
        response.kind === 'refused'
          ? response.failure
          : { kind: 'failed', message: `the save worker answered a save with ${response.kind}` };
      return { saved: false, failure };
    }
    if (copy === undefined) {
      const editor = posted.find((change) => change.document === 'editor');
      if (editor?.document === 'editor') storedMarks = editor.editor.intended;
      savedGeneration = at;
      savedState = state;
      wasUnsaved = unsaved();
      storedRevision = response.revision;
      storedVersion = response.version;
      storedAssets = new Set(response.assets);
      if (!response.preview) previewAt = null;
      if (response.wrote || savedAt === null) savedAt = stamp.at;
      if (response.wrote) versioned = true;
      failure = null;
      await storePreview();
    }
    return {
      saved: true,
      mapId: response.mapId,
      title: copy?.title ?? model.meta.title,
      ...(response.named === undefined ? {} : { named: response.named }),
      ...(response.sessionVersionLost === true ? { sessionVersionLost: true as const } : {}),
    };
  };
  /** Whether the open map has its name in the library: a copy takes its copy name at its first save. */
  let named = deps.stored;
  /** `copy` under its copy name; for the open copy's first save, its copy name put in the model as a
   *  step of the history. A title no listed map carries stays, and takes no step. */
  const nameCopy = async (copy: CopyStamp | undefined): Promise<CopyStamp | undefined> => {
    let given = model.meta.title;
    let title = await deps.copyTitle(given);
    // A name the author gave while the lists were read is asked about in its turn, never written over.
    while (model.meta.title !== given) {
      given = model.meta.title;
      title = await deps.copyTitle(given);
    }
    if (copy !== undefined) return title === null ? copy : { ...copy, title };
    named = true;
    if (title === null) return undefined;
    const next = { ...model.meta, title };
    if (deps.history === undefined) model.setMeta(next, ['texts']);
    else
      commitDocumentEdit(model, deps.history, {
        stage: 'texts',
        subMap: null,
        step: COPY_NAME_STEP,
        swaps: [{ document: 'meta', base: model.meta, next, parts: ['texts'] }],
      });
    return undefined;
  };
  const start = (kind: SaveKind, copy?: CopyStamp, versionName?: VersionName): Promise<SaveOutcome> => {
    const last = newest[kind];
    // Each naming is its own: another version name is never answered by the save of the one before.
    if (kind !== 'name' && last !== null && (last.at === null || last.at === model.generation))
      return last.outcome;
    let at: number | null = null;
    const begin = async (): Promise<SaveOutcome> => {
      const stamp = copy !== undefined || !named ? await nameCopy(copy) : undefined;
      try {
        // A worker started now takes the map as it stands, before the changes are read.
        connected();
      } catch (error) {
        failure = failedOf(error);
        return { saved: false, failure };
      }
      at = model.generation;
      return run(kind, stamp, at, deps.history?.state, versionName);
    };
    const outcome = (asked === 0 ? begin() : queue.then(begin)).finally(() => {
      asked -= 1;
      if (newest[kind] === save) newest[kind] = null;
      tell();
    });
    const save: AskedSave = {
      get at() {
        return at;
      },
      outcome,
    };
    newest[kind] = save;
    asked += 1;
    // A save asked for at once may overtake a preview still being baked, which the queue holds too.
    queue = Promise.allSettled([queue, outcome]);
    tell();
    return outcome;
  };

  // Started with the editor, not with the first save: a build the host has since dropped could no
  // longer fetch the worker, and the map would have no way into the library.
  try {
    connected();
  } catch (error) {
    diag.warn('content', `no save worker started with the editor: ${String(error)}`);
  }

  return {
    mapId: model.meta.header.map,
    get status() {
      if (asked > 0) return 'saving';
      if (failure !== null) return 'failed';
      return unsaved() ? 'unsaved' : 'saved';
    },
    get stored() {
      return storedRevision !== null;
    },
    get unsaved() {
      return unsaved();
    },
    get unsavedSteps() {
      return savedState === undefined ? null : (deps.history?.stepsTo(savedState) ?? null);
    },
    get failure() {
      return failure;
    },
    get savedAt() {
      return savedAt;
    },
    get storedIdentity() {
      if (storedRevision === null) return null;
      return storedVersion === undefined
        ? { revision: storedRevision }
        : { revision: storedRevision, version: storedVersion };
    },
    save: () => start('plain'),
    saveCopy: (copy) => start('copy', copy),
    restoreAndSave: () => start('restore'),
    nameVersion: (name) => start('name', undefined, name),
    storePreview() {
      const stored = queue.then(storePreview);
      queue = stored.catch(() => undefined);
      return stored;
    },
    settled: () => queue.then(() => undefined),
    async exportZip() {
      const response = await post(
        (id) => ({
          kind: 'export',
          id,
          changes: changes(),
          assets: assetsToSend(true),
          stamp: deps.stamp(),
        }),
        null,
      );
      if (response.kind === 'exported') return { kind: 'zip', zip: response.zip };
      return response.kind === 'notExported'
        ? { kind: 'missing', file: response.missing }
        : { kind: 'failed' };
    },
    get typing() {
      return typing;
    },
    setTyping(now) {
      typing = now;
      follow();
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      stopModel();
      listeners.clear();
      link?.close();
      link = null;
    },
  };
}

const failedOf = (error: unknown): SaveFailure => ({
  kind: 'failed',
  message: error instanceof Error ? error.message : String(error),
});

/** Whether two lists hold the same marks in the same order. */
function sameMarks(a: EditorDocument['intended'], b: EditorDocument['intended']): boolean {
  return (
    a.length === b.length && a.every((mark, at) => b[at] !== undefined && markKey(mark) === markKey(b[at]))
  );
}

/** A save worker of this page. */
export function workerSaveLink(): SaveLink {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return {
    post: (request, transfer = []) => worker.postMessage(request, transfer),
    listen(receive, failed) {
      worker.onmessage = (event: MessageEvent<SaveResponse>) => receive(event.data);
      worker.onerror = (event) => failed(new Error(event.message || 'The save worker failed'));
      worker.onmessageerror = () => failed(new Error('A save answer could not be read'));
    },
    close: () => worker.terminate(),
  };
}
