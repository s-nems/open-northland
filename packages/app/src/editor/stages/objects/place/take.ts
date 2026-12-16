import { type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import { type BuildingHouse, copiedLandscape, nodeIndex } from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import {
  type CatalogueEntry,
  type LandscapeEntry,
  type OwnedEntry,
  shownLevel,
} from '../catalogue/entries.js';
import type { PersonKit } from '../owned/placing-kit.js';

/** What Alt + click took off a node: a landscape object with its level (`shownLevel`) and owner, a shoal
 *  with its fish, or an animal's species and owner, null for wild. */
export type Taken =
  | {
      readonly thing: 'landscape';
      readonly name: string;
      readonly level: number;
      readonly owner: number | null;
      readonly infinite?: boolean;
    }
  | { readonly thing: 'shoal'; readonly count: number }
  | { readonly thing: 'herd'; readonly species: string; readonly owner: number | null }
  | {
      readonly thing: 'owned';
      readonly kind: OwnedEntry['kind'];
      readonly slug: string;
      readonly tribe: string;
      readonly owner: number | null;
      /** A person's kit, which people placed of his kind take. */
      readonly kit?: PersonKit | undefined;
      /** A building's look and stage, which buildings placed of its type in its set take. */
      readonly house?: BuildingHouse | undefined;
    };

/** The kind of an owned unit standing on node `(hx, hy)` of the documents, as the catalogue lists it: its
 *  kind, slug and owner; null for none. */
export type OwnedAt = (hx: number, hy: number) => Omit<Extract<Taken, { thing: 'owned' }>, 'thing'> | null;

/** What Alt + click on node `at` takes: the landscape object on node `drawn`, else `at`'s shoal, else an
 *  animal standing there, else the unit `ownedAt` finds there; null for nothing. */
export function takenAt(scope: MapScopeModel, drawn: Tile, at: Tile, ownedAt: OwnedAt): Taken | null {
  const { terrain } = scope;
  const node = nodeIndex(terrain, drawn.col, drawn.row);
  const type = terrain.lanes.objectType[node] ?? NO_OBJECT;
  const name = terrain.names.objects[type];
  if (type !== NO_OBJECT && name !== undefined) {
    const held = copiedLandscape(terrain.lanes, name, node);
    return {
      thing: 'landscape',
      name,
      level: shownLevel(held),
      owner: held.owner,
      ...(held.infinite === true ? { infinite: true } : {}),
    };
  }
  const shoal = terrain.fish.find(({ hx, hy }) => hx === at.col && hy === at.row);
  if (shoal !== undefined) return { thing: 'shoal', count: shoal.count };
  const animal = scope.script.units.find(
    (unit) => unit.kind === 'animal' && unit.hx === at.col && unit.hy === at.row,
  );
  if (animal?.kind === 'animal')
    return { thing: 'herd', species: animal.species, owner: animal.seat === 'wild' ? null : animal.seat };
  const owned = ownedAt(at.col, at.row);
  return owned === null ? null : { thing: 'owned', ...owned };
}

/** The kind of `catalogue` Alt + click took, a landscape kind found by its name in `byName`; or why
 *  „Postaw” does not offer it, in words. */
export function takenEntry(
  catalogue: readonly CatalogueEntry[],
  byName: ReadonlyMap<string, LandscapeEntry>,
  taken: Taken,
  words: EditorMessages['objects'],
): CatalogueEntry | { readonly refusal: string } {
  const entry =
    taken.thing === 'landscape'
      ? byName.get(taken.name)
      : catalogue.find((entry) =>
          taken.thing === 'herd'
            ? entry.thing === 'herd' && entry.species === taken.species
            : taken.thing === 'owned'
              ? entry.thing === 'owned' &&
                entry.kind === taken.kind &&
                entry.slug === taken.slug &&
                // A building is its type in its set, whatever people the set is of.
                (taken.house === undefined
                  ? entry.tribe === taken.tribe
                  : entry.house?.set === taken.house.set)
              : entry.thing === 'shoal',
        );
  if (entry?.thing === 'landscape' && entry.drawnAs !== null)
    return { refusal: formatMessage(words.drawnAs, { kind: entry.label, good: entry.drawnAs }) };
  if (entry !== undefined) return entry;
  const kind =
    taken.thing === 'landscape'
      ? taken.name
      : taken.thing === 'herd'
        ? taken.species
        : taken.thing === 'owned'
          ? taken.slug
          : '';
  return { refusal: formatMessage(words.notOffered, { kind }) };
}
