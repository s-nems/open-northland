import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import type { Tile } from '../../../../../view/picking.js';
import type { OwnedEntry } from '../catalogue.js';
import type { PersonKit } from '../owned/placing-kit.js';

/** What Alt + click took off a node: a landscape object with its level and owner, a shoal with its fish,
 *  or an animal's species and owner, null for wild. */
export type Taken =
  | {
      readonly thing: 'landscape';
      readonly name: string;
      readonly level: number;
      readonly owner: number | null;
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
    };

/** The kind of an owned unit standing on node `(hx, hy)` of the documents, as the catalogue lists it: its
 *  kind, slug and owner; null for none. */
export type OwnedAt = (hx: number, hy: number) => Omit<Extract<Taken, { thing: 'owned' }>, 'thing'> | null;

/** What Alt + click on node `at` takes: the landscape object on node `drawn`, else `at`'s shoal, else an
 *  animal standing there, else the unit `ownedAt` finds there; null for nothing. */
export function takenAt(scope: MapScopeModel, drawn: Tile, at: Tile, ownedAt: OwnedAt): Taken | null {
  const { terrain } = scope;
  const node = drawn.row * terrain.width * HALF_CELLS_PER_CELL + drawn.col;
  const type = terrain.lanes.objectType[node] ?? NO_OBJECT;
  const name = terrain.names.objects[type];
  if (type !== NO_OBJECT && name !== undefined) {
    const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
    const level = terrain.lanes.objectLevel[node] ?? 0;
    return { thing: 'landscape', name, level, owner: owner === NO_OWNER ? null : owner };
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
