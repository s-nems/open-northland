import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HypertextBook } from '@open-northland/data';
import {
  assetOfSuffix,
  BriefingDocument,
  type ConvertedBlock,
  mapIdOfStem,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr } from '../helpers.js';

/**
 * Cross-file invariants for the decoded hypertext the mission window renders: the briefing documents
 * and the history books parse, carry no empty page, name only pictures the same run emitted, and link
 * only to pages of their own book. The decoder's line, underscore and picture heuristics are proved
 * against synthetic pages elsewhere; this is the hold against the real corpus. Skips without generated content (see `helpers.ts`).
 */

/** A page that only acts: every block a voice or a move of the game's view, nothing to draw. */
function actsOnly(blocks: readonly ConvertedBlock[]): boolean {
  return blocks.every((b) => b.kind === 'voice' || b.kind === 'lookAt' || b.kind === 'lookAtGroup');
}

function pictureFile(file: string): string {
  return resolve(contentDir(), 'gui', 'hypertext', file);
}

/** Every converted page of a briefing document in each language it holds, as `[where, blocks]`. */
function convertedPages(raw: unknown): (readonly [string, readonly ConvertedBlock[]])[] {
  return BriefingDocument.parse(raw).pages.flatMap((page) =>
    'converted' in page
      ? Object.entries(page.converted).flatMap(([lang, blocks]) =>
          blocks === undefined ? [] : [[`${lang}/${page.id}`, blocks] as const],
        )
      : [],
  );
}

function textOf(block: ConvertedBlock): string | null {
  return block.kind === 'paragraph' ? block.words : null;
}

describe.runIf(hasRealIr())('decoded hypertext', () => {
  it('emits no empty briefing page, and every picture a page names', () => {
    const dir = resolve(contentDir(), 'maps');
    const names = readdirSync(dir);
    const files = names.filter((f) => f.endsWith('.briefing.json'));
    const assetsOf = (mapId: string) =>
      new Set(
        names.flatMap((name) =>
          name.startsWith(`${mapId}.`) ? [assetOfSuffix(name.slice(mapId.length))?.id] : [],
        ),
      );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      // A sub-map's pages name the assets its map holds.
      const held = assetsOf(mapIdOfStem(file.replace('.briefing.json', '')));
      for (const [page, blocks] of convertedPages(JSON.parse(readFileSync(resolve(dir, file), 'utf8')))) {
        const where = `${file} ${page}`;
        expect(blocks.length, where).toBeGreaterThan(0);
        // `saga-campaign_04_04.sub-s1` pages 500 and 600, which its script plays when a hero dies, include
        // `briefings.txt` sections 500 and 600 the file lacks (it holds 100 and 200), so only their
        // camera move is left, in the original German as in every translation.
        expect(
          actsOnly(blocks) ||
            blocks.some((b) => (textOf(b) ?? '').trim() !== '' || b.kind === 'picture' || b.kind === 'views'),
          where,
        ).toBe(true);
        for (const block of blocks) {
          if (block.kind === 'picture') expect(held.has(block.asset), where).toBe(true);
        }
      }
    }
  });

  it('opens each history book on a page it holds and links only inside it', () => {
    const dir = resolve(contentDir(), 'gui', 'history');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const book = HypertextBook.parse(JSON.parse(readFileSync(resolve(dir, file), 'utf8')));
      expect(Object.keys(book.pages), file).toContain(book.start);
      for (const [id, blocks] of Object.entries(book.pages)) {
        const where = `${file} ${id}`;
        expect(blocks.length, where).toBeGreaterThan(0);
        for (const block of blocks) {
          if (block.kind === 'picture') expect(existsSync(pictureFile(block.file)), where).toBe(true);
          else if (block.kind === 'text' && block.link !== undefined) {
            expect(Object.keys(book.pages), where).toContain(block.link);
          }
        }
      }
    }
  });
});
