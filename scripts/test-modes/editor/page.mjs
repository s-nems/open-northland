// What the editor smoke reads off a page: frames, the node under the pointer, the editor's documents
// and the pixels of the map's view.
import assert from 'node:assert/strict';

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

/** Resolves after `count` animation frames, so what the view draws for an input is on screen. */
export function frames(page, count = 2) {
  return page.evaluate(
    (left) =>
      new Promise((resolve) => {
        const step = () => (--left === 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
}

/** Whether the editor finished opening a map. */
export const editorReady = () =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

/** The box of the map's view on screen; throws when it does not show. */
export async function viewBox(page) {
  const box = await page.locator('.editor-view').boundingBox();
  if (box === null || box.width === 0 || box.height === 0) throw new Error('the map view does not show');
  return box;
}

/** The node „Pozycja” reads with the pointer at `(x, y)`, or null when it names none. */
export async function nodeAt(page, { x, y }) {
  await page.mouse.move(x, y);
  await frames(page);
  const text = (await page.locator('.editor-position > span').first().textContent()) ?? '';
  const numbers = /(\d+)\D+(\d+)/.exec(text);
  return numbers === null ? null : { hx: Number(numbers[1]), hy: Number(numbers[2]) };
}

/** A hash of one terrain lane of the main map as the model holds it. Runs in the page. */
export const laneHash = (lane) => {
  const values = window.__opennorthlandEditor.model.main.terrain.lanes[lane];
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return hash;
};

/** Hashes of everything a save keeps of the open map, by part: each terrain lane and the script and
 *  briefing documents of the main map and each sub-map, and the meta document but its identity. Runs
 *  in the page. */
export const mapDigest = () => {
  const { model } = window.__opennorthlandEditor;
  const hash = (text) => {
    let value = 0;
    for (let at = 0; at < text.length; at++) value = (Math.imul(value, 31) + text.charCodeAt(at)) | 0;
    return value;
  };
  const sorted = (value) =>
    JSON.stringify(value, (_key, inner) =>
      ArrayBuffer.isView(inner)
        ? Array.from(inner)
        : inner !== null && typeof inner === 'object' && !Array.isArray(inner)
          ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
          : inner,
    );
  // The store stamps the identity with the time of the write, which the open model does not take.
  const { identity: _identity, ...meta } = model.meta;
  const parts = { meta: hash(sorted(meta)) };
  for (const [name, scope] of [['main', model.main], ...model.subMaps.entries()]) {
    for (const [lane, values] of Object.entries(scope.terrain.lanes))
      parts[`${name}.${lane}`] = hash(sorted(values));
    parts[`${name}.script`] = hash(sorted(scope.script));
    parts[`${name}.briefing`] = hash(sorted(scope.briefing));
  }
  return parts;
};

/**
 * What the screenshots `shots` (PNG buffers of one clip) hold, decoded in the page: the distinct
 * colours of the last, and the pixels that stayed the same over all the others and differ in the
 * last, so water, swaying trees and creatures that move by themselves do not count as a change.
 */
function readShots(page, shots) {
  return page.evaluate(
    async ({ images, tolerance, shift, stride }) => {
      const read = async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const data = await Promise.all(images.map(read));
      const last = data.at(-1);
      const befores = data.slice(0, -1);
      const apart = (a, b, at) =>
        Math.abs(a[at] - b[at]) + Math.abs(a[at + 1] - b[at + 1]) + Math.abs(a[at + 2] - b[at + 2]) >
        tolerance;
      const colours = new Set();
      let changed = 0;
      for (let at = 0; at < last.length; at += stride) {
        colours.add(((last[at] >> shift) << 16) | ((last[at + 1] >> shift) << 8) | (last[at + 2] >> shift));
        if (befores.length < 2 || befores.some((shot) => apart(befores[0], shot, at))) continue;
        if (apart(befores[0], last, at)) changed++;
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
async function park(page) {
  const status = await page.locator('.editor-status').boundingBox();
  assert.ok(status !== null, 'the status bar shows');
  await page.mouse.move(status.x + status.width / 2, status.y + status.height / 2);
  await frames(page);
}

/** Asserts that `clip` of the page, the whole page when none, draws more than one plain colour. */
export async function assertDraws(page, what, clip) {
  if (clip !== undefined) await park(page);
  const { colours } = await readShots(page, [await page.screenshot(clip === undefined ? {} : { clip })]);
  assert.ok(colours >= LEAST_COLOURS, `${what} draws ${colours} colours`);
}

/** Shots of `clip` some frames apart, with the pointer off the view, to compare an edit with. */
export async function shotsBefore(page, clip) {
  await park(page);
  const shots = [await page.screenshot({ clip })];
  while (shots.length < STILL_SHOTS) {
    await frames(page, STILL_FRAMES);
    shots.push(await page.screenshot({ clip }));
  }
  return shots;
}

/** How many still pixels of `clip` differ from the shots before, once the view drew what it was told. */
export async function changedSince(page, befores, clip) {
  await park(page);
  await page.evaluate(() => window.__opennorthlandEditor.idle());
  await frames(page);
  return (await readShots(page, [...befores, await page.screenshot({ clip })])).changed;
}
