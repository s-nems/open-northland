import type { ChestKind, ContentSet, LoweredMapScript } from '@open-northland/data';
import { type GroundPatterns, type MaterialTable, nodeMaterial } from '@open-northland/map-format';
import { entityById, type WorldSnapshot } from '@open-northland/sim';
import type { UiString } from '../../content/gui/gfx.js';
import { playerColour } from '../../game/map/roster.js';
import {
  chestContentsOf,
  chestKindOf,
  isBuilding,
  isPalisade,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  num,
  ownerPlayerOf,
  playedJobType,
  type SnapshotEntity,
  settlerTribeOf,
} from '../../game/snapshot/index.js';
import { buildingTitleAndTier } from '../../hud/details-panel/model/building.js';
import { liveAmounts } from '../../hud/details-panel/model/building-materials.js';
import { jobDisplayName, vehicleTitle } from '../../hud/details-panel/model/context.js';
import { palisadeTitle } from '../../hud/hover-card/palisade.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../i18n/index.js';
import { buildingLabelsFromContent } from '../../view/game-tool-panel.js';
import { chestRewardLabel } from '../../view/unit-controls/action-hint/chest-contents.js';
import { goodLabel } from '../../view/unit-controls/action-hint/counted-label.js';
import { chestName, creatureName, resourceName } from '../../view/unit-controls/action-hint/nature-name.js';
import { contentLookups } from '../../view/unit-controls/right-click/context.js';
import type { HexTaker } from '../layers/hexes.js';
import type { LabelKind, ThingLabel } from '../layers/label-layout.js';
import { type EntityValues, entityValue } from './world/entity-values.js';

/** What a thing that takes a hex is: a tree or another plant, a deposit, a building, or anything else. */
export type ThingKind = 'plant' | 'deposit' | 'building' | 'other';

/** A thing that takes a hex, named as the game names it. */
export interface NamedThing {
  readonly name: string;
  /** Its owner's script number; null for a thing without one. */
  readonly owner: number | null;
}

/** What the hex line names: the things of the editor world and the map's ground. */
export interface HexNames {
  thing(taker: HexTaker): NamedThing | null;
  /** What „Podpisy” writes at a thing of the world; null for a kind it leaves unlabelled. */
  label(thing: SnapshotEntity): ThingLabel | null;
  /** What the thing is: a resource by its good, a living or farmed one a plant, another a deposit. */
  kind(taker: HexTaker): ThingKind;
  /** The landscape graphic the thing stands as, by its content index: a placement's own, a resource
   *  node's; null for another thing. */
  graphic(taker: HexTaker): number | null;
  /** The ground node `(hx, hy)` shows; null on a map without ground lanes. */
  ground(hx: number, hy: number): string | null;
  /** The content's name of the material that ground is, which a tool paints by. */
  material(hx: number, hy: number): string | null;
  /** An owner's lobby colour as running text names it. */
  ownerColour(player: number): string;
  /** A unit of the documents of `kind`, of species or vehicle `slug`, by the name the line gives it in
   *  the world; null for a slug the content lacks. */
  unitName(kind: 'animal' | 'vehicle' | 'signpost', slug: string): string | null;
}

export interface HexNamesDeps {
  readonly world: WorldSnapshot;
  /** The goods of the resource nodes the snapshot leaves to the static layer, and the landscape graphics
   *  they stand as. */
  readonly resourceGoods: EntityValues;
  readonly resourceGraphics: EntityValues;
  /** The name the Obiekty stage gives a landscape graphic by its content index; null for none. */
  readonly graphicLabel: (index: number) => string | null;
  readonly content: ContentSet;
  readonly uiString: UiString;
  readonly script: Pick<LoweredMapScript, 'players'> | null;
  /** The map's ground with its material table; null without ground lanes or the content's patterns. */
  readonly ground: { readonly patterns: GroundPatterns; readonly materials: MaterialTable } | null;
  readonly words: EditorMessages;
}

