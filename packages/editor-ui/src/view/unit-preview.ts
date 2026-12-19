import type { BuildingFootprint, TerrainEntities } from '@open-northland/data';
import { type BuildingHouse, houseKey, loweredHouse } from '@open-northland/editor/objects';
import {
  type LoweredFigure,
  NO_PEOPLE_NAME,
  type Person,
  type ScriptDocument,
  type UnitId,
} from '@open-northland/map-format';
import type { ElevationField, PlacementGhost, Viewport, WorldRenderer } from '@open-northland/render';
import type { GhostPlotAt } from '@open-northland/world-view/placement/ghost-plot';
import type { CellGrid } from '../layers/cells.js';
import { createMarksLayer, type MemberMark } from '../marks/layer.js';
import type { ShownWorld } from './drawn-world.js';
import { type PlacedKind, placedKindOf } from './world-units.js';

type Unit = ScriptDocument['units'][number];

/** The id a unit stands under before it is placed, in its trial and its ghost: the format refuses a
 *  negative number, so no unit of an opened map holds it. */
export const PREVIEW_UNIT_ID: UnitId = 'u-1';

/**
 * Units the map shows before the world the view draws has them:
 * those the next click would place, and those an edit placed while the world that has them still
 * builds. A building shows as its ghost, the hovered one before a held one, the others as a mark on
 * their node in their owner's colour, round for a person or an animal, square for the rest.
 */
export interface UnitPreview {
  /** Show `units` where a click would place them, their first building red where `refused`; null shows
   *  none. */
  hover(units: readonly Unit[] | null, refused: boolean): void;
  /** Hold `units`, which the edit just made put on their nodes, until a world the view draws has each of
   *  them, or draws them where they now stand, or the documents no longer have them. */
  hold(units: readonly Unit[]): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  /** How many held units stand on node `(hx, hy)`, each drawn as a ghost or a mark. */
  heldAt(hx: number, hy: number): number;
  dispose(): void;
}

export interface UnitPreviewDeps {
  readonly renderer: Pick<WorldRenderer, 'updatePlacementGhost' | 'addViewMarks'>;
  /** The worlds the view draws: the one shown, and each told once it or its units are shown anew. */
  readonly world: {
    shown(): Pick<ShownWorld, 'edited'>;
    listen(listener: (shown: Pick<ShownWorld, 'entities' | 'edited'>) => void): () => void;
  };
  /** The documents' units as they stand. */
  readonly units: () => readonly Unit[];
  /** The tribe, job and what beside it the world's lowering names a person by; undefined for one the
   *  content has no job for. */
  readonly loweredAs: (unit: Person) => LoweredFigure | undefined;
  readonly cells: CellGrid;
  readonly elevation: ElevationField;
  /** A house's look and building type, and the house record it stands on with the record's tribe. */
  readonly houseType: (
    house: BuildingHouse,
  ) =>
    | { readonly look: number; readonly typeId: number; readonly tribe: number; readonly record: string }
    | undefined;
  /** The footprint a house standing as `look`, its row in `buildingLooks`, stands on. */
  readonly footprintOf: (look: number) => BuildingFootprint | undefined;
  readonly plotAt: GhostPlotAt;
  readonly ownerColour: (player: number) => number;
}

/** A unit of the wild has no owner's colour. An editor design value: the marks' parchment. */
const WILD_COLOUR = 0xf6ecd4;

/** How a world's lowered units name a placed unit: its kind, its node and what it is. */
function placedKey(kind: PlacedKind, hx: number, hy: number, what: string): string {
  return `${kind}:${hx},${hy}:${what}`;
}

/** What a person is as a world's lowered row names him: his profession's job as his role, his stage, a
 *  woman's sex, his hero and a soldier's weapon. */
function personWhat(
  role: string,
  beside: {
    readonly stage?: LoweredFigure['stage'] | undefined;
    readonly female?: true | undefined;
    readonly hero?: string | undefined;
    readonly weapon?: string | undefined;
  },
): string {
  const { stage, female, hero, weapon } = beside;
  return JSON.stringify([role, stage ?? null, female === true, hero ?? null, weapon ?? null]);
}

