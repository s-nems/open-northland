import { describe, expect, it } from 'vitest';
import type { EditorWorld } from '../../../../src/editor/view/world/build.js';
import {
  createKeptWorlds,
  KEPT_WORLDS,
  type WorldDocuments,
} from '../../../../src/editor/view/world/kept-worlds.js';

/** Documents of a terrain keyed `lanes` whose patterns are `patterns`, made anew at each call. */
const documentsOf = (lanes: string, patterns: readonly string[] = ['grass']): WorldDocuments => ({
  lanes,
  names: { materials: [], patterns: [...patterns], transitions: [], objects: [], roadKinds: [] },
  fish: [],
  script: null,
  entities: null,
});

/** A world told apart from another by identity alone. */
const worldOf = (): EditorWorld => ({}) as EditorWorld;

describe("the editor's kept worlds", () => {
  it("find a world by its documents' values and its terrain by the lanes' key", () => {
    const kept = createKeptWorlds();
    const world = worldOf();
    kept.keep(documentsOf('1:2'), world);
    expect(kept.find(documentsOf('1:2'))).toBe(world);
    expect(kept.find(documentsOf('1:3'))).toBeNull();
    expect(kept.find(documentsOf('1:2', ['water']))).toBeNull();
  });

  it('keep the worlds of the latest documents, a world found counting as the newest', () => {
    const kept = createKeptWorlds();
    const worlds = Array.from({ length: KEPT_WORLDS + 1 }, worldOf);
    for (const [at, world] of worlds.slice(0, KEPT_WORLDS).entries())
      kept.keep(documentsOf(`${at}:0`), world);
    expect(kept.find(documentsOf('0:0'))).toBe(worlds[0]);
    kept.keep(documentsOf(`${KEPT_WORLDS}:0`), worlds[KEPT_WORLDS] ?? worldOf());
    // The one found last stays; the oldest not found since goes.
    expect(kept.find(documentsOf('0:0'))).toBe(worlds[0]);
    expect(kept.find(documentsOf('1:0'))).toBeNull();
    expect(kept.newest()).toBe(worlds[0]);
  });
});
