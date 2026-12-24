import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ContentFetch } from '@open-northland/content/url';
import { jsonObject } from '../../../http/outgoing.js';
import { errorMessage } from '../../../log.js';
import { isMissing } from '../../../store.js';
import { readCappedBody } from '../../../upstream/body.js';

/** The name of a content tree: the hash of all its files (`packages/app/build/content-hash.ts`). */
const TREE_HASH = /^[0-9a-f]{64}$/;
/** What the game's build says of itself, beside its page. */
const VERSION_FILE = '/version.json';
const MAX_VERSION_BYTES = 64 * 1024;
/** The generated rules are about 15 MB, a map's documents far less. */
const MAX_FILE_BYTES = 128 * 1024 * 1024;
const FILE_TIMEOUT_MS = 120_000;
const NOT_FOUND = 404;
const OWNER_ONLY_DIR = 0o700;

/** The web host did not give what it should have, so another try may do. */
export class HostError extends Error {}

/** The generated content of one release, as the game's web host serves it. */
export interface ContentTree {
  /** Null for a development server, whose files change under one address and are never kept. */
  readonly hash: string | null;
  /** Reads a content path such as `/ir.json`: 404 for a file the tree lacks, and a `HostError` for one that
   *  did not come. */
  readonly fetch: ContentFetch;
}

export interface ContentTrees {
  /** The one served now first, then the ones kept of earlier releases. */
  readonly trees: readonly ContentTree[];
  /** Why the served one is missing among them; null when it is there. */
  readonly silence: HostError | null;
}

/** The content trees there are to look for a match's own in. A file read once is kept in `cacheDir`, under
 *  the hash that names its tree. */
export async function contentTrees(host: string, cacheDir: string): Promise<ContentTrees> {
  const kept = await keptHashes(cacheDir);
  let served: ContentTree | null = null;
  let silence: HostError | null = null;
  try {
    const hash = await servedHash(host);
    served = {
      hash,
      fetch: hash === null ? (path) => download(host, path) : keeping(join(cacheDir, hash), host, hash),
    };
  } catch (error) {
    if (!(error instanceof HostError)) throw error;
    silence = error;
  }
  const earlier = kept
    .filter((hash) => hash !== served?.hash)
    .map((hash): ContentTree => ({ hash, fetch: (path) => keptFile(join(cacheDir, hash), path) }));
  return { trees: [...(served === null ? [] : [served]), ...earlier], silence };
}

/** Leaves the trees of `hashes` alone in the cache, the first as the latest used. */
export async function keepOnly(cacheDir: string, hashes: readonly (string | null)[]): Promise<void> {
  const [latest] = hashes;
  const now = new Date();
  if (latest != null) await utimes(join(cacheDir, latest), now, now);
  for (const hash of await keptHashes(cacheDir)) {
    if (!hashes.includes(hash)) await forgetTree(cacheDir, hash);
  }
}

/** A tree with a damaged file is read anew. */
export function forgetTree(cacheDir: string, hash: string): Promise<void> {
  return rm(join(cacheDir, hash), { recursive: true, force: true });
}

async function keptHashes(cacheDir: string): Promise<readonly string[]> {
  try {
    return (await readdir(cacheDir)).filter((name) => TREE_HASH.test(name));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** The hash of the tree the host serves; null for a host that names none, such as a development server. */
async function servedHash(host: string): Promise<string | null> {
  const response = await ask(`${host}${VERSION_FILE}`, MAX_VERSION_BYTES);
  if (!response.ok) return null;
  const hash = jsonObject(new Uint8Array(await response.arrayBuffer()))?.content;
  return typeof hash === 'string' && TREE_HASH.test(hash) ? hash : null;
}

function keeping(dir: string, host: string, hash: string): ContentFetch {
  return async (path) => {
    const kept = await keptFile(dir, path);
    if (kept.ok) return kept;
    const response = await download(host, `/c/${hash}${path}`);
    if (!response.ok) return response;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const file = join(dir, path);
    const temporary = `${file}.${randomUUID()}.tmp`;
    await mkdir(dirname(file), { recursive: true, mode: OWNER_ONLY_DIR });
    await writeFile(temporary, bytes);
    await rename(temporary, file);
    return new Response(bytes);
  };
}

/** Content paths come from `packages/content`, which makes them of checked map ids alone. */
async function keptFile(dir: string, path: string): Promise<Response> {
  try {
    return new Response(await readFile(join(dir, path)));
  } catch (error) {
    if (!isMissing(error)) throw error;
    return new Response(null, { status: NOT_FOUND });
  }
}

const download = (host: string, path: string): Promise<Response> => ask(`${host}${path}`, MAX_FILE_BYTES);

/** The answer with its whole body read. A redirect leads to another release's files, so it is an error. */
async function ask(url: string, maxBytes: number): Promise<Response> {
  let response: Response;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
    if (response.status === NOT_FOUND) return new Response(null, { status: NOT_FOUND });
    bytes = new Uint8Array(await readCappedBody(response, maxBytes));
  } catch (error) {
    const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    throw new HostError(`${url} did not come: ${errorMessage(reason)}`);
  }
  if (!response.ok) throw new HostError(`${url} answered ${response.status}`);
  return new Response(bytes);
}
