import { EMPTY_NEWS_DOCUMENT, NEWS_FILE_MAX_BYTES } from '@open-northland/data';
import { type Body, jsonBody } from '../catalog/snapshot.js';
import type { Log } from '../log.js';
import { WatchedFile } from '../watched-file.js';
import { parseNewsBytes } from './document.js';

/** The news file as the server sends it; without a file there is no news. */
export class NewsFile extends WatchedFile<Body> {
  constructor(path: string, log: Log) {
    super({
      path,
      log,
      maxBytes: NEWS_FILE_MAX_BYTES,
      parse: (bytes) => {
        const news = parseNewsBytes(bytes);
        return news.ok ? { ok: true, value: jsonBody(news.value) } : news;
      },
      missing: jsonBody(EMPTY_NEWS_DOCUMENT),
      refused: 'news refused',
    });
  }
}
