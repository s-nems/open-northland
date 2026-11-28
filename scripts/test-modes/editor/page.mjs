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

/** Whether the element that holds the keyboard shows wholly inside the box of `selector`. */
export function focusInside(page, selector) {
  return page.evaluate((selector) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    const focused = document.activeElement?.getBoundingClientRect();
    if (box === undefined || focused === undefined) return false;
    return focused.top >= box.top && focused.bottom <= box.bottom;
  }, selector);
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
    // An odd row of the half-cell lattice stands half a node east of an even one.
    x += (node.hx - at.hx + ((node.hy & 1) - (at.hy & 1)) / 2) * NODE_STEP_PX.x * scale;
    y += (node.hy - at.hy) * NODE_STEP_PX.y * scale;
    if (x < view.x || x > view.x + view.width || y < view.y || y > view.y + view.height) return null;
  }
  return null;
}

/** The darkest a mark's gold or parchment gets, per channel: the ground and water stay far darker. */
const MARK_FLOOR = { red: 200, green: 190, blue: 120 };
/** How much a pixel may differ between two shots of an unchanged view and still count as still: the
 *  summed channel difference. */
const STILL_TOLERANCE = 24;
/** Red, green, blue and alpha bytes per pixel of `ImageData`. */
const RGBA_STRIDE = 4;

/**
 * How many pixels within `radius` of `point` turned to the gold or parchment of a rule's mark in the
 * screenshot `after` of `clip`. `befores` are two shots of the view before, a few frames apart: a pixel
 * that moved between them is animated, water or a creature, and does not count. Decoded in the page.
 */
export function markPixelsNear(page, befores, after, clip, point, radius) {
  return page.evaluate(
    async ({ images, centre, radius, floor, tolerance, stride }) => {
      const read = async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [first, second, now] = await Promise.all(images.map(read));
      const marked = (data, at) =>
        data[at] > floor.red && data[at + 1] > floor.green && data[at + 2] > floor.blue;
      const still = (at) =>
        Math.abs(first.data[at] - second.data[at]) +
          Math.abs(first.data[at + 1] - second.data[at + 1]) +
          Math.abs(first.data[at + 2] - second.data[at + 2]) <=
        tolerance;
      let count = 0;
      for (let y = Math.max(0, centre.y - radius); y < Math.min(now.height, centre.y + radius); y++) {
        for (let x = Math.max(0, centre.x - radius); x < Math.min(now.width, centre.x + radius); x++) {
          const at = (y * now.width + x) * stride;
          if (still(at) && marked(now.data, at) && !marked(first.data, at)) count++;
        }
      }
      return count;
    },
    {
      images: [...befores, after].map((shot) => shot.toString('base64')),
      centre: { x: Math.round(point.x - clip.x), y: Math.round(point.y - clip.y) },
      radius,
      floor: MARK_FLOOR,
      tolerance: STILL_TOLERANCE,
      stride: RGBA_STRIDE,
    },
  );
}

/** The PNG signature and the IHDR fields after the size (RFC 2083): 8 bits a channel, colour type 2
 *  (RGB), deflate, the one filter method, no interlace. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RGB_HEADER = [8, 2, 0, 0, 0];
const RGB_BYTES = 3;
const UINT32_BYTES = 4;
/** Each row of pixels starts with its filter type; 0 is none. */
const NO_FILTER = 0;

/** A PNG of `width` x `height` px in one opaque colour, built byte by byte. */
export function plainPng(width, height, colour) {
  const uint32 = (value) => {
    const bytes = Buffer.alloc(UINT32_BYTES);
    bytes.writeUInt32BE(value);
    return bytes;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
  };
  const header = Buffer.concat([uint32(width), uint32(height), Buffer.from(RGB_HEADER)]);
  const row = Buffer.alloc(1 + width * RGB_BYTES);
  row[0] = NO_FILTER;
  for (let x = 0; x < width; x++) row.set(colour, 1 + x * RGB_BYTES);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from(PNG_SIGNATURE),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
