// @vitest-environment jsdom

import type { ServedMap } from '@open-northland/content/map-source/index';
import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostedMapWorld, MapBootPlan } from '../../../src/entries/map/boot.js';

const mocks = vi.hoisted(() => ({
  appDestroy: vi.fn(),
  sprites: vi.fn(),
  terrain: vi.fn(),
  haltOnMissingContent: vi.fn(),
  haltOnFailedRestore: vi.fn(),
  haltOnMissingGraphics: vi.fn(),
  haltOnUnknownSubMap: vi.fn(),
  haltOnRefusedMap: vi.fn(),
  source: vi.fn(),
  ir: vi.fn(),
  served: new Map<string, string>(),
  realContent: vi.fn(),
  contentHalted: Symbol('content halted'),
  webgl: vi.fn(),
  hostWorld: vi.fn(),
}));
vi.mock('@open-northland/render', async (original) => ({
  ...(await original<typeof import('@open-northland/render')>()),
  createWindowPixiApp: async () => ({ destroy: mocks.appDestroy, renderer: {} }),
}));
// Partial, as the settings store's below: the mock outlives this file in its worker.
vi.mock('@open-northland/client-shell/boot/progress', async (original) => ({
  ...(await original<typeof import('@open-northland/client-shell/boot/progress')>()),
  mountBootProgress: () => ({ begin: async () => undefined, finish: async () => undefined }),
}));
vi.mock('@open-northland/client-shell/settings/store', async (original) => {
  const store = await original<typeof import('@open-northland/client-shell/settings/store')>();
  return {
    ...store,
    // No project isolates modules, so this mock leaks into the files this worker runs afterwards: a
    // partial settings object makes a later diag report read an undefined nick and crash while it
    // redacts. Hand out full settings with only boot's fields overridden.
    readStoredSettings: () => ({ ...store.defaultSettings(), renderScale: 1, debugToolsEnabled: false }),
  };
});
vi.mock('@open-northland/content/ir/load', () => ({ loadIr: mocks.ir }));
/** A world sheet that grows no art. */
const GROWING = { sheet: {}, grow: async () => {}, growLooks: async () => false };
vi.mock('@open-northland/content/sprite-sheet/index', () => ({ resolveGrowingSpriteSheet: mocks.sprites }));
vi.mock('@open-northland/content/map/terrain', async (original) => ({
  ...(await original<typeof import('@open-northland/content/map/terrain')>()),
  loadRealTerrain: mocks.terrain,
}));
vi.mock('@open-northland/world-view/runtime/world/bootstrap', () => ({
  CONTENT_HALTED: mocks.contentHalted,
  loadLocalizedRealContentOrHalt: mocks.realContent,
  createWorldRenderer: () => {
    throw new Error('the early exits never reach the renderer');
  },
}));
vi.mock('@open-northland/world-view/runtime/world/halt', async (original) => ({
  ...(await original<typeof import('@open-northland/world-view/runtime/world/halt')>()),
  haltOnMissingContent: mocks.haltOnMissingContent,
  haltOnMissingGraphics: mocks.haltOnMissingGraphics,
  haltOnUnknownSubMap: mocks.haltOnUnknownSubMap,
  haltOnFailedRestore: mocks.haltOnFailedRestore,
}));
vi.mock('../../../src/entries/map/refused.js', () => ({ haltOnRefusedMap: mocks.haltOnRefusedMap }));
vi.mock('@open-northland/content/map-source/index', async (original) => ({
  ...(await original<typeof import('@open-northland/content/map-source/index')>()),
  findMapSource: async () => mocks.source(),
}));
vi.mock('@open-northland/content/map/content-names', async (original) => ({
  ...(await original<typeof import('@open-northland/content/map/content-names')>()),
  mapContentNamesOf: () => CONTENT_NAMES,
}));
vi.mock('@open-northland/platform/browser-support', async (original) => ({
  ...(await original<typeof import('@open-northland/platform/browser-support')>()),
  webglAvailable: mocks.webgl,
}));

