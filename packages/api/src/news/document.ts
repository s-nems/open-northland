import {
  NEWS_FILE_MAX_BYTES,
  type NewsDocument,
  type Validated,
  validateNewsDocument,
} from '@open-northland/data';
import { parseJsonFile } from '../watched-file.js';

/** Where the news lives in the API's data directory. */
export const NEWS_FILE_NAME = 'news.json';

/** Judges a news file's bytes as the server and the check CLI both read them. */
export function parseNewsBytes(bytes: Uint8Array): Validated<NewsDocument> {
  return parseJsonFile(bytes, NEWS_FILE_MAX_BYTES, validateNewsDocument);
}
