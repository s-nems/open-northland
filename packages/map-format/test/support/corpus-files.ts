import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

/** Where the corpus of the current format is kept, file by file: a change to the format edits it in place. */
export const CURRENT_CORPUS = new URL('../fixtures/current/', import.meta.url);
/** Where the corpus of each released format is kept, one archive `v<N>.json.gz` each. */
const RELEASED_CORPORA = new URL('../fixtures/released/', import.meta.url);
const ARCHIVE = /^v([1-9][0-9]*)\.json\.gz$/;

/** The files of a corpus that hold no map: the SHA-256 of the others, the format's contract and
 *  schemas, and what the maps lower to. */
export const SUMS_FILE = 'SHA256SUMS';
export const CONTRACT_FILE = 'contract.json';
export const SCHEMA_DIRECTORY = 'schema';
export const LOWERED_FILE = 'lowered.json';

/** The bytes of every file of a corpus by its path, `/` between the parts, in path order. */
export type Corpus = ReadonlyMap<string, Uint8Array>;

/** Every file under `directory`, of any depth. */
export function readCorpus(directory: URL): Corpus {
  const paths = (at: string): string[] =>
    readdirSync(new URL(at, directory))
      .map((name) => `${at}${name}`)
      .flatMap((path) => (statSync(new URL(path, directory)).isDirectory() ? paths(`${path}/`) : [path]));
  return new Map(
    paths('')
      .sort()
      .map((path) => [path, new Uint8Array(readFileSync(new URL(path, directory)))]),
  );
}

/** The corpus of the current format, empty where none is written. */
export function currentCorpus(): Corpus {
  return existsSync(CURRENT_CORPUS) ? readCorpus(CURRENT_CORPUS) : new Map();
}

/** The corpus of every released format, oldest first. */
export function releasedCorpora(): [version: number, corpus: Corpus][] {
  return readdirSync(RELEASED_CORPORA)
    .map((name): [number, Corpus] => {
      const version = ARCHIVE.exec(name)?.[1];
      if (version === undefined) throw new Error(`${name} is no archive of a released format`);
      return [Number(version), unpackCorpus(readFileSync(new URL(name, RELEASED_CORPORA)))];
    })
    .sort(([a], [b]) => a - b);
}

export const archiveOf = (version: number): URL => new URL(`v${version}.json.gz`, RELEASED_CORPORA);

/** A file of an archive: its text where its bytes are UTF-8, which compresses better, else base64. */
type Packed = { readonly text: string } | { readonly base64: string };

function corpusJson(corpus: Corpus): string {
  const packed = [...corpus].map(([path, bytes]): [string, Packed] => {
    const buffer = Buffer.from(bytes);
    const text = buffer.toString('utf8');
    return [
      path,
      Buffer.from(text, 'utf8').equals(buffer) ? { text } : { base64: buffer.toString('base64') },
    ];
  });
  return JSON.stringify(Object.fromEntries(packed));
}

export function packCorpus(corpus: Corpus): Uint8Array {
  return gzipSync(corpusJson(corpus), { level: 9 });
}

/** The gzip header's byte that says which optional fields follow, none of them in our archives. */
const GZIP_FLAGS_BYTE = 3;

/** Throws for an archive that holds more than its corpus, which the digest of the corpus would not show. */
function unpackCorpus(archive: Uint8Array): Corpus {
  const json = gunzipSync(archive).toString('utf8');
  const packed = JSON.parse(json) as Readonly<Record<string, Packed>>;
  const corpus = new Map(
    Object.entries(packed).map(([path, file]) => [
      path,
      new Uint8Array('text' in file ? Buffer.from(file.text, 'utf8') : Buffer.from(file.base64, 'base64')),
    ]),
  );
  if (archive[GZIP_FLAGS_BYTE] !== 0 || json !== corpusJson(corpus))
    throw new Error('an archive of a released format is not as freeze.ts writes it');
  return corpus;
}

/** The text of the file at `path`, null where the corpus holds none. */
export function corpusText(corpus: Corpus, path: string): string | null {
  const bytes = corpus.get(path);
  return bytes === undefined ? null : Buffer.from(bytes).toString('utf8');
}

/** The SHA-256 of every file of `corpus` but the sums, one `<hex>  <path>` line each in path order, as
 *  `shasum -a 256 -c` reads them. */
export function corpusSums(corpus: Corpus): string {
  return [...corpus]
    .filter(([path]) => path !== SUMS_FILE)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, bytes]) => `${digestOf(bytes)}  ${path}\n`)
    .join('');
}

/** The SHA-256 of `content`, as lower-case hex. */
export function digestOf(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}
