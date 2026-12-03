import {
  type BuildingHouse,
  DECOR_GROUPS,
  type KindGroup,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  OTHER_GROUPS,
  PLANT_GROUPS,
  type ScatterPreset,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import {
  type CatalogueEntry,
  categoryOf,
  type OwnedGroup,
  type OwnedKind,
  pictureOf,
  rarelyPlaced,
} from '../catalogue/entries.js';
import type { GroupEntry } from '../catalogue/groups.js';
import type { PresetEntry } from '../catalogue/presets.js';
import type { PickerKinds } from './picker.js';
import { createObjectThumbs, type ObjectThumbs, paintShoal, THUMB_PX } from './thumbs.js';
import type { TileLook } from './tiles.js';

/** The corner mark of a kind the game draws with another kind's picture. */
const ALIKE_MARK = '≈';

/** Paints the game's picture of a unit a seat owns, by its kind, its type's slug and its people's slug,
 *  into `image`, `boxPx` square; false where it has none. */
export type OwnedPicture = (
  image: HTMLImageElement,
  kind: Exclude<OwnedKind, 'building'>,
  slug: string,
  tribe: string,
  boxPx: number,
) => boolean;

/** Paints the game's picture of a building standing as `house` into `image`, `boxPx` square; false
 *  where it has none. */
export type HousePicture = (image: HTMLImageElement, house: BuildingHouse, boxPx: number) => boolean;

/** The pictures of the catalogue's kinds: a landscape kind's sprite from the map's loader, and a unit's,
 *  an animal's and the swarm fish from the game's art. */
export interface KindPictures {
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly owned: OwnedPicture;
  readonly house: HousePicture;
  readonly animal: (image: HTMLImageElement, species: string, boxPx: number) => boolean;
  readonly fish: (frame: HTMLElement, boxPx: number) => void;
  /** The emblem of a people by its slug; null where the art has none. */
  readonly emblem: (tribe: string) => HTMLElement | null;
}

/** The part of „Budynki” and „Ludzie” `entry` shows under; null for a people's own kinds. */
const groupOf = (entry: CatalogueEntry): OwnedGroup | null => (entry.thing === 'owned' ? entry.group : null);

/** The parts whose kinds stand for any player, which a tooltip of their own says. */
type TippedGroup = keyof EditorMessages['objects']['groupTips'];
const tipped = (group: OwnedGroup | null): group is TippedGroup =>
  group === 'hero' || group === 'monster' || group === 'wonder';

/** What „Postaw” places: one kind of the content, a preset's mix of kinds, or a group of an editor's
 *  list. */
export type PlaceChoice = CatalogueEntry | PresetEntry | GroupEntry;

/** The category `choice` shows under. */
export function choiceCategory(choice: PlaceChoice): ObjectCategory {
  if (choice.thing === 'preset') return choice.preset.category;
  return choice.thing === 'group' ? choice.group.category : categoryOf(choice);
}

/**
 * How „Postaw” lists what it places: a chip for every category; a category's presets under „Mieszanki”
 * before its single kinds, the editor lists' groups first in the part their face stands in or under
 * „Grupy”, „Rośliny” in its parts after them, „Inne” and „Ozdoby” under their headings,
 * „Budynki” by building set, „Ludzie” in its parts: the soldiers, the life stages, the other
 * trades, the heroes of the people `nation` names and of the others, and the monsters; what an author
 * rarely places last under „Etapy i znaczniki”; each tile's look. A chip leads to the first entry that
 * keeps the way of placing `brushing` says: a preset while the brush is chosen, else a single kind.
 */
export function placePickerKinds(
  words: EditorMessages['objects'],
  pictures: KindPictures,
  presetArt: (preset: ScatterPreset, image: HTMLImageElement) => Promise<boolean>,
  brushing: () => boolean,
  nation: () => string,
  setName: (set: string) => string,
): PickerKinds<PlaceChoice> {
  const kindLook = kindTileLook(words, pictures, createObjectThumbs());
  return {
    chips: OBJECT_CATEGORIES.map((id) => ({ id, disabled: null })),
    categoryOf: choiceCategory,
    rarelyPlaced: (choice) => choice.thing !== 'preset' && choice.thing !== 'group' && rarelyPlaced(choice),
    leads: (choice) => (choice.thing === 'preset') === brushing(),
    groups(entries, category) {
      const kinds = entries.filter(
        (entry): entry is CatalogueEntry => entry.thing !== 'preset' && entry.thing !== 'group',
      );
      const ordinary = kinds.filter((entry) => !rarelyPlaced(entry));
      const offeredGroups = entries.filter((entry) => entry.thing === 'group');
      // What an author rarely places stands last in its category, under a heading of its own.
      const markers = [{ heading: words.markers, entries: kinds.filter(rarelyPlaced) }];
      // A group stands first in the part of its face, one whose face stands in none in the first part.
      const parts = (groups: readonly KindGroup[]) =>
        groups.map((group, at) => ({
          heading: words.groups[group],
          entries: [
            ...offeredGroups.filter(({ face }) =>
              face.group === null || !groups.includes(face.group) ? at === 0 : face.group === group,
            ),
            ...ordinary.filter((entry) => entry.thing === 'landscape' && entry.group === group),
          ],
        }));
      const presets = entries.filter((entry) => entry.thing === 'preset');
      if (category === 'plants')
        return [{ heading: words.mixes, entries: presets }, ...parts(PLANT_GROUPS), ...markers];
      if (category === 'other' || category === 'decor')
        return [...parts(category === 'other' ? OTHER_GROUPS : DECOR_GROUPS), ...markers];
      const part = (group: OwnedGroup | null) => ordinary.filter((entry) => groupOf(entry) === group);
      if (category === 'people') {
        const heroes = part('hero');
        const own = (entry: CatalogueEntry) => entry.thing === 'owned' && entry.tribe === nation();
        return [
          { heading: words.soldiers, entries: part('soldier') },
          { heading: words.stages, entries: part('stage') },
          { heading: words.trades, entries: part(null) },
          { heading: words.heroes, entries: heroes.filter(own) },
          { heading: words.otherHeroes, entries: heroes.filter((entry) => !own(entry)) },
          { heading: words.monsters, entries: part('monster') },
        ];
      }
      if (category === 'buildings') {
        // One part per building set, in the order the catalogue lists the sets.
        const sets = [
          ...new Set(ordinary.flatMap((entry) => (entry.thing === 'owned' ? [entry.house?.set ?? ''] : []))),
        ];
        return sets.map((set) => ({
          heading: setName(set),
          entries: ordinary.filter((entry) => entry.thing === 'owned' && (entry.house?.set ?? '') === set),
        }));
      }
      const grouped = offeredGroups.length > 0;
      if (presets.length === 0 && !grouped) return [{ heading: null, entries: ordinary }, ...markers];
      return [
        { heading: words.mixes, entries: presets },
        { heading: words.groupsHeading, entries: offeredGroups },
        { heading: words.singles, entries: ordinary },
        ...markers,
      ];
    },
    look: {
      label: (choice) => choice.label,
      tip: (choice) =>
        choice.thing === 'preset' || choice.thing === 'group'
          ? `${choice.label}: ${choice.tip}`
          : kindLook.tip(choice),
      marks(choice) {
        if (choice.thing === 'preset') return [];
        if (choice.thing !== 'group') return kindLook.marks(choice);
        // A group's die says that each placement draws one of its items.
        const mark = element('span', 'editor-objects__drawn');
        mark.innerHTML = GLYPH.die;
        return [mark];
      },
      paint(choice, image) {
        if (choice.thing === 'preset') return presetArt(choice.preset, image);
        return kindLook.paint(choice.thing === 'group' ? choice.face : choice, image);
      },
    },
  };
}

/** The look of the catalogue's kinds: the label, the graphic's name in the tooltip, a rock's size and the
 *  mark of a kind drawn with another's picture, and the picture the map's loader gives the kind or the
 *  game's art of a building. */
function kindTileLook(
  words: EditorMessages['objects'],
  pictures: KindPictures,
  thumbs: ObjectThumbs,
): TileLook<CatalogueEntry> {
  const sizeOf = (entry: CatalogueEntry) =>
    entry.thing === 'landscape' && entry.size !== null ? words.sizes[entry.size] : null;
  return {
    label: (entry) => entry.label,
    tip(entry) {
      if (entry.thing === 'owned') {
        const tip = tipped(entry.group)
          ? formatMessage(words.groupTips[entry.group], { name: entry.label, people: entry.people })
          : entry.label;
        return entry.looks > 1 ? `${tip} · ${formatMessage(words.looks.count, { count: entry.looks })}` : tip;
      }
      let tip =
        entry.thing === 'landscape'
          ? formatMessage(words.tileTip, { name: entry.label, graphic: entry.kind.name })
          : entry.label;
      const size = sizeOf(entry);
      if (size !== null) tip = `${tip} · ${formatMessage(words.sizeTip, { size: size.tip })}`;
      // A palisade's post says what it is in the game: the one a player builds, another picture of it, or
      // another wall piece.
      const wall = entry.thing === 'landscape' ? entry.wall : null;
      if (wall === 'built' || wall === 'variant' || wall === 'post')
        tip = `${tip} · ${words.palisades[`${wall}Tip`]}`;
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
      // A building whose set has several looks of its type says how many; „Wygląd” picks one.
      if (entry.thing === 'owned' && entry.looks > 1) {
        const mark = element('span', 'editor-objects__look-count');
        write(mark, String(entry.looks));
        marks.push(mark);
      }
      // A hero wears his people's look, which its emblem names: two heroes of one name stand apart.
      const emblem = entry.thing === 'owned' && entry.group === 'hero' ? pictures.emblem(entry.tribe) : null;
      if (emblem !== null) {
        const mark = element('span', 'editor-objects__people');
        mark.append(emblem);
        marks.push(mark);
      }
      return marks;
    },
    async paint(entry, image) {
      if (entry.thing === 'owned')
        return entry.kind === 'building'
          ? entry.house !== null && pictures.house(image, entry.house, THUMB_PX)
          : pictures.owned(image, entry.kind, entry.slug, entry.tribe, THUMB_PX);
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
