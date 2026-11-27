import { OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type CatalogueEntry, categoryOf, pictureOf, rarelyPlaced } from './catalogue.js';
import { OTHER_GROUPS } from './groups.js';
import type { PickerKinds } from './picker.js';
import { createObjectThumbs, type ObjectThumbs } from './thumbs.js';
import type { TileLook } from './tiles.js';

/** The corner mark of a kind the game draws with another kind's picture. */
const ALIKE_MARK = '≈';

/** How „Postaw” lists the content's kinds: a chip for every category whose things it places, „Inne”
 *  under its headings, and each kind's tile. */
export function kindPickerKinds(
  words: EditorMessages['objects'],
  sprite: (name: string, level: number) => Promise<MapObjectSprite | null>,
): PickerKinds<CatalogueEntry> {
  return {
    chips: OBJECT_CATEGORIES.filter((id) => id !== 'owned').map((id) => ({ id, disabled: null })),
    categoryOf,
    rarelyPlaced,
    groups(entries, category) {
      if (category !== 'other') return [{ heading: null, entries }];
      return OTHER_GROUPS.map((group) => ({
        heading: words.groups[group],
        entries: entries.filter((entry) => entry.thing === 'landscape' && entry.group === group),
      }));
    },
    look: kindTileLook(words, sprite, createObjectThumbs()),
  };
}

/** The look of the catalogue's kinds: the label, the graphic's name in the tooltip, a rock's size and the
 *  mark of a kind drawn with another's picture, and the picture the map's loader gives the kind. */
export function kindTileLook(
  words: EditorMessages['objects'],
  sprite: (name: string, level: number) => Promise<MapObjectSprite | null>,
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
      const picture = pictureOf(entry);
      if (picture === null) return false;
      return thumbs.paint(
        image,
        `${picture.name}:${picture.level}`,
        await sprite(picture.name, picture.level),
      );
    },
  };
}