import { MissingTerrainError } from '@open-northland/content/map/terrain';
import { setActiveLocale } from '@open-northland/i18n';
import {
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  type MapDocumentKind,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
} from '@open-northland/map-format';
import { CONTENT_NAMES, MAP_ID, SUB_MAP, storedFiles } from '../../../../editor/test/fixtures/map.js';
import { assembleMapWorld } from '../../../src/entries/map/boot.js';

/** Serves the editor fixture's map, its documents changed by `edit`. */
function serveFixture(edit: (kind: MapDocumentKind, text: string) => string | undefined = (_, text) => text) {
  mocks.served.clear();
  const { documents, subMaps } = storedFiles();
  for (const [kind, text] of Object.entries(documents) as [MapDocumentKind, string][]) {
    const served = edit(kind, text);
    if (served !== undefined) mocks.served.set(`/maps/${MAP_ID}${MAP_DOCUMENT_SUFFIXES[kind]}`, served);
  }
  for (const [, texts] of subMaps)
    for (const kind of SUB_MAP_DOCUMENTS) {
      const text = texts[kind];
      if (text !== undefined) mocks.served.set(`/maps/${MAP_ID}${subMapDocumentSuffix(SUB_MAP, kind)}`, text);
    }
}

const SESSION: GameSession = {
  world: { kind: 'map', mapId: 'forest' },
  seed: 1,
  seats: [{ player: 0, color: 0, mode: 'human' }],
  localSeat: 0,
  rules: NO_RULE_OVERRIDES,
  speed: 1,
};
const STAGED = { header: { tick: 40, mapId: null, view: null }, presentation: null };
/** The served map's files by path, any other path a 404, as the boot's plan hands them over. */
const SERVED: ServedMap = {
  fetch: async (path) => {
    const body = mocks.served.get(path);
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
  },
  editorDocument: false,
  rules: null,
};

