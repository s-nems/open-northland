import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  type LandscapeRefusal,
  landscapeRefusal,
  placeLandscapeObject,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { MapPick } from '../../shell/armed.js';
import type { CatalogueEntry } from './catalogue.js';
import type { GhostView } from './ghost.js';

/** The map as „Postaw” uses it. */
export interface ObjectsMap {
  /** Arm the map for `pick`, ending any pick armed before. */
  arm(pick: MapPick): void;
  /** End the armed pick without calling it cancelled. */
  release(): void;
  /** What the left button does now for the armed tool. */
  hint(mouse: string): void;
  /** Show the ghost, or hide it with null. */
  ghost(view: GhostView | null): void;
  /** Whether a building's walls stand on node `(hx, hy)` in the world the view shows: the game clears the
   *  landscape objects there when it places the building. */
  buildingAt(hx: number, hy: number): boolean;
  /** An owner's colour on the map. */
  ownerColour(player: number): number;
}

/** What „Postaw” places now. */
export interface Placing {
  readonly entry: CatalogueEntry;
  readonly level: number;
  readonly owner: number | null;
}

export interface PlaceToolDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  readonly history: History;
  readonly grounds: GroundTable;
  readonly map: ObjectsMap;
  /** The sprite the map's loader gives a kind at a level. */
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly toast: (text: string) => void;
  readonly placing: () => Placing;
  /** Alt + click took the object standing on a node: its kind, level and owner. */
  readonly took: (name: string, level: number, owner: number | null) => void;
  /** Esc or the right button put the tool down. */
  readonly putDown: () => void;
}

/** „Postaw” on the map: armed, it follows the pointer with the ghost and places on a click. */
export interface PlaceTool {
  arm(): void;
  /** Put the tool down without calling it cancelled, as leaving the stage does. */
  release(): void;
  /** What it places changed: the ghost and the hint follow. */
  refresh(): void;
  dispose(): void;
}

/**
 * „Postaw” (UI.md "Tools"): each click places one object of the chosen kind, level and owner as one
 * undo step and the tool stays armed; a spot the placement refuses shows the ghost red with the reason,
 * which also replaces the left button's hint, and a click there places nothing. Alt + click takes the
 * kind, level and owner of the object on the node. The ghost hides over the object just placed until
 * the pointer leaves its node.
 */
export function createPlaceTool(deps: PlaceToolDeps): PlaceTool {
  const { words, model, map } = deps;
  const { terrain } = model.main;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  let armed = false;
  let hover: Tile | null = null;
  /** The node of the object just placed, until the pointer leaves it or the history steps. */
  let placedAt: Tile | null = null;
  /** Set while the tool's own placement changes the map. */
  let ownEdit = false;
  /** The sprite of the kind and level the ghost shows, by `name:level`. */
  let sprite: { readonly key: string; readonly sprite: MapObjectSprite | null } | null = null;
  let wanted = '';

  const refusalAt = (at: Tile, placing: Placing): LandscapeRefusal | null => {
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    const refusal = landscapeRefusal(terrain, deps.grounds, placing.entry.kind, place);
    return refusal ?? (map.buildingAt(at.col, at.row) ? 'taken' : null);
  };
  const draw = (): void => {
    if (!armed) return;
    const placing = deps.placing();
    const key = `${placing.entry.kind.name}:${placing.level}`;
    if (key !== wanted) {
      wanted = key;
      void deps.sprite(placing.entry.kind.name, placing.level).then((drawn) => {
        if (wanted !== key) return;
        sprite = { key, sprite: drawn };
        draw();
      });
    }
    const placesText = formatMessage(words.mouse.places, { kind: placing.entry.label });
    const same =
      hover !== null && placedAt !== null && hover.col === placedAt.col && hover.row === placedAt.row;
    if (hover === null || same) {
      map.hint(placesText);
      map.ghost(null);
      return;
    }
    const refusal = refusalAt(hover, placing);
    const reason = refusal === null ? null : words.refusals[refusal];
    map.hint(reason === null ? placesText : formatMessage(words.mouse.refused, { reason }));
    map.ghost({
      sprite: sprite?.key === key ? sprite.sprite : null,
      hx: hover.col,
      hy: hover.row,
      ring: placing.owner === null ? null : map.ownerColour(placing.owner),
      refusal: reason,
    });
  };
  const place = (at: Tile): void => {
    const placing = deps.placing();
    if (refusalAt(at, placing) !== null) return;
    const step = {
      name: { key: 'objects.steps.place', params: { kind: placing.entry.label } },
      stage: 'objects',
    } as const;
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    ownEdit = true;
    try {
      const refused = placeLandscapeObject(
        model,
        deps.history,
        null,
        deps.grounds,
        placing.entry.kind,
        place,
        step,
      );
      if (refused !== null) return;
    } finally {
      ownEdit = false;
    }
    placedAt = at;
    draw();
  };
  const take = (at: Tile): void => {
    const node = at.row * nodeWidth + at.col;
    const type = terrain.lanes.objectType[node] ?? NO_OBJECT;
    const name = terrain.names.objects[type];
    if (type === NO_OBJECT || name === undefined) {
      deps.toast(words.nothingToPick);
      return;
    }
    const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
    deps.took(name, terrain.lanes.objectLevel[node] ?? 0, owner === NO_OWNER ? null : owner);
  };
  // An undo or redo changes what stands where, and ends the hiding over the object just placed.
  const stop = model.listen((change) => {
    if (change.kind !== 'nodes' || change.subMap !== null || change.lane !== 'objectType') return;
    if (!ownEdit) placedAt = null;
    draw();
  });

  return {
    arm() {
      // Armed already: arming again would cancel the tool's own pick and put it down.
      if (armed) {
        draw();
        return;
      }
      armed = true;
      placedAt = null;
      map.arm({
        purpose: '',
        mouse: formatMessage(words.mouse.places, { kind: deps.placing().entry.label }),
        drag: null,
        stays: true,
        continuous: true,
        tool: true,
        hovering(at) {
          if (at?.col !== placedAt?.col || at?.row !== placedAt?.row) placedAt = null;
          hover = at;
          draw();
        },
        picked(at, _size, alt) {
          if (alt) take(at);
          else place(at);
        },
        cancelled() {
          armed = false;
          map.ghost(null);
          deps.putDown();
        },
      });
      draw();
    },
    release() {
      if (!armed) return;
      armed = false;
      map.ghost(null);
      map.release();
    },
    refresh: draw,
    dispose() {
      armed = false;
      stop();
      map.ghost(null);
    },
  };
}
