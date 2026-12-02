import assert from 'node:assert/strict';
import type { TerrainLane } from '@open-northland/editor/model';
import type { Locator, Page } from 'playwright';

/** A map, a menu and a match open in seconds; a loaded machine takes far longer. */
export const OPEN_TIMEOUT_MS = 180_000;
/** The stage tabs the journey works on, by their place, and how many there are. */
export const STAGE_TABS = { terrain: 0, objects: 1, rules: 3 } as const;
export const STAGE_COUNT = 6;
/** The fewest distinct colours a drawn frame of the map or a match holds; a blank one holds one. */
const LEAST_COLOURS = 24;
/** Shots of the view before an edit, and the frames between them, that tell what moves by itself from
 *  what the edit changed: about a second in all. */
const STILL_SHOTS = 4;
const STILL_FRAMES = 20;
/** How far apart two pixels may be, as summed channel difference, and still count as the same. */
const SAME_TOLERANCE = 24;
/** Colours count as one when they agree in the top bits of each channel. */
const COLOUR_SHIFT = 4;
const RGBA_STRIDE = 4;

/** A box of the page in CSS px, as a screenshot clips it. */
export interface Clip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A node of the half-cell lattice. */
export interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** Whether the editor finished opening a map. Runs in the page. */
export const editorOpen = (): boolean =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

export const opens = (page: Page, check: () => unknown) =>
  page.waitForFunction(check, null, { timeout: OPEN_TIMEOUT_MS });

export const stageTab = (page: Page, index: number): Locator =>
  page.locator('.editor-stages').getByRole('tab').nth(index);

/** Opens the stage at tab `index`. A click on the open stage's tab folds its panel away, so only
 *  another stage's tab is clicked. */
export async function openStage(page: Page, index: number): Promise<void> {
  const tab = stageTab(page, index);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await page.locator('.editor-panel > .editor-stage').nth(index).waitFor({ state: 'visible' });
}

/** What the editor shows: the map, what it copies, its title, save state, address, stage and history.
 *  Runs in the page. */
export const shown = () => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined) throw new Error('no editor');
  const { model, saver, history } = editor;
  const search = new URLSearchParams(window.location.search);
  return {
    mapId: saver.mapId,
    copyOf: model.meta.origin.copyOf?.map ?? null,
    title: model.meta.title[model.meta.language] ?? null,
    stored: saver.stored,
    unsaved: saver.unsaved,
    address: search.get('editor'),
    stage: search.get('stage'),
    tab: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
    history: history.nextUndo !== null || history.nextRedo !== null,
  };
};

/** A hash of the main map's terrain lane `lane` as the model holds it. */
export const laneHash = (page: Page, lane: TerrainLane): Promise<number> =>
  page.evaluate((name: TerrainLane) => {
    const values = window.__opennorthlandEditor?.model.main.terrain.lanes[name] ?? [];
    let hash = 0;
    for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + (values[at] ?? 0)) | 0;
    return hash;
  }, lane);

/** Hashes of everything a save keeps of the open map, by part: each terrain lane and the script and
 *  briefing documents of the main map and each sub-map, and the meta document but its identity. Runs
 *  in the page. */
export const mapDigest = (): Record<string, number> => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined) throw new Error('no editor');
  const { model } = editor;
  const hash = (text: string): number => {
    let value = 0;
    for (let at = 0; at < text.length; at++) value = (Math.imul(value, 31) + text.charCodeAt(at)) | 0;
    return value;
  };
  const sorted = (value: unknown): string =>
    JSON.stringify(value, (_key, inner: unknown) =>
      ArrayBuffer.isView(inner)
        ? Array.from(new Uint8Array(inner.buffer, inner.byteOffset, inner.byteLength))
        : inner !== null && typeof inner === 'object' && !Array.isArray(inner)
          ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
          : inner,
    );
  // The store stamps the identity with the time of the write, which the open model does not take.
  const { identity: _identity, ...meta } = model.meta;
  const parts: Record<string, number> = { meta: hash(sorted(meta)) };
  for (const [name, scope] of [['main', model.main] as const, ...model.subMaps.entries()]) {
    for (const [lane, values] of Object.entries(scope.terrain.lanes))
      parts[`${name}.${lane}`] = hash(sorted(values));
    parts[`${name}.script`] = hash(sorted(scope.script));
    parts[`${name}.briefing`] = hash(sorted(scope.briefing));
  }
  return parts;
};

