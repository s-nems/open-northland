import {
  type Assortment,
  type BuildingHouse,
  type ObjectSection,
  rarelyPlacedIn,
  SECTION_PARTS,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { AssortmentEntry } from '../catalogue/assortments.js';
import {
  type CatalogueEntry,
  entrySection,
  type OwnedEntry,
  type OwnedGroup,
  type OwnedKind,
  pictureOf,
} from '../catalogue/entries.js';
import type { PeopleTile, PeopleTiles } from '../catalogue/people.js';
import { type PickerKinds, placeHeading } from './picker.js';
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
const groupOf = (entry: CatalogueEntry | PeopleTile): OwnedGroup | null =>
  entry.thing === 'owned' ? entry.group : null;

/** The kinds that stand for any player, which a tooltip of their own says: a hero, a wonder, a monster. */
type Tipped = keyof EditorMessages['objects']['groupTips'];
const tippedAs = (entry: OwnedEntry): Tipped | null =>
  entry.kind === 'monster'
    ? 'monster'
    : entry.group === 'hero' || entry.group === 'wonder'
      ? entry.group
      : null;

/** What „Postaw” places: one kind of the content, or a set, whose every placement draws one of its
 *  things. */
export type PlaceChoice = CatalogueEntry | AssortmentEntry;

/** What the catalogue lists: what „Postaw” places, and a tile of „Ludzie” that places the person its
 *  lists pick. */
export type ListedChoice = PlaceChoice | PeopleTile;

/** The section `choice` shows in. */
export const choiceSection = (choice: ListedChoice): ObjectSection =>
  choice.thing === 'assortment'
    ? choice.assortment.section
    : choice.thing === 'tile'
      ? 'people'
      : entrySection(choice);

/**
 * How „Postaw” lists what it places: a section's sets under „Zestawy” before its single kinds, in
 * „Rośliny” and „Skały” at the top of each part, „Budynki” by building set, „Ludzie” in its parts: the
 * tiles of the people `nation` names, then the heroes of it and of the others; each tile's look, a tile
 * of `people` drawn as the person it places now. A chip leads to the first entry that keeps the way of
 * placing `brushing` says: a set while the brush is chosen, else a single kind.
 */
export function placePickerKinds(
  words: EditorMessages['objects'],
  pictures: KindPictures,
  assortmentArt: (assortment: Assortment, image: HTMLImageElement) => Promise<boolean>,
  brushing: () => boolean,
  nation: () => string,
  setName: (set: string) => string,
  people: Pick<PeopleTiles, 'tileOf' | 'pickOf'>,
): PickerKinds<ListedChoice> {
  const kindLook = kindTileLook(words, pictures, createObjectThumbs());
  return {
    sectionOf: choiceSection,
    rarelyPlaced: (choice) => rarelyPlacedIn(choiceSection(choice)),
    leads: (choice) => (choice.thing === 'assortment') === brushing(),
    tileOf: (choice) => (choice.thing === 'tile' ? choice : (people.tileOf(choice) ?? choice)),
    groups(entries, section) {
      const ordinary = entries.filter(
        (entry): entry is CatalogueEntry | PeopleTile => entry.thing !== 'assortment',
      );
      const sets = entries.filter((entry) => entry.thing === 'assortment');
      const sectionParts = SECTION_PARTS[section];
      if (sectionParts !== undefined)
        return sectionParts.flatMap((part) => [
          {
            heading: placeHeading(words.parts[part], words.sets),
            entries: sets.filter((entry) => entry.assortment.part === part),
          },
          {
            heading: words.parts[part],
            entries: ordinary.filter((entry) => entry.thing === 'landscape' && entry.kind.part === part),
          },
        ]);
      const part = (group: OwnedGroup | null) => ordinary.filter((entry) => groupOf(entry) === group);
      if (section === 'people') {
        const heroes = part('hero');
        const own = (entry: CatalogueEntry | PeopleTile) =>
          entry.thing === 'owned' && entry.tribe === nation();
        return [
          { heading: null, entries: part(null) },
          { heading: words.heroes, entries: heroes.filter(own) },
          { heading: words.otherHeroes, entries: heroes.filter((entry) => !own(entry)) },
        ];
      }
      if (section === 'buildings') {
        // One part per building set, in the order the catalogue lists the sets.
        const houses = ordinary.flatMap((entry) =>
          entry.thing === 'owned' && entry.house !== null ? [{ entry, set: entry.house.set }] : [],
        );
        return [...new Set(houses.map(({ set }) => set))].map((set) => ({
          heading: setName(set),
          entries: houses.filter((house) => house.set === set).map(({ entry }) => entry),
        }));
      }
      if (sets.length === 0) return [{ heading: null, entries: ordinary }];
      return [
        { heading: words.sets, entries: sets },
        { heading: words.singles, entries: ordinary },
      ];
    },
    look: {
      // A person shows by his tile's pick where search or „Ostatnie” shows him alone.
      label: (choice) =>
        choice.thing === 'owned' && choice.person !== null ? choice.person.picked : choice.label,
      tip(choice) {
        if (choice.thing === 'assortment') return `${choice.label}: ${choice.tip}`;
        if (choice.thing !== 'tile') return kindLook.tip(choice);
        const person = people.pickOf(choice).person?.picked ?? choice.label;
        return formatMessage(words.personTileTip, { person });
      },
      marks(choice) {
        if (choice.thing === 'tile') return [];
        if (choice.thing !== 'assortment') return kindLook.marks(choice);
        // A set's die says that each placement draws one of its things.
        const mark = element('span', 'editor-objects__drawn');
        mark.innerHTML = GLYPH.die;
        return [mark];
      },
      paint: (choice, image) =>
        choice.thing === 'assortment'
          ? assortmentArt(choice.assortment, image)
          : kindLook.paint(choice.thing === 'tile' ? people.pickOf(choice) : choice, image),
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
        const tipped = tippedAs(entry);
        const name = entry.person?.picked ?? entry.label;
        const tip =
          tipped === null ? name : formatMessage(words.groupTips[tipped], { name, people: entry.people });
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
