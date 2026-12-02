import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HypertextBook } from '@open-northland/data';
import {
  assetOfSuffix,
  BriefingDocument,
  type ConvertedBlock,
  mapIdOfStem,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr } from '../helpers.js';

/**
 * Cross-file invariants for the decoded hypertext the mission window renders: the briefing documents
 * and the history books parse, carry no empty page, name only pictures the same run emitted, and link
 * only to pages of their own book; a map picture names a node of its own map's half-cell lattice. The
 * decoder's line, underscore and picture heuristics are proved against synthetic pages elsewhere; this
 * is the hold against the real corpus. Skips without generated content (see `helpers.ts`).
 */

/**
 * Map pictures the original German authoring places past their own map, kept by every translation:
 * `saga-campaign_04_01.sub-s2` (56 x 66 cells, a 112 x 132 node lattice) on its win page, and
 * `saga-campaign_04_03` and `saga-campaign_04_05` (260 x 320 cells, 520 x 640 nodes) on pages 21 and
 * 22, whose x runs past 520. The map view projects such a node like any other and floors the off-map
 * margin with the world's backdrop.
 */
const AUTHORED_OFF_MAP_NODES: ReadonlyMap<string, readonly (readonly [number, number])[]> = new Map([
  ['saga-campaign_04_01.sub-s2.briefing.json', [[24, 287]]],
  [
    'saga-campaign_04_03.briefing.json',
    [
      [581, 291],
      [578, 299],
    ],
  ],
  ['saga-campaign_04_05.briefing.json', [[581, 291]]],
]);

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
    const files = readdirSync(dir).filter((f) => f.endsWith('.briefing.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const mapId = file.replace('.briefing.json', '');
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
        // A sub-map's pages name the assets its map holds.
        const held = new Set(
          readdirSync(dir).flatMap((name) =>
            name.startsWith(`${mapIdOfStem(mapId)}.`)
              ? [assetOfSuffix(name.slice(mapIdOfStem(mapId).length))?.id]
              : [],
          ),
        );
        for (const block of blocks) {
          if (block.kind === 'picture') expect(held.has(block.asset), where).toBe(true);
        }
      }
    }
  });

  it('names map pictures by a node inside their map, most of them past its cell grid', () => {
    const dir = resolve(contentDir(), 'maps');
    let pictures = 0;
    let pastCellGrid = 0;
    const offMapSeen = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.briefing.json'))) {
      const pages = convertedPages(JSON.parse(readFileSync(resolve(dir, file), 'utf8')));
      const map = JSON.parse(
        readFileSync(resolve(dir, file.replace('.briefing.json', '.terrain.json')), 'utf8'),
      );
      const { width, height } = map as { width: number; height: number };
      const offMap = AUTHORED_OFF_MAP_NODES.get(file) ?? [];
      for (const [, blocks] of pages) {
        for (const block of blocks) {
          if (block.kind !== 'views') continue;
          for (const view of block.views) {
            if (view.kind !== 'node') continue;
            const { hx, hy } = view;
            pictures++;
            if (hx >= width || hy >= height) pastCellGrid++;
            if (offMap.some(([x, y]) => x === hx && y === hy)) {
              offMapSeen.add(`${file} (${hx}, ${hy})`);
              continue;
            }
            expect(hx < 2 * width && hy < 2 * height, `${file} node (${hx}, ${hy})`).toBe(true);
          }
        }
      }
    }
    // A cell address would stay inside the cell grid; the corpus leaves it for most pictures.
    expect(pastCellGrid).toBeGreaterThan(pictures / 2);
    expect([...offMapSeen].sort()).toEqual(
      [...AUTHORED_OFF_MAP_NODES]
        .flatMap(([file, nodes]) => nodes.map(([x, y]) => `${file} (${x}, ${y})`))
        .sort(),
    );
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
