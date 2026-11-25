import type { ContentSet, MapScript } from '@open-northland/data';
import { type GroundPatterns, type MaterialTable, nodeMaterial } from '@open-northland/data/map-format';
import { entityById, type WorldSnapshot } from '@open-northland/sim';
import type { UiString } from '../../../content/gui/gfx.js';
import { playerColour } from '../../../game/map/roster.js';
import {
  buildingTypeOf,
  chestKindOf,
  isBuilding,
  isPalisade,
  isSettler,
  isSignpost,
  isVehicle,
  num,
  ownerPlayerOf,
  type SnapshotEntity,
  settlerJobType,
  settlerTribeOf,
} from '../../../game/snapshot/index.js';
import { vehicleLabel } from '../../../game/technology.js';
import { buildingTitle, jobDisplayName } from '../../../hud/details-panel/model/context.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, messages, tribeName } from '../../../i18n/index.js';
import { chestName, resourceName } from '../../../view/unit-controls/action-hint/nature-name.js';
import type { HexTaker } from '../layers/hexes.js';

/** A thing that takes a hex, named as the game names it. */
export interface NamedThing {
  readonly name: string;
  /** Its owner's script number; null for a thing without one. */
  readonly owner: number | null;
  /** A building keeps the ground round it free, so the hex line says a hex it only holds lies beside it. */
  readonly building: boolean;
}

/** What the hex line names: the things of the editor world and the map's ground. */
export interface HexNames {
  thing(taker: HexTaker): NamedThing | null;
  /** The ground node `(hx, hy)` shows; null on a map without ground lanes. */
  ground(hx: number, hy: number): string | null;
  /** An owner's lobby colour as running text names it. */
  ownerColour(player: number): string;
}

export interface HexNamesDeps {
  readonly world: WorldSnapshot;
  /** The goods of the resource nodes the snapshot leaves to the static layer. */
  readonly resourceGoods: ReadonlyMap<number, number>;
  readonly content: ContentSet;
  readonly uiString: UiString;
  readonly script: Pick<MapScript, 'players'> | null;
  /** The map's ground with its material table; null without ground lanes or the content's patterns. */
  readonly ground: { readonly patterns: GroundPatterns; readonly materials: MaterialTable } | null;
  readonly words: EditorMessages;
}

export function createHexNames({
  world,
  resourceGoods,
  content,
  uiString,
  script,
  ground,
  words,
}: HexNamesDeps): HexNames {
  const hud = messages().hud;
  const tag = bcp47Tag();
  const grounds: Readonly<Record<string, string | undefined>> = words.terrain.grounds;
  const entityName = (thing: SnapshotEntity): string => {
    if (isBuilding(thing)) return buildingTitle(content, buildingTypeOf(thing));
    if (isPalisade(thing))
      return (thing.components.Palisade as { gate?: unknown }).gate != null ? hud.gate : hud.palisade;
    if (isSignpost(thing)) return hud.signpost;
    if (isVehicle(thing)) {
      const type = num((thing.components.Vehicle as { vehicleType?: unknown }).vehicleType);
      return (type === undefined ? undefined : vehicleLabel(content, type)) ?? hud.vehicle;
    }
    const chest = chestKindOf(thing);
    if (chest !== undefined) return chestName(uiString, chest);
    const tribe = isSettler(thing) ? settlerTribeOf(thing) : undefined;
    const animal = tribe === undefined ? undefined : content.animals.find((row) => row.tribeType === tribe);
    if (animal !== undefined) return tribeName(tribe, animal.name ?? animal.id);
    return jobDisplayName(content, settlerJobType(thing));
  };
  return {
    thing(taker) {
      if (taker.kind === 'landscape')
        return { name: words.shell.hexLine.landscape, owner: null, building: false };
      const good = resourceGoods.get(taker.id);
      if (good !== undefined)
        return { name: resourceName(content, uiString, good), owner: null, building: false };
      const thing = entityById(world, taker.id);
      if (thing === undefined) return null;
      return { name: entityName(thing), owner: ownerPlayerOf(thing) ?? null, building: isBuilding(thing) };
    },
    ground(hx, hy) {
      if (ground === null) return null;
      const material = ground.materials.names[nodeMaterial(ground.patterns, ground.materials, hx, hy)];
      return material === undefined ? null : (grounds[material] ?? material);
    },
    ownerColour(player) {
      const colour = playerColour(script, player);
      return (messages().animation.playerColors[colour] ?? String(colour)).toLocaleLowerCase(tag);
    },
  };
}