function unitKey(unit: Unit, loweredAs: UnitPreviewDeps['loweredAs']): string {
  switch (unit.kind) {
    case 'building':
      return placedKey(unit.kind, unit.hx, unit.hy, houseKey(unit));
    case 'person': {
      if (unit.noPeople === true)
        return placedKey(unit.kind, unit.hx, unit.hy, personWhat(NO_PEOPLE_NAME, {}));
      const lowered = loweredAs(unit);
      const what = lowered === undefined ? personWhat(unit.profession, {}) : personWhat(lowered.job, lowered);
      return placedKey(unit.kind, unit.hx, unit.hy, what);
    }
    case 'monster':
      return placedKey(placedKindOf(unit), unit.hx, unit.hy, unit.species);
    case 'vehicle':
      return placedKey(unit.kind, unit.hx, unit.hy, unit.vehicleType);
    case 'animal':
      return placedKey(unit.kind, unit.hx, unit.hy, unit.species);
    case 'signpost':
      return placedKey(unit.kind, unit.hx, unit.hy, '');
  }
}

/** What the world built from `entities` holds, as {@link unitKey} names it. */
function worldKeys(entities: TerrainEntities): ReadonlySet<string> {
  return new Set([
    ...entities.buildings.map((row) => placedKey('building', row.hx, row.hy, houseKey(loweredHouse(row)))),
    // A monster's row names its species and no role.
    ...entities.humans.map((row) =>
      placedKey(
        'person',
        row.hx,
        row.hy,
        row.species ?? personWhat(row.role ?? '', { ...row, weapon: row.equipment?.weapon }),
      ),
    ),
    ...entities.vehicles.map((row) => placedKey('vehicle', row.hx, row.hy, row.type)),
    ...entities.animals.map((row) => placedKey('animal', row.hx, row.hy, row.species)),
    ...entities.guides.map((row) => placedKey('signpost', row.hx, row.hy, '')),
  ]);
}

export function createUnitPreview(deps: UnitPreviewDeps): UnitPreview {
  const marks = createMarksLayer(deps.cells, deps.elevation);
  deps.renderer.addViewMarks(marks.container);
  let hovered: readonly Unit[] = [];
  let refused = false;
  let held: readonly Unit[] = [];

  const ghostOf = (unit: Unit, red: boolean): PlacementGhost | null => {
    if (unit.kind !== 'building') return null;
    const type = deps.houseType(unit);
    if (type === undefined) return null;
    const plot = deps.plotAt(deps.footprintOf(type.look), unit.hx, unit.hy);
    return {
      kind: 'building',
      col: unit.hx,
      row: unit.hy,
      buildingType: type.typeId,
      look: type.look,
      ...(plot === undefined ? {} : { plot }),
      ...(red ? { refused: true } : {}),
    };
  };

  const draw = (): void => {
    const heldBuilding = [...held].reverse().find((unit) => unit.kind === 'building');
    const hoverBuilding = hovered.find((unit) => unit.kind === 'building');
    // What a click would place shows as itself, red where refused; a held building waits as a mark.
    const ghosted = hoverBuilding ?? heldBuilding;
    const ghost = ghosted === undefined ? null : ghostOf(ghosted, ghosted === hoverBuilding && refused);
    deps.renderer.updatePlacementGhost(ghost);
    const marked = [...held, ...(refused ? [] : hovered)].filter(
      (unit) => ghost === null || unit !== ghosted,
    );
    marks.show({
      places: [],
      routes: [],
      members: marked.map(
        (unit): MemberMark => ({
          hx: unit.hx,
          hy: unit.hy,
          round: unit.kind === 'person' || unit.kind === 'monster' || unit.kind === 'animal',
          colour: unit.seat === 'wild' ? WILD_COLOUR : deps.ownerColour(unit.seat),
          label: null,
          lit: false,
        }),
      ),
    });
  };

  const release = (shown: Pick<ShownWorld, 'entities' | 'edited'>): void => {
    if (held.length === 0) return;
    // A world drawn without its units holds none of them, and never will until the documents change.
    const inWorld = shown.entities === null ? null : worldKeys(shown.entities);
    const standing = (unit: Unit) => `${unit.id}@${unit.hx},${unit.hy}`;
    const placed = new Set(deps.units().map(standing));
    held =
      inWorld === null
        ? []
        : held.filter(
            (unit) =>
              placed.has(standing(unit)) &&
              !inWorld.has(unitKey(unit, deps.loweredAs)) &&
              !shown.edited.has(unit.id),
          );
    draw();
  };
  const stop = deps.world.listen(release);

  return {
    hover(units, red) {
      hovered = units ?? [];
      refused = red;
      draw();
    },
    hold(units) {
      const { edited } = deps.world.shown();
      held = [...held, ...units.filter((unit) => !edited.has(unit.id))];
      draw();
    },
    frame: (view, scale) => marks.frame(view, scale),
    heldAt: (hx, hy) => held.filter((unit) => unit.hx === hx && unit.hy === hy).length,
    dispose() {
      stop();
      deps.renderer.updatePlacementGhost(null);
      marks.dispose();
    },
  };
}