export function createHexNames({
  world,
  resourceGoods,
  resourceGraphics,
  graphicLabel,
  content,
  uiString,
  script,
  ground,
  words,
}: HexNamesDeps): HexNames {
  const hud = messages().hud;
  const tag = bcp47Tag();
  const grounds: Readonly<Record<string, string | undefined>> = words.terrain.grounds;
  /** A thing of the world by the game's name for it, a building with its level; null for a kind the
   *  hex line does not name. */
  const entityName = (thing: SnapshotEntity): string | null => {
    if (isBuilding(thing)) {
      const { title, tier } = buildingTitleAndTier(content, thing);
      return tier === null
        ? title
        : formatMessage(words.shell.hexLine.level, { building: title, level: tier });
    }
    if (isPalisade(thing)) return palisadeTitle(thing);
    if (isSignpost(thing)) return hud.signpost;
    if (isVehicle(thing))
      return vehicleTitle(content, num((thing.components.Vehicle as { vehicleType?: unknown }).vehicleType));
    const chest = chestKindOf(thing);
    if (chest !== undefined) return chestName(uiString, chest);
    const tribe = settlerTribeOf(thing);
    if (isWildlife(thing) && tribe !== undefined) return creatureName(content, tribe);
    return isSettler(thing) ? jobDisplayName(content, playedJobType(content, thing)) : null;
  };
  const buildingLabels = buildingLabelsFromContent(content);
  // A chest's reward is named as the game hands it out with papers allowed, as Obiekty names it.
  const chestNaming = {
    content,
    uiString,
    buildingLabel: (typeId: number) => buildingLabels.get(typeId),
    papersBanned: () => false,
  };
  const { captions } = words.shell;
  /** A pile of goods on the ground: one good with its units, or each of several counted. */
  const pileLabel = (thing: SnapshotEntity): ThingLabel | null => {
    const goods = [...liveAmounts(thing.components.Stockpile)].filter(([, amount]) => amount > 0);
    const [first] = goods;
    if (first === undefined) return null;
    if (goods.length === 1)
      return { kind: 'goods', name: goodLabel(content, first[0]), count: first[1], owner: null };
    const name = goods
      .map(([good, amount]) =>
        formatMessage(captions.counted, { count: amount, name: goodLabel(content, good) }),
      )
      .join(words.shell.hexLine.joint);
    return { kind: 'goods', name, count: 1, owner: null };
  };
  const chestLabel = (thing: SnapshotEntity, kind: ChestKind): ThingLabel => {
    const chest = chestName(uiString, kind);
    const contents = chestContentsOf(thing);
    const reward = contents === undefined ? null : chestRewardLabel(chestNaming, kind, contents);
    const name = reward === null ? chest : formatMessage(captions.chest, { chest, contents: reward });
    return { kind: 'chest', name, count: 1, owner: null };
  };
  const labelKind = (thing: SnapshotEntity): LabelKind | null => {
    if (isBuilding(thing)) return 'building';
    if (isVehicle(thing)) return 'vehicle';
    if (isSignpost(thing)) return 'signpost';
    if (isWildlife(thing)) return 'animal';
    if (isSettler(thing)) return 'person';
    return null;
  };
  const tribeIds = new Map(content.tribes.map((row) => [row.id, row.typeId]));
  const vehicleIds = new Map(content.vehicles.map((row) => [row.id, row.typeId]));
  const materialAt = (hx: number, hy: number): string | null =>
    ground === null
      ? null
      : (ground.materials.names[nodeMaterial(ground.patterns, ground.materials, hx, hy)] ?? null);
  return {
    thing(taker) {
      if (taker.kind === 'landscape')
        return { name: graphicLabel(taker.typeId) ?? words.shell.hexLine.landscape, owner: null };
      const graphic = entityValue(resourceGraphics, taker.id);
      const label = graphic === undefined ? null : graphicLabel(graphic);
      if (label !== null) return { name: label, owner: null };
      const good = entityValue(resourceGoods, taker.id);
      if (good !== undefined) return { name: resourceName(content, uiString, good), owner: null };
      const thing = entityById(world, taker.id);
      const name = thing === undefined ? null : entityName(thing);
      return thing === undefined || name === null ? null : { name, owner: ownerPlayerOf(thing) ?? null };
    },
    label(thing) {
      const chest = chestKindOf(thing);
      if (chest !== undefined) return chestLabel(thing, chest);
      const kind = labelKind(thing);
      if (kind === null) return thing.components.Stockpile === undefined ? null : pileLabel(thing);
      const name = entityName(thing);
      return name === null ? null : { kind, name, count: 1, owner: ownerPlayerOf(thing) ?? null };
    },
    graphic: (taker) =>
      taker.kind === 'landscape' ? taker.typeId : (entityValue(resourceGraphics, taker.id) ?? null),
    kind(taker) {
      if (taker.kind === 'landscape') return 'other';
      const good = entityValue(resourceGoods, taker.id);
      if (good !== undefined) {
        const row = contentLookups(content).goods.get(good);
        return row?.gathering?.bioLandscape === true || row?.farming !== undefined ? 'plant' : 'deposit';
      }
      const thing = entityById(world, taker.id);
      return thing !== undefined && (isBuilding(thing) || isPalisade(thing)) ? 'building' : 'other';
    },
    ground(hx, hy) {
      const material = materialAt(hx, hy);
      return material === null ? null : (grounds[material] ?? material);
    },
    material: materialAt,
    unitName(kind, slug) {
      if (kind === 'signpost') return hud.signpost;
      if (kind === 'animal') {
        const tribe = tribeIds.get(slug);
        return tribe === undefined ? null : creatureName(content, tribe);
      }
      const vehicle = vehicleIds.get(slug);
      return vehicle === undefined ? null : vehicleTitle(content, vehicle);
    },
    ownerColour(player) {
      const colour = playerColour(script, player);
      return (messages().animation.playerColors[colour] ?? String(colour)).toLocaleLowerCase(tag);
    },
  };
}
