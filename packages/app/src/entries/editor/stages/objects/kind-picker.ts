import { OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type CatalogueEntry, categoryOf, OWNED_KINDS, pictureOf, rarelyPlaced } from './catalogue.js';
import { OTHER_GROUPS } from './groups.js';
import type { PickerKinds } from './picker.js';
import { createObjectThumbs, type ObjectThumbs, paintShoal, THUMB_PX } from './thumbs.js';
import type { TileLook } from './tiles.js';

/** The corner mark of a kind the game draws with another kind's picture. */
const ALIKE_MARK = '≈';

/** The pictures of the catalogue's kinds: a landscape kind's sprite from the map's loader, and a
 *  building type's, an animal's and the swarm fish from the game's art. */
export interface KindPictures {
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly building: (image: HTMLImageElement, slug: string, boxPx: number) => boolean;
  readonly animal: (image: HTMLImageElement, species: string, boxPx: number) => boolean;
  readonly fish: (frame: HTMLElement, boxPx: number) => void;
}

/** How „Postaw” lists the content's kinds: a chip for every category, „Inne” and „Budynki i ludzie”
 *  under their headings, and each kind's tile. */
export function kindPickerKinds(
  words: EditorMessages['objects'],
  pictures: KindPictures,
): PickerKinds<CatalogueEntry> {
  return {
    chips: OBJECT_CATEGORIES.map((id) => ({ id, disabled: null })),
    categoryOf,
    rarelyPlaced,
    groups(entries, category) {
      if (category === 'owned')
        return OWNED_KINDS.map((kind) => ({
          heading: words.ownedGroups[kind],
          entries: entries.filter((entry) => entry.thing === 'owned' && entry.kind === kind),
        }));
      if (category !== 'other') return [{ heading: null, entries }];
      return OTHER_GROUPS.map((group) => ({
        heading: words.groups[group],
        entries: entries.filter((entry) => entry.thing === 'landscape' && entry.group === group),
      }));
    },
    look: kindTileLook(words, pictures, createObjectThumbs()),
  };
}

/** The look of the catalogue's kinds: the label, the graphic's name in the tooltip, a rock's size and the
 *  mark of a kind drawn with another's picture, and the picture the map's loader gives the kind or the
 *  game's art of a building. */
export function kindTileLook(
  words: EditorMessages['objects'],
  pictures: KindPictures,
  thumbs: ObjectThumbs,
): TileLook<CatalogueEntry> {
  const sizeOf = (entry: CatalogueEntry) =>
    entry.thing === 'landscape' && entry.size !== null ? words.sizes[entry.size] : null;
  return {
    label: (entry) => entry.label,
    tip(entry) {
      let tip =
        entry.thing === 'landscape'
          ? formatMessage(words.tileTip, { name: entry.label, graphic: entry.kind.name })
          : entry.label;
      const size = sizeOf(entry);
      if (size !== null) tip = `${tip} · ${formatMessage(words.sizeTip, { size: size.tip })}`;
      // The game draws it with another kind's picture: the tile says so, so it is not taken for that kind.
      if (entry.thing === 'landscape' && entry.alike !== null)
        tip = `${tip} · ${formatMessage(words.alikeTip, { kind: entry.alike })}`;
      return tip;
    },
    marks(entry) {
      const marks: HTMLElement[] = [];
      const size = sizeOf(entry);
      if (size !== null) {
        const mark = element('span', 'editor-objects__size');
        write(mark, size.mark);
        marks.push(mark);
      }
      if (entry.thing === 'landscape' && entry.alike !== null) {
        const mark = element('span', 'editor-objects__alike');
        write(mark, ALIKE_MARK);
        marks.push(mark);
      }
      return marks;
    },
    async paint(entry, image) {
      if (entry.thing === 'owned')
        return entry.kind === 'building' && pictures.building(image, entry.slug, THUMB_PX);
      if (entry.thing === 'herd') return pictures.animal(image, entry.species, THUMB_PX);
      if (entry.thing === 'shoal') return paintShoal(image, pictures.fish);
      const picture = pictureOf(entry);
      if (picture === null) return false;
      return thumbs.paint(
        image,
        `${picture.name}:${picture.level}`,
        await pictures.sprite(picture.name, picture.level),
      );
    },
  };
}