/** Resolves after `count` animation frames, so what the view draws for an input is on screen. */
export function frames(page: Page, count = 2): Promise<void> {
  return page.evaluate(
    (left) =>
      new Promise<void>((resolve) => {
        const step = (): void => {
          left -= 1;
          if (left === 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

/** The box of the map's view on screen; throws when it does not show. */
export async function viewBox(page: Page): Promise<Clip> {
  const box = await page.locator('.editor-view').boundingBox();
  if (box === null || box.width === 0 || box.height === 0) throw new Error('the map view does not show');
  return box;
}

/** The middle of `box`. */
export const centreOf = (box: Clip): { x: number; y: number } => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/** The node „Pozycja” reads with the pointer at `point`, or null when it names none. */
export async function nodeAt(page: Page, point: { x: number; y: number }): Promise<Node | null> {
  await page.mouse.move(point.x, point.y);
  await frames(page);
  const text = (await page.locator('.editor-position > span').first().textContent()) ?? '';
  const numbers = /(\d+)\D+(\d+)/.exec(text);
  return numbers === null ? null : { hx: Number(numbers[1]), hy: Number(numbers[2]) };
}

/**
 * What the screenshots `shots` (PNGs of one clip) hold, decoded in the page: the distinct colours of
 * the last, and the pixels that stayed the same over all the others and differ in the last, so water,
 * swaying trees and creatures that move by themselves do not count as a change.
 */
function readShots(page: Page, shots: readonly Buffer[]): Promise<{ colours: number; changed: number }> {
  return page.evaluate(
    async ({ images, tolerance, shift, stride }) => {
      const read = async (base64: string): Promise<Uint8ClampedArray> => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        if (context === null) throw new Error('no 2d context');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const data = await Promise.all(images.map(read));
      const last = data.at(-1) ?? new Uint8ClampedArray();
      const befores = data.slice(0, -1);
      const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray, at: number): boolean =>
        Math.abs((a[at] ?? 0) - (b[at] ?? 0)) +
          Math.abs((a[at + 1] ?? 0) - (b[at + 1] ?? 0)) +
          Math.abs((a[at + 2] ?? 0) - (b[at + 2] ?? 0)) >
        tolerance;
      const [first] = befores;
      const colours = new Set<number>();
      let changed = 0;
      for (let at = 0; at < last.length; at += stride) {
        colours.add(
          (((last[at] ?? 0) >> shift) << 16) |
            (((last[at + 1] ?? 0) >> shift) << 8) |
            ((last[at + 2] ?? 0) >> shift),
        );
        if (first === undefined || befores.length < 2 || befores.some((shot) => apart(first, shot, at)))
          continue;
        if (apart(first, last, at)) changed++;
      }
      return { colours: colours.size, changed };
    },
    {
      images: shots.map((shot) => shot.toString('base64')),
      tolerance: SAME_TOLERANCE,
      shift: COLOUR_SHIFT,
      stride: RGBA_STRIDE,
    },
  );
}

/** The pointer off the view, where it draws no brush outline nor a picture of the kind to place. */
async function park(page: Page): Promise<void> {
  const status = await page.locator('.editor-status').boundingBox();
  assert.ok(status !== null, 'the status bar shows');
  await page.mouse.move(status.x + status.width / 2, status.y + status.height / 2);
  await frames(page);
}

/** Asserts that `clip` of the page, the whole page when none, draws more than one plain colour. */
export async function assertDraws(page: Page, what: string, clip?: Clip): Promise<void> {
  if (clip !== undefined) await park(page);
  const shot = await page.screenshot(clip === undefined ? {} : { clip });
  const { colours } = await readShots(page, [shot]);
  assert.ok(colours >= LEAST_COLOURS, `${what} draws ${colours} colours`);
}

/** Shots of `clip` some frames apart, with the pointer off the view, to compare an edit with. */
export async function shotsBefore(page: Page, clip: Clip): Promise<Buffer[]> {
  await park(page);
  const shots = [await page.screenshot({ clip })];
  while (shots.length < STILL_SHOTS) {
    await frames(page, STILL_FRAMES);
    shots.push(await page.screenshot({ clip }));
  }
  return shots;
}

/** How many still pixels of `clip` differ from the shots before, once the view drew what it was told. */
export async function changedSince(page: Page, befores: readonly Buffer[], clip: Clip): Promise<number> {
  await park(page);
  await page.evaluate(() => window.__opennorthlandEditor?.idle());
  await frames(page);
  return (await readShots(page, [...befores, await page.screenshot({ clip })])).changed;
}
