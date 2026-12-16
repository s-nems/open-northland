import type { InstalledMapRecord } from '@open-northland/content/map-source/installed';
import { element } from '@open-northland/ui/parts/dom';

/** Design px beyond the list's visible part within which a card's picture already loads. */
const LOAD_AHEAD = '200px';

export interface CardPictures {
  /** Shows in `frame` the picture of `record`'s map once its card nears the list's visible part. */
  watch(frame: HTMLElement, record: InstalledMapRecord): void;
  /** Lets go of the cards of a list drawn anew. */
  clear(): void;
}

/**
 * The pictures of the cards in `list`: each map's own picture or terrain preview, read from the store
 * only for the cards a person scrolls to, so a list of hundreds of maps reads the files of a screenful.
 * Without a picture, or where the page cannot watch the list, a card keeps its empty frame.
 */
export function createCardPictures(
  list: HTMLElement,
  pictureUrl: (record: InstalledMapRecord) => Promise<string | null>,
): CardPictures {
  const records = new WeakMap<Element, InstalledMapRecord>();
  if (typeof IntersectionObserver === 'undefined') return { watch() {}, clear() {} };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        const record = records.get(target);
        if (!isIntersecting || record === undefined) continue;
        observer.unobserve(target);
        void pictureUrl(record).then(
          (url) => {
            if (url === null) return;
            const image = element('img', '');
            image.alt = '';
            image.src = url;
            target.replaceChildren(image);
          },
          () => undefined,
        );
      }
    },
    { root: list, rootMargin: LOAD_AHEAD },
  );
  return {
    watch(frame, record) {
      records.set(frame, record);
      observer.observe(frame);
    },
    clear: () => observer.disconnect(),
  };
}
