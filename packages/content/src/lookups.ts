import { type ContentSet, lastByTypeId } from '@open-northland/data';

export interface ContentLookups {
  readonly goods: ReadonlyMap<number, ContentSet['goods'][number]>;
  readonly jobs: ReadonlyMap<number, ContentSet['jobs'][number]>;
  readonly buildings: ReadonlyMap<number, ContentSet['buildings'][number]>;
  readonly vehicles: ReadonlyMap<number, ContentSet['vehicles'][number]>;
}

const lookups = new WeakMap<ContentSet, ContentLookups>();

/** The content rows by type id, built once per content set, so a resolve per frame allocates none. */
export function contentLookups(content: ContentSet): ContentLookups {
  let found = lookups.get(content);
  if (found === undefined) {
    found = {
      goods: lastByTypeId(content.goods),
      jobs: lastByTypeId(content.jobs),
      buildings: lastByTypeId(content.buildings),
      vehicles: lastByTypeId(content.vehicles),
    };
    lookups.set(content, found);
  }
  return found;
}
