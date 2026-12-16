import { CATALOG_MAP_ID, CatalogEntry, type CatalogFile, type CatalogKind } from '@open-northland/data';
import { permittedDownloadUrl } from '../upstream/urls.js';

/** The status the catalogue's moderators give a published download. */
const ACCEPTED_STATUS = 'zaakceptowany';
const CATALOG_ORIGIN = 'https://culturesnation.pl';
/** The upstream site's slug rule, as its pages build it: Polish letters plain, every other run of
 *  non-alphanumerics a hyphen, at most this long. The site redirects a wrong slug to its own. */
const SLUG_MAX_LENGTH = 80;
const SLUG_FALLBACK = 'wpis';
const POLISH_PLAIN: Readonly<Record<string, string>> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
};

export function catalogPageSlug(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (letter) => POLISH_PLAIN[letter] ?? letter)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
  return slug === '' ? SLUG_FALLBACK : slug;
}

/** The entry's own page on the upstream site: `/downloads/<documentId>/<slug>`. */
export function catalogPageUrl(documentId: string, title: string): string {
  return `${CATALOG_ORIGIN}/downloads/${documentId}/${catalogPageSlug(title)}`;
}
const C2M_SUFFIX = '.c2m';
const ID_PREFIX = 'cn-';

/** Lowercase words of the upstream's free-text `category` that place an entry, checked in order. */
const KIND_KEYWORDS: readonly (readonly [keyword: string, kind: CatalogKind])[] = [
  ['singleplayer', 'single'],
  ['multiplayer', 'multi'],
  ['kampanie', 'campaign'],
];
/** The word of the "maps from the Cultures series" categories. */
const SERIES_KEYWORD = 'serii';

/** What the upstream's category text says about an entry; text no keyword places is `other`. */
export function classifyCategory(label: string): { kind: CatalogKind; series: boolean } {
  const lower = label.toLowerCase();
  const kind = KIND_KEYWORDS.find(([keyword]) => lower.includes(keyword))?.[1] ?? 'other';
  return { kind, series: lower.includes(SERIES_KEYWORD) };
}

/** An upstream record kept out of the catalogue, and why. */
export interface SkippedRecord {
  readonly upstreamId: unknown;
  readonly reason: string;
}

/** A normalized entry with what the thumbnail and conversion jobs need and the catalogue does not
 *  expose. */
export interface NormalizedRecord {
  readonly entry: CatalogEntry;
  /** Absolute screenshot URL on the upstream, or null when the record has none. */
  readonly screenshotUrl: string | null;
  /** The download on the catalogue's own host; null for an `external` file, which is never fetched. */
  readonly fileUrl: string | null;
}

export interface Normalized {
  readonly records: readonly NormalizedRecord[];
  readonly skipped: readonly SkippedRecord[];
}

type UpstreamRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is UpstreamRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Our map id for an upstream `documentId`; null when the result would not be a valid map id. */
export function catalogMapId(documentId: string): string | null {
  if (documentId === '') return null;
  const id = `${ID_PREFIX}${documentId.toLowerCase()}`;
  return CATALOG_MAP_ID.test(id) ? id : null;
}

