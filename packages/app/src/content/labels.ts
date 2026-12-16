import type { ChestKind, ContentSet } from '@open-northland/data';
import { currentLocale, goodName, messages, tribeName } from '@open-northland/i18n';
import { localizedBuildingName } from '../catalog/building-i18n.js';
import { vikingBuildingByTypeId } from '../catalog/buildings.js';
import type { UiString } from './gui/gfx.js';
import { contentLookups } from './lookups.js';

/** The `misc` rows naming the two chest kinds. */
const CHEST_NAME_STRING_ID: Readonly<Record<ChestKind, number>> = { wooden: 112, magical: 113 };

/** The `misc` rows naming a landscape resource, by the slug of the good it yields. */
const RESOURCE_NAME_STRING_ID: ReadonlyMap<string, number> = new Map([
  ['wood', 100],
  ['fruit', 101],
  ['mud', 102],
  ['stone', 103],
  ['iron', 104],
  ['gold', 105],
  ['wheat', 106],
  ['herb', 107],
  ['mushroom', 108],
]);

/** Every building type's localized name, the catalogue's and the rest alike (the headquarters a
 *  note reports attacked, the wonder a paper names). */
export function buildingLabelsFromContent(
  content: Pick<ContentSet, 'buildings'>,
  lang: string = currentLocale(),
): ReadonlyMap<number, string> {
  return new Map(content.buildings.map((b) => [b.typeId, buildingLabel(b, lang)]));
}

/** A building type's localized name: the catalog's for a type it lists, else the content row's id. */
export function buildingLabel(b: { readonly typeId: number; readonly id: string }, lang: string): string {
  const catalog = vikingBuildingByTypeId(b.typeId);
  return localizedBuildingName(catalog?.id ?? b.id, catalog?.label ?? b.id, lang);
}

/** The content set's goods by type, labelled with their catalog name; the `none` sentinel is no good. */
export function goodLabelsFromContent(content: {
  goods: readonly { typeId: number; id: string; name?: string | undefined }[];
}): ReadonlyMap<number, string> {
  return new Map(content.goods.filter((g) => g.id !== 'none').map((g) => [g.typeId, goodName(g)]));
}

/** `name` with its count beside it, as the cursor label writes a heap or a chest's handout; one stands
 *  alone. */
export function countedLabel(name: string, count: number): string {
  return count > 1 ? `${name} ×${count}` : name;
}

/** A good's name by type, or its bare id for a type the content lacks. */
export function goodLabel(content: ContentSet, goodType: number): string {
  const good = contentLookups(content).goods.get(goodType);
  return good === undefined ? `#${goodType}` : goodName(good);
}

/** The name of a creature of `tribe`: the game's own, else the content's animal row. */
export function creatureName(content: ContentSet, tribe: number): string {
  const animal = content.animals.find((row) => row.tribeType === tribe);
  return tribeName(tribe, animal?.name ?? animal?.id);
}

/** The game's own name of a chest of `kind`. */
export function chestName(uiString: UiString, kind: ChestKind): string {
  return uiString('misc', CHEST_NAME_STRING_ID[kind], messages().hud.chest[kind]);
}

/** The game's own name of a landscape resource that yields `goodType`, else the good's name. */
export function resourceName(content: ContentSet, uiString: UiString, goodType: number): string {
  const slug = contentLookups(content).goods.get(goodType)?.id;
  const row = slug === undefined ? undefined : RESOURCE_NAME_STRING_ID.get(slug);
  const fallback = goodLabel(content, goodType);
  return row === undefined ? fallback : uiString('misc', row, fallback);
}
