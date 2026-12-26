import { buildingLabel } from '@open-northland/content/labels';
import type { ContentSet, WallJoint } from '@open-northland/data';
import { bcp47Tag, compareLabels, currentLocale, type Locale } from '@open-northland/i18n';
import type { SessionClock } from '@open-northland/lockstep';
import type { Camera, ElevationField } from '@open-northland/render';
import { constructionBillForType, systems } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';
import { screenScale } from '@open-northland/world-view/camera/index';
import { clientToTile, type Tile } from '@open-northland/world-view/picking';
import type { KitPiece } from '@open-northland/world-view/placement/wall-pieces';
import type { Application } from 'pixi.js';
import { CATALOGUE_KINDS, type MenuBuildingEntry } from '../hud/tool-panel/building-menu.js';
import type { GameSpeedChangeCause, GameSpeedStateSpec } from '../hud/tool-panel/game-speed.js';
import {
  mountToolPanel,
  type PalisadeTools,
  type ToolPanelController,
  type ToolPanelOptions,
} from '../hud/tool-panel/index.js';
import type { HouseLook, HouseLookSource } from '../hud/tool-panel/placement.js';

/**
 * Wraps the tool panel with the wiring the map viewer and the acceptance scenes share, chiefly the
 * client-point to tile mapping that returns null off the map so a stray click never clamp-places.
 */

export interface GameToolPanelDeps
  extends Omit<ToolPanelOptions, 'screenToTile' | 'screenScale' | 'onSpeedChange'> {
  readonly app: Application;
  readonly camera: () => Camera;
  /** A placement click outside these bounds is rejected, never clamped to the border. */
  readonly mapSize: { readonly width: number; readonly height: number };
  /** Terrain-height field, so a click on a lifted hill resolves to the tile drawn there. */
  readonly elevation?: ElevationField;
  readonly onSpeed: ToolPanelOptions['onSpeedChange'];
}

export interface GameToolPanelHandle {
  readonly controller: ToolPanelController;
  /** True while a held placement, plan or tool takes every canvas press; asked before any world
   *  picking. */
  claimPointer(): boolean;
  /** Shared with the frame loop's build hover, so the ghost and the placement click resolve identically. */
  clientToTile(clientX: number, clientY: number): { col: number; row: number } | null;
  dispose(): void;
}

/**
 * Apply the panel's game-speed spec to the session clock. A `'cycle'` sets the multiplier and
 * un-pauses; a `'pause-toggle'` flips only the pause flag, since writing the multiplier would replace a
 * fractional `?speed=` seed with the button's discrete steps.
 */
export function applyGameSpeed(
  clock: SessionClock,
  spec: GameSpeedStateSpec,
  cause: GameSpeedChangeCause,
): void {
  clock.setPaused(spec.state === 'paused');
  if (cause === 'cycle' && spec.state !== 'paused') clock.setSpeed(spec.tickMultiplier);
}

/**
 * The content set's building types the construction window lists, labelled through the viking
 * catalog and localized to `lang`; the English catalog label is the fallback when a language has no
 * authored name. As the original's selection window, it skips the vehicles and the wonders, and a
 * type that costs nothing: the headquarters stands from the map and the wall segment comes from the
 * wall tool, never from the catalogue. Each entry carries the from-scratch bill the sim charges, times
 * the match's building cost factor.
 * The entries are in `lang`'s alphabetical order, not the content's.
 */
export function menuEntriesFromContent(
  content: Pick<ContentSet, 'buildings'>,
  costFactor: number,
  lang: Locale = currentLocale(),
): MenuBuildingEntry[] {
  const compare = compareLabels(bcp47Tag(lang));
  return content.buildings
    .flatMap((b) => {
      const cost = systems.scaledBill(constructionBillForType(content.buildings, b.typeId), costFactor);
      if (!CATALOGUE_KINDS.has(b.kind) || cost.length === 0) return [];
      const trades = b.workers.map((slot) => slot.jobType);
      return [{ typeId: b.typeId, label: buildingLabel(b, lang), kind: b.kind, cost, trades }];
    })
    .sort((a, b) => compare(a.label, b.label) || a.typeId - b.typeId);
}

/** The looks a seat's placements stand over `content`, each type and nation read once. */
export function houseLooksFromContent(content: ContentSet): HouseLookSource {
  const houseLook = (look: number): HouseLook | undefined => {
    const row = content.buildingLooks[look];
    if (row === undefined) return undefined;
    return { look, typeId: row.typeId, topStage: row.stageLevels.length - 1 };
  };
  const offeredByKey = new Map<string, readonly HouseLook[]>();
  const offered = (typeId: number, nation: number): readonly HouseLook[] => {
    const key = `${typeId}:${nation}`;
    let looks = offeredByKey.get(key);
    if (looks === undefined) {
      looks = systems.startableHouses(content, nation, typeId).flatMap((look) => houseLook(look.id) ?? []);
      offeredByKey.set(key, looks);
    }
    return looks;
  };
  return {
    offered,
    standing: (typeId, nation) => {
      const own = offered(typeId, nation)[0];
      if (own !== undefined) return own;
      // A pair's default look is its first one not map-only, so the type's first such look is a default.
      const first = content.buildingLooks.findIndex((row) => row.typeId === typeId && row.mapOnly !== true);
      return first < 0 ? undefined : houseLook(first);
    },
  };
}

/** The quick row's wall-line tool, axis-detecting gate-conversion tool and stone wall kit, from the map
 *  catalog. A piece of the kit is neither the line's post nor the gate cut into it. */
export function palisadeToolsOf(host: Pick<SessionHost, 'landscapeTypes'>): PalisadeTools {
  const types = host.landscapeTypes;
  const posts = types.filter((type) => type.wall !== undefined && type.wall.joints === undefined);
  const wall = posts.find((type) => type.wall?.gate === undefined);
  const gate = posts.find((type) => type.wall?.gate?.open === false);
  const kit = types.flatMap((type): KitPiece[] => {
    const joints = type.wall?.joints;
    if (joints === undefined || type.wall?.gate?.open === true) return [];
    const shape =
      type.wall?.gate !== undefined
        ? 'gate'
        : joints.every((j) => j.line === joints[0]?.line)
          ? 'straight'
          : 'corner';
    return [{ gfxIndex: type.typeId, joints, shape }];
  });
  return { wall: wall?.typeId ?? null, gate: gate?.typeId ?? null, kit };
}

/** The joints of every wall piece record, an open gate's included, by graphics row. */
export function wallJointsOf(
  host: Pick<SessionHost, 'landscapeTypes'>,
): ReadonlyMap<number, readonly WallJoint[]> {
  return new Map(
    host.landscapeTypes.flatMap((type) =>
      type.wall?.joints === undefined ? [] : [[type.typeId, type.wall.joints]],
    ),
  );
}

export async function mountGameToolPanel(deps: GameToolPanelDeps): Promise<GameToolPanelHandle> {
  const { app, camera, mapSize, elevation, onSpeed, ...panel } = deps;
  const tileAt = (clientX: number, clientY: number): Tile | null =>
    clientToTile(
      {
        canvas: panel.canvas,
        resolution: app.renderer.resolution,
        camera: camera(),
        elevation,
        mapSize,
      },
      clientX,
      clientY,
    );

  const controller = await mountToolPanel({
    ...panel,
    screenToTile: tileAt,
    screenScale: (canvas) => screenScale(canvas, app.renderer.resolution),
    onSpeedChange: onSpeed,
  });

  return {
    controller,
    claimPointer: () => controller.claimsPointer(),
    clientToTile: tileAt,
    dispose: () => controller.dispose(),
  };
}
