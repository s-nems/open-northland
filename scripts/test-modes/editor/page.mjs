// What the editor pass reads off a page: frames, the cursor's node, pixels of the map, and a picture
// to upload.
import { crc32, deflateSync } from 'node:zlib';

/** Screen px between neighbouring nodes at zoom 1: a cell is 68 px wide and steps 38 px a row, and the
 *  half-cell lattice has two nodes a cell each way. */
const NODE_STEP_PX = { x: 34, y: 19 };
/** Steps of the pointer toward a node before the search gives up; each lands closer. */
const NODE_SEARCH_STEPS = 10;
const PERCENT = 100;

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

/** The box of an element on screen, or null when it is not shown. */
export async function boxOf(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  return box !== null && box.width > 0 && box.height > 0 ? box : null;
}

/** The node „Pozycja” reads after the pointer moved to `(x, y)`, or its text when it names none. */
export async function positionAt(page, x, y) {
  await page.mouse.move(x, y);
  await frames(page);
  const text = (await page.locator('.editor-position > span').first().textContent()) ?? '';
  const numbers = /(\d+)\D+(\d+)/.exec(text);
  return numbers === null ? text : { hx: Number(numbers[1]), hy: Number(numbers[2]) };
}

/** The zoom the status bar shows, as a scale. */
export async function zoomScale(page) {
  const text = (await page.locator('.editor-zoom__value').textContent()) ?? '';
  return Number.parseInt(text, 10) / PERCENT;
}

/**
 * The screen point in `view` where „Pozycja” reads node `(hx, hy)`, found by stepping the pointer by the
 * nodes still missing; null when the node is not under the view.
 */
export async function pointOfNode(page, view, node) {
  const scale = await zoomScale(page);
  let x = view.x + view.width / 2;
  let y = view.y + view.height / 2;
  for (let step = 0; step < NODE_SEARCH_STEPS; step++) {
    const at = await positionAt(page, x, y);
    if (typeof at === 'string') return null;
    if (at.hx === node.hx && at.hy === node.hy) return { x, y };
    x += (node.hx - at.hx) * NODE_STEP_PX.x * scale;
    y += (node.hy - at.hy) * NODE_STEP_PX.y * scale;
    if (x < view.x || x > view.x + view.width || y < view.y || y > view.y + view.height) return null;
  }
  return null;
}

/**
 * How many pixels within `radius` of `point` turned to the gold or parchment of a rule's mark between
 * the screenshots `before` and `after` of `clip`, decoded in the page.
 */
export function markPixelsNear(page, before, after, clip, point, radius) {
  return page.evaluate(
    async ({ images, centre, radius }) => {
      const read = async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [was, now] = await Promise.all(images.map(read));
      // The marks' gold and parchment, against which the ground and water stay far darker.
      const marked = (data, at) => data[at] > 200 && data[at + 1] > 190 && data[at + 2] > 120;
      let count = 0;
      for (let y = Math.max(0, centre.y - radius); y < Math.min(now.height, centre.y + radius); y++) {
        for (let x = Math.max(0, centre.x - radius); x < Math.min(now.width, centre.x + radius); x++) {
          const at = (y * now.width + x) * 4;
          if (marked(now.data, at) && !marked(was.data, at)) count++;
        }
      }
      return count;
    },
    {
      images: [before.toString('base64'), after.toString('base64')],
      centre: { x: Math.round(point.x - clip.x), y: Math.round(point.y - clip.y) },
      radius,
    },
  );
}

/** A PNG of `width` x `height` px in one opaque colour, built byte by byte (RFC 2083). */
export function plainPng(width, height, [red, green, blue]) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8 bits a channel, colour type 2 (RGB), deflate, no filter method, no interlace.
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3)]);
  for (let x = 0; x < width; x++) row.set([red, green, blue], 1 + x * 3);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