/** Allowed origins are fetched automatically; other HTTP(S) files stay manual download links. */
export function classifyFile(fileUrl: string, upstream: string): CatalogFile | null {
  let url: URL;
  try {
    url = new URL(fileUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (!permittedDownloadUrl(url, upstream)) return { kind: 'external', url: url.toString() };
  return url.pathname.toLowerCase().endsWith(C2M_SUFFIX) ? { kind: 'c2m' } : { kind: 'archive' };
}

/** The record's download: the legacy `fileUrl` when the author gave one, else the archive uploaded to
 *  the catalogue's media library, which a newer record keeps in `file` and leaves `fileUrl` empty. */
function downloadUrl(record: UpstreamRecord, upstream: string): string | null {
  const listed = text(record.fileUrl);
  if (listed !== '') return listed;
  const file = record.file;
  if (!isRecord(file)) return null;
  const path = text(file.url);
  if (path === '') return null;
  try {
    return new URL(path, upstream).toString();
  } catch {
    return null;
  }
}

/** The free-text version, with the free-text size in brackets when the author gave both. */
function versionText(record: UpstreamRecord): string | undefined {
  const version = text(record.version);
  if (version === '') return undefined;
  const size = text(record.fileSize);
  return size === '' ? version : `${version} (${size})`;
}

/** The small rendition when the upstream made one, else the original upload. */
function screenshotUrl(record: UpstreamRecord, upstream: string): string | null {
  const shot = record.screenshot;
  if (!isRecord(shot)) return null;
  const small = isRecord(shot.formats) && isRecord(shot.formats.small) ? text(shot.formats.small.url) : '';
  const path = small || text(shot.url);
  if (path === '') return null;
  try {
    const url = new URL(path, upstream);
    return permittedDownloadUrl(url, upstream) ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizeRecord(record: unknown, upstream: string): NormalizedRecord | SkippedRecord {
  if (!isRecord(record)) return { upstreamId: null, reason: 'not an object' };
  const upstreamId = record.id;
  const skip = (reason: string): SkippedRecord => ({ upstreamId, reason });
  if (record.acceptStatus !== ACCEPTED_STATUS) return skip(`acceptStatus ${String(record.acceptStatus)}`);
  if (typeof upstreamId !== 'number' || !Number.isInteger(upstreamId) || upstreamId < 0) return skip('no id');
  const id = catalogMapId(text(record.documentId));
  if (id === null) return skip(`documentId ${String(record.documentId)}`);
  const categoryLabel = text(record.category);
  const fileUrl = downloadUrl(record, upstream);
  if (fileUrl === null) return skip(`fileUrl ${String(record.fileUrl)}`);
  const file = classifyFile(fileUrl, upstream);
  if (file === null) return skip(`fileUrl ${fileUrl}`);
  const publishedAt = isoDate(record.publishedAt);
  const updatedAt = isoDate(record.updatedAt);
  if (publishedAt === null || updatedAt === null) return skip('no publishedAt or updatedAt');
  const version = versionText(record);
  // The schema is the served contract: an entry it refuses would fail every later catalogue write.
  const checked = CatalogEntry.safeParse({
    id,
    source: {
      documentId: text(record.documentId),
      id: upstreamId,
      page: catalogPageUrl(text(record.documentId), text(record.title)),
    },
    title: text(record.title),
    shortDescription: text(record.shortDescription),
    fullDescription: text(record.fullDescription),
    author: isRecord(record.author) ? text(record.author.username) : '',
    ...classifyCategory(categoryLabel),
    categoryLabel,
    publishedAt,
    updatedAt,
    downloadCount: count(record.downloadCount),
    likeCount: count(record.likeCount),
    ...(version === undefined ? {} : { versionText: version }),
    file,
  });
  if (!checked.success) {
    const issue = checked.error.issues[0];
    return skip(`schema: ${issue === undefined ? 'invalid' : `${issue.path.join('.')} ${issue.message}`}`);
  }
  return {
    entry: checked.data,
    screenshotUrl: screenshotUrl(record, upstream),
    fileUrl: file.kind === 'external' ? null : fileUrl,
  };
}

/** Accepted map and campaign records as catalogue entries, sorted by id; the rest with a reason. A
 *  second record with an id already taken is skipped, so ids stay unique. */
export function normalizeRecords(records: readonly unknown[], upstream: string): Normalized {
  const byId = new Map<string, NormalizedRecord>();
  const skipped: SkippedRecord[] = [];
  for (const record of records) {
    const result = normalizeRecord(record, upstream);
    if ('reason' in result) skipped.push(result);
    else if (byId.has(result.entry.id))
      skipped.push({ upstreamId: result.entry.source.id, reason: 'duplicate id' });
    else byId.set(result.entry.id, result);
  }
  const sorted = [...byId.values()].sort((a, b) =>
    a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0,
  );
  return { records: sorted, skipped };
}
