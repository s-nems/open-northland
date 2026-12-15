import type { SubMapId } from '@open-northland/data';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { workerScopeWorlds } from '../../../src/editor/agent/scope-worlds.js';
import type { EditorWorld } from '../../../src/editor/view/world/build.js';
import { worldDocumentsOf } from '../../../src/editor/view/world/documents.js';
import type { EditorWorldContent } from '../../../src/editor/view/world/rebuild.js';
import type { BuiltWorld, startWorld } from '../../../src/editor/view/world/start.js';

/** The world every fake worker builds; the scope worlds hand it on unread. */
const WORLD = {} as EditorWorld;
const CONTENT: EditorWorldContent = { ir: {} as ContentIr, content: null };
const OTHER_CONTENT: EditorWorldContent = { ir: {} as ContentIr, content: null };

/** A worker the scope worlds started: its scope, whether it was let go, and its first build. */
interface FakeWorker {
  readonly scope: SubMapId | null;
  disposed: boolean;
  built(): void;
}

/** Starts that build nothing until a test says a worker built its first world, of the documents as
 *  they stand then. */
function fakeStarts(model: MapModel): { start: typeof startWorld; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const start: typeof startWorld = (_model, scope) => {
    let resolve: (built: BuiltWorld) => void = () => undefined;
    const first = new Promise<BuiltWorld>((done) => {
      resolve = done;
    });
    let newest: BuiltWorld | null = null;
    const worker: FakeWorker = {
      scope,
      disposed: false,
      built() {
        newest = {
          world: WORLD,
          request: { terrain: null, script: null, entities: null },
          documents: worldDocumentsOf(model, scope),
        };
        resolve(newest);
      },
    };
    workers.push(worker);
    return {
      first,
      newest: () => newest,
      lowered: () => null,
      host: {
        request: () => undefined,
        idle: async () => undefined,
        behind: () => false,
        ask: () => Promise.reject(new Error('the fake worker answers nothing')),
        buildOf: () => undefined,
        park: () => null,
        dispose() {
          worker.disposed = true;
        },
      },
    };
  };
  return { start, workers };
}

function scopeWorlds() {
  const model = openMapModel(openedFixture().map);
  const { start, workers } = fakeStarts(model);
  return { worlds: workerScopeWorlds(model, start), workers };
}

describe('workerScopeWorlds', () => {
  it('holds one worker, built anew for another scope or other content, and kept while both stay', async () => {
    const { worlds, workers } = scopeWorlds();
    const main = worlds.current(null, CONTENT);
    workers[0]?.built();
    expect((await main)?.world).toBe(WORLD);
    const sub = worlds.current(SUB_MAP, CONTENT);
    workers[1]?.built();
    await sub;
    const otherContent = worlds.current(SUB_MAP, OTHER_CONTENT);
    workers[2]?.built();
    await otherContent;
    await worlds.current(SUB_MAP, OTHER_CONTENT);
    expect(workers.map(({ scope, disposed }) => [scope, disposed])).toEqual([
      [null, true],
      [SUB_MAP, true],
      [SUB_MAP, false],
    ]);
  });

  it("lets a scope's worker go once that scope is released, and no other scope's", async () => {
    const { worlds, workers } = scopeWorlds();
    const sub = worlds.current(SUB_MAP, CONTENT);
    workers[0]?.built();
    await sub;
    worlds.release(null);
    expect(workers[0]?.disposed).toBe(false);
    worlds.release(SUB_MAP);
    expect(workers[0]?.disposed).toBe(true);
  });

  it('answers null to what waits on a worker let go, and builds anew when asked again', async () => {
    const { worlds, workers } = scopeWorlds();
    const waiting = worlds.current(SUB_MAP, CONTENT);
    worlds.dispose();
    expect(await waiting).toBeNull();
    expect(workers[0]?.disposed).toBe(true);
    const again = worlds.current(SUB_MAP, CONTENT);
    workers[1]?.built();
    expect((await again)?.world).toBe(WORLD);
  });
});
