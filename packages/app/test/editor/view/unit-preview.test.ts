import type { TerrainEntities } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import { makeElevationField, type PlacementGhost } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { JOB_OF } from '../../../../editor/test/fixtures/people.js';
import type { ShownWorld } from '../../../src/editor/view/drawn-world.js';
import { createUnitPreview } from '../../../src/editor/view/unit-preview.js';

type Unit = ScriptDocument['units'][number];

const SIZE = 10;
const HQ: Unit = { id: 'u1', kind: 'building', hx: 4, hy: 4, seat: 0, houseType: 'hq', set: 'viking' };
const WOMAN: Unit = {
  id: 'u2',
  kind: 'person',
  hx: 6,
  hy: 4,
  seat: 0,
  profession: 'civilian',
  sex: 'female',
};
const NONE: TerrainEntities = {
  buildings: [],
  humans: [],
  animals: [],
  vehicles: [],
  guides: [],
  familyLinks: [],
};
const WITH_HQ: TerrainEntities = {
  ...NONE,
  buildings: [{ houseType: 'hq', set: 'viking', stage: 0, player: 0, hx: 4, hy: 4 }],
};

/** A preview whose renderer keeps the ghost it was given and whose world shows what the test says. */
function previewed(documents: { units: readonly Unit[] }) {
  const ghosts: (PlacementGhost | null)[] = [];
  let shown: Pick<ShownWorld, 'entities' | 'edited'> = { entities: NONE, edited: new Set() };
  let listener: (shown: Pick<ShownWorld, 'entities' | 'edited'>) => void = () => {};
  const preview = createUnitPreview({
    renderer: { updatePlacementGhost: (ghost) => ghosts.push(ghost), addViewMarks: () => {} },
    world: {
      shown: () => shown,
      listen: (next) => {
        listener = next;
        return () => {};
      },
    },
    units: () => documents.units,
    jobOf: (unit) => (unit.kind === 'person' ? JOB_OF(unit) : undefined),
    cells: { width: SIZE, height: SIZE, liftAt: () => 0 },
    elevation: makeElevationField(new Array(SIZE * SIZE).fill(0), SIZE, SIZE),
    houseType: ({ houseType }) => ({ look: 1, typeId: 1, tribe: 1, record: houseType }),
    footprintOf: () => undefined,
    plotAt: () => undefined,
    ownerColour: () => 0xff0000,
  });
  const show = (entities: TerrainEntities | null, edited: ReadonlySet<UnitId> = new Set()) => {
    shown = { entities, edited };
    listener(shown);
  };
  return { preview, ghosts, show };
}

describe('the units shown before the world has them', () => {
  it('a placed building keeps its ghost until a world that has it is shown, or the documents lose it', () => {
    const documents = { units: [HQ, WOMAN] };
    const { preview, ghosts, show } = previewed(documents);
    preview.hold([HQ, WOMAN]);
    expect(ghosts.at(-1)).toMatchObject({ kind: 'building', col: 4, row: 4, look: 1 });
    // A world built before the edit holds none of them.
    show(NONE);
    expect(ghosts.at(-1)).toMatchObject({ kind: 'building', col: 4, row: 4 });
    show(WITH_HQ);
    expect(ghosts.at(-1)).toBeNull();
    preview.hold([HQ]);
    // An undo took the building away before its world was built.
    documents.units = [];
    show(NONE);
    expect(ghosts.at(-1)).toBeNull();
  });

  it('lets a held unit go once the world shown draws it where it now stands, and holds none it draws already', () => {
    const documents = { units: [HQ, WOMAN] };
    const { preview, ghosts, show } = previewed(documents);
    preview.hold([HQ, WOMAN]);
    show(NONE, new Set([HQ.id]));
    expect(ghosts.at(-1)).toBeNull();
    expect(preview.heldAt(WOMAN.hx, WOMAN.hy)).toBe(1);
    preview.hold([HQ]);
    expect(preview.heldAt(HQ.hx, HQ.hy)).toBe(0);
    expect(ghosts.at(-1)).toBeNull();
  });

  it('a hovered start shows its headquarters red where it may not stand, over a held one, until the cursor leaves', () => {
    const { preview, ghosts } = previewed({ units: [HQ] });
    preview.hold([HQ]);
    const next = { ...HQ, id: 'u9', hx: 8 } as const;
    preview.hover([next], true);
    expect(ghosts.at(-1)).toMatchObject({ kind: 'building', col: 8, refused: true });
    preview.hover(null, false);
    expect(ghosts.at(-1)).toMatchObject({ kind: 'building', col: 4 });
  });
});
