import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DOCUMENT_SUFFIXES } from '../../app/src/content/map-source/files.js';
import { INSTALLED_MAP_RECORD_VERSION } from '../../app/src/content/map-source/installed.js';
import { StringsDocument, textLanguages } from '../../data/src/map-format/strings.js';
import { MAP_FORMAT_VERSION } from '../../data/src/map-format/version.js';
import { IR_VERSION } from '../../data/src/schema/content/ir-version.js';
import { MapsIndexEntry } from '../../data/src/schema/maps/listing.js';

/** `text`, a document of a shipped map, as the same document of map `mapId`: its header names that map,
 *  and so does a meta document's identity. */
function documentOf(mapId: string, text: string): string {
  const document = JSON.parse(text) as { header: { map: string }; identity?: { id: string } };
  document.header.map = mapId;
  if (document.identity !== undefined) document.identity.id = mapId;
  return JSON.stringify(document);
}

/** An installed copy, so the boot check cannot accidentally read the shipped map's static URL. Its
 *  documents are the shipped map's under its own id, which leaves their rules fingerprint as it is. */
export async function installedMapFixture(content: string) {
  const originalId = 'magiczny_las';
  const mapId = 'catalogue-persistence-probe';
  const entries = MapsIndexEntry.array().parse(
    JSON.parse(await readFile(join(content, 'maps-index.json'), 'utf8')),
  );
  const original = entries.find((entry) => entry.id === originalId);
  if (original === undefined) throw new Error('Missing installed-map test input');
  const files: [string, string][] = [];
  for (const suffix of DOCUMENT_SUFFIXES) {
    try {
      const text = await readFile(join(content, 'maps', `${originalId}${suffix}`), 'utf8');
      files.push([suffix, documentOf(mapId, text)]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const strings = StringsDocument.parse(
    JSON.parse(await readFile(join(content, 'maps', `${originalId}.strings.json`), 'utf8')),
  );
  return {
    record: {
      version: INSTALLED_MAP_RECORD_VERSION,
      source: 'original',
      revision: randomUUID(),
      mapId,
      entryId: mapId,
      fingerprint: original.fingerprint,
      irVersion: IR_VERSION,
      mapFormat: MAP_FORMAT_VERSION,
      languages: textLanguages(strings),
      index: { ...original, id: mapId, minimap: false, provenance: { kind: 'catalog', folder: originalId } },
      installedAt: Date.now(),
      size: files.reduce((bytes, [, text]) => bytes + Buffer.byteLength(text), 0),
      suffixes: files.map(([suffix]) => suffix),
    },
    files,
  };
}
