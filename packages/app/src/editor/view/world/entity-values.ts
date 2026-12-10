/** A number per entity id, at index `id`, {@link NO_ENTITY_VALUE} where the entity has none: a post
 *  copies it in one piece, where a map of every resource node is cloned entry by entry. */
export type EntityValues = Int32Array;

export const NO_ENTITY_VALUE = -1;

/** The number `values` holds for entity `id`; undefined where it holds none. */
export function entityValue(values: EntityValues, id: number): number | undefined {
  const value = values[id];
  return value === undefined || value === NO_ENTITY_VALUE ? undefined : value;
}