/** A promise with its settle handles, for ordering the worker against the art load. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function plan(hostWorld: () => Promise<HostedMapWorld>, staged = true): MapBootPlan<HostedMapWorld> {
  return {
    hostWorld,
    mapId: null,
    stagedSave: staged ? STAGED : null,
    sessionFor: () => SESSION,
  };
}

const HOSTED = { host: {}, placements: {}, matchRules: {}, seed: 1 } as unknown as HostedMapWorld;

function assemble(boot: MapBootPlan<HostedMapWorld>) {
  return assembleMapWorld({} as HTMLCanvasElement, new URLSearchParams(), boot);
}

describe('assembleMapWorld with the world hosted during the art load', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.terrain.mockResolvedValue({});
    mocks.realContent.mockResolvedValue(null);
    mocks.webgl.mockReturnValue(true);
    mocks.ir.mockResolvedValue(null);
    mocks.source.mockReturnValue(null);
    setActiveLocale('pol');
  });

  it('halts before the renderer and the world when the browser gives no WebGL context', async () => {
    mocks.webgl.mockReturnValue(false);
    expect(await assemble(plan(mocks.hostWorld))).toBeNull();
    expect(mocks.haltOnMissingGraphics).toHaveBeenCalledTimes(1);
    expect(mocks.hostWorld).not.toHaveBeenCalled();
    expect(mocks.appDestroy).not.toHaveBeenCalled();
  });

  it('stops after the sprites when the staged save failed to restore, with one notice', async () => {
    const sprites = deferred<object>();
    mocks.sprites.mockReturnValue(sprites.promise);
    const assembled = assemble(plan(() => Promise.reject(new Error('restore failed'))));
    await vi.waitFor(() => expect(mocks.sprites).toHaveBeenCalled());
    sprites.resolve(GROWING);
    expect(await assembled).toBeNull();
    expect(mocks.haltOnFailedRestore).toHaveBeenCalledTimes(1);
    expect(mocks.terrain).not.toHaveBeenCalled();
    expect(mocks.haltOnMissingContent).not.toHaveBeenCalled();
  });

  it('halts the same way on a staged recording the world builder refused', async () => {
    mocks.sprites.mockResolvedValue(GROWING);
    const refused = {
      ...plan(() => Promise.reject(new Error('recorded on another build')), false),
      stagedReplay: true,
    };
    expect(await assemble(refused)).toBeNull();
    expect(mocks.haltOnFailedRestore).toHaveBeenCalledTimes(1);
  });

  it('shows only the restore notice when the sprites throw after the world failed', async () => {
    const sprites = deferred<object>();
    mocks.sprites.mockReturnValue(sprites.promise);
    const assembled = assemble(plan(() => Promise.reject(new Error('restore failed'))));
    await vi.waitFor(() => expect(mocks.sprites).toHaveBeenCalled());
    sprites.reject(new Error('atlas unreadable'));
    expect(await assembled).toBeNull();
    expect(mocks.haltOnFailedRestore).toHaveBeenCalledTimes(1);
  });

  it('halts on missing terrain after the worker is ready, without a restore notice', async () => {
    mocks.sprites.mockResolvedValue(GROWING);
    mocks.terrain.mockRejectedValue(new MissingTerrainError('no terrain'));
    expect(await assemble(plan(async () => HOSTED))).toBeNull();
    expect(mocks.haltOnMissingContent).toHaveBeenCalledTimes(1);
    expect(mocks.haltOnFailedRestore).not.toHaveBeenCalled();
    expect(mocks.appDestroy).toHaveBeenCalledTimes(1);
  });

  it('keeps the missing-terrain notice the only one when the restore fails afterwards', async () => {
    const hosting = deferred<HostedMapWorld>();
    mocks.sprites.mockResolvedValue(GROWING);
    mocks.terrain.mockRejectedValue(new MissingTerrainError('no terrain'));
    let settled = false;
    const assembled = assemble(plan(() => hosting.promise)).then((world) => {
      settled = true;
      return world;
    });
    await vi.waitFor(() => expect(mocks.haltOnMissingContent).toHaveBeenCalledTimes(1));
    // The boot waits for the worker it started, so the entry can dispose it.
    expect(settled).toBe(false);
    hosting.reject(new Error('restore failed'));
    expect(await assembled).toBeNull();
    expect(mocks.haltOnFailedRestore).not.toHaveBeenCalled();
  });

  it('stops before hosting the world when the content halted the boot', async () => {
    const hostWorld = vi.fn(async () => HOSTED);
    mocks.realContent.mockResolvedValue(mocks.contentHalted);
    expect(await assemble(plan(hostWorld, false))).toBeNull();
    expect(hostWorld).not.toHaveBeenCalled();
    expect(mocks.appDestroy).toHaveBeenCalledTimes(1);
  });

  it('refuses a sub-map its map does not list before the world is hosted', async () => {
    const hostWorld = vi.fn(async () => HOSTED);
    mocks.ir.mockResolvedValue({});
    serveFixture();
    const cave = { ...plan(hostWorld, false), mapId: MAP_ID, subMapId: 's99' as const, served: SERVED };
    expect(await assemble(cave)).toBeNull();
    expect(mocks.haltOnUnknownSubMap).toHaveBeenCalledExactlyOnceWith(MAP_ID, 's99');
    expect(hostWorld).not.toHaveBeenCalled();
    expect(mocks.appDestroy).toHaveBeenCalledTimes(1);
  });

  it('halts with the reason on a map the format refuses, rather than play part of it', async () => {
    const hostWorld = vi.fn(async () => HOSTED);
    mocks.ir.mockResolvedValue({});
    const map = { ...plan(hostWorld, false), mapId: MAP_ID, served: SERVED };
    // A terrain cut short, a briefing the store lacks, a map that is not there at all.
    serveFixture((kind, text) => (kind === 'terrain' ? text.slice(0, text.length / 2) : text));
    expect(await assemble(map)).toBeNull();
    serveFixture((kind, text) => (kind === 'briefing' ? undefined : text));
    expect(await assemble(map)).toBeNull();
    mocks.served.clear();
    expect(await assemble(map)).toBeNull();
    // Documents that read, of a tribe the content lacks.
    serveFixture((kind, text) => (kind === 'script' ? text.replaceAll('"viking"', '"troll"') : text));
    expect(await assemble(map)).toBeNull();
    // The log keeps what the sentence folds together: the reason, its document and what the store lacked.
    const missing = (...kinds: MapDocumentKind[]) =>
      kinds
        .map((kind) => ({ file: `${MAP_ID}${MAP_DOCUMENT_SUFFIXES[kind]}`, status: 404 }))
        .sort((a, b) => (a.file < b.file ? -1 : 1));
    const unlisted = { source: 'unlisted', stale: false };
    expect(mocks.haltOnRefusedMap.mock.calls).toEqual([
      [
        MAP_ID,
        'Pliki mapy są uszkodzone.',
        null,
        expect.objectContaining({
          stage: 'parse',
          reason: 'parse.invalidJson',
          document: 'terrain',
          params: { detail: expect.any(String) },
          absent: [],
          ...unlisted,
        }),
      ],
      [
        MAP_ID,
        'Brakuje części plików mapy.',
        null,
        expect.objectContaining({
          reason: 'parse.missingDocument',
          absent: missing('briefing'),
          ...unlisted,
        }),
      ],
      [
        MAP_ID,
        'Brakuje części plików mapy.',
        null,
        expect.objectContaining({
          reason: 'parse.missingDocument',
          absent: missing(...(Object.keys(MAP_DOCUMENT_SUFFIXES) as MapDocumentKind[])),
          ...unlisted,
        }),
      ],
      [
        MAP_ID,
        'Mapa używa plemienia, którego nie ma w tej wersji gry: „troll”.',
        null,
        expect.objectContaining({ stage: 'contentNames', reason: 'contentNames.missing', ...unlisted }),
      ],
    ]);
    expect(hostWorld).not.toHaveBeenCalled();
    expect(mocks.appDestroy).toHaveBeenCalledTimes(4);
  });

  it('offers the editor on a refused map of the editor, and not on one of a newer format', async () => {
    mocks.ir.mockResolvedValue({});
    mocks.source.mockReturnValue({ editor: true, entry: { players: [] } });
    const map = {
      ...plan(
        vi.fn(async () => HOSTED),
        false,
      ),
      mapId: MAP_ID,
      served: SERVED,
    };
    serveFixture((kind, text) => (kind === 'script' ? text.replaceAll('"viking"', '"troll"') : text));
    expect(await assemble(map)).toBeNull();
    serveFixture((_, text) => {
      const document = JSON.parse(text) as { readonly header: object };
      return JSON.stringify({ ...document, header: { ...document.header, format: MAP_FORMAT_VERSION + 1 } });
    });
    expect(await assemble(map)).toBeNull();
    expect(mocks.haltOnRefusedMap.mock.calls.map(([, , editor]) => editor)).toEqual([
      `?editor=${MAP_ID}&stage=check&fix=`,
      null,
    ]);
  });

  it('surfaces a sprite failure only once the worker it started has stood up', async () => {
    const hosting = deferred<HostedMapWorld>();
    mocks.sprites.mockRejectedValue(new Error('atlas unreadable'));
    let settled = false;
    const assembled = assemble(plan(() => hosting.promise, false)).catch((error: unknown) => {
      settled = true;
      throw error;
    });
    await vi.waitFor(() => expect(mocks.appDestroy).toHaveBeenCalled());
    expect(settled).toBe(false);
    hosting.resolve(HOSTED);
    await expect(assembled).rejects.toThrow('atlas unreadable');
    expect(mocks.haltOnFailedRestore).not.toHaveBeenCalled();
    expect(mocks.haltOnMissingContent).not.toHaveBeenCalled();
  });
});
