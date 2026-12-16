/** The editor page as `npm run bench:editor` drives it: opening a map, arming a brush, and timing one
 *  input from its event to the frame after the editor settles. */

import { parseOpenTimeout, settleBreakdown, settleWindow } from './editor-plan.mjs';

const OPEN_TIMEOUT_MS = parseOpenTimeout(process.env.ON_BENCH_EDITOR_OPEN_TIMEOUT);
/** The longest a timed input may take to settle before the run gives up on it. */
const MOMENT_TIMEOUT_MS = 180000;
/** Keys a chord such as Ctrl+Z presses first, each in a task of its own before the key that acts. */
const MODIFIER_KEYS = ['Control', 'Shift', 'Alt', 'Meta'];

/**
 * Runs in the page before its scripts: keeps every long task (50 ms and over, the browser's threshold)
 * of the page thread from the navigation on, so an input's window can read the longest one inside it.
 */
export function recordLongTasks() {
  const tasks = [];
  window.__benchLongTasks = tasks;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) tasks.push({ start: entry.startTime, ms: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // A browser without the Long Tasks API reports no long task.
  }
}

/** The page thread's seconds so far of Chromium's performance metric `name`. */
async function threadSeconds(cdp, name) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((metric) => metric.name === name)?.value ?? 0;
}

/** The page thread's busy seconds so far, every task counted. */
export const taskSeconds = (cdp) => threadSeconds(cdp, 'TaskDuration');

/** The page thread's seconds so far running script. Unlike its busy time, it leaves out what a task
 *  waits on outside script, as the canvas read back for software compositing waits on the GPU. */
export const scriptSeconds = (cdp) => threadSeconds(cdp, 'ScriptDuration');

/**
 * The map editor's module at `path` under `packages/editor-ui/src`, as `npx tsc --build` compiles it,
 * imported here in Node: a build preview serves no source a page could import, so constants and pure
 * helpers come from here in both kinds of server.
 */
export function editorModule(path) {
  return import(`../../../packages/editor-ui/dist/${path}`);
}

let beforeNavigation = null;

/** Runs `hook` before each navigation {@link openEditor} makes, such as a profile collecting the
 *  workers the navigation ends; null removes it. */
export function onEditorNavigation(hook) {
  beforeNavigation = hook;
}

/** Opens the editor at `?search` on `origin` and waits until it shows the map; the page's ms from the
 *  navigation to the first frame the map's status bar stood in. */
export async function openEditor(page, origin, search) {
  await beforeNavigation?.();
  // A browser reached over CDP keeps the back/forward cache Playwright's own launch turns off, so every
  // map left would stay on the renderer heap until it thrashes. A replaced history entry cannot come back,
  // so its page is let go.
  const navigated = page.waitForEvent('framenavigated', {
    predicate: (frame) => frame === page.mainFrame(),
    timeout: OPEN_TIMEOUT_MS,
  });
  // After this evaluation returns, so the navigation does not destroy the context it answers from.
  await page.evaluate(
    (href) => setTimeout(() => location.replace(href)),
    new URL(`/?${search}`, origin).href,
  );
  await navigated;
  // A boolean, not the element: the handle Playwright keeps of an element result would hold the shell
  // of a map view a rebuild has replaced, and every object it draws, in the heap the bench reads.
  await page.waitForFunction(
    () => {
      const shown =
        document.querySelector('.boot-card') === null && document.querySelector('.editor-status') !== null;
      if (shown) window.__benchShownAt ??= performance.now();
      return shown;
    },
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  return page.evaluate(() => window.__benchShownAt);
}

/** Takes the keyboard from whatever control holds it, so the next key reaches the map and the shell. */
export function blur(page) {
  return page.evaluate(() => document.activeElement?.blur());
}

/** Arms the Terrain stage's tool by its key at `size` cells, the brush stepped down and up by its keys;
 *  the ground tool picks the sixth ground of the palette. The spacing of its stamps in vertices. */
export async function armBrush(page, { key, size }) {
  await page.keyboard.press(key);
  // The sixth ground of the palette, one the middle of a map seldom holds already.
  if (key === 'b') await page.locator('.editor-palette__groups .editor-swatch').nth(5).click();
  const { stampSpacing } = await editorModule('brush/path.js');
  const { steppedSize } = await editorModule('stages/terrain/options.js');
  const step = (at, direction) => steppedSize({ tool: 'ground', size: at }, direction).size;
  let steps = 0;
  for (let at = step(0, -1); at < size; at = step(at, 1)) steps++;
  await blur(page);
  await stepBrush(page, steps);
  return stampSpacing(size);
}

/** The most steps a brush or a road takes from its smallest size. */
const BRUSH_STEPS_MAX = 20;

/** Steps the armed brush or road down to its smallest size, then `steps` sizes up. */
export async function stepBrush(page, steps) {
  for (let press = 0; press < BRUSH_STEPS_MAX; press++) await page.keyboard.press('[');
  for (let press = 0; press < steps; press++) await page.keyboard.press(']');
}

/**
 * Arms a timed input: the next pointer press or key press on the page starts it, at the event's own time
 * stamp, a chord's modifiers passed over, and it ends at the frame after the editor settles as `until` says:
 * - `idle`: the editor's `idle()`, the view, the rebuilt world and the map's check caught up;
 * - `frame`: nothing more, the next frame after the input's handlers;
 * - `dialogs`: every editor dialog closed, as a fill written band by band closes its own, then idle;
 * - `rows`: idle, then the Check stage's list drawn;
 * - `saved`: the saver's status `saved` or `failed` after a save began;
 * - `scope`: the address named another sub-map or the main map, as a view of it is built, then idle.
 * Beside it, `drawnMs` is when the editor's `drawn()` resolved, the view caught up but for the rebuilt
 * world. {@link endMoment} reads it.
 */
export function armMoment(page, until) {
  return page.evaluate(
    ({ until, timeoutMs, modifiers }) => {
      const editor = window.__opennorthlandEditor;
      const frame = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => {
            // After the frame's render, which the task after the frame callbacks comes behind.
            const channel = new MessageChannel();
            channel.port1.onmessage = () => resolve();
            channel.port2.postMessage(0);
          }),
        );
      const frames = async (holds) => {
        const giveUp = performance.now() + timeoutMs;
        while (!holds()) {
          if (performance.now() > giveUp) throw new Error(`timed input: '${until}' did not hold`);
          await frame();
        }
      };
      const saved = () =>
        new Promise((resolve) => {
          let began = editor.saver.status === 'saving';
          const stop = editor.saver.listen(() => {
            const { status } = editor.saver;
            began ||= status === 'saving';
            if (began && (status === 'saved' || status === 'failed')) {
              stop();
              resolve(status);
            }
          });
        });
      const scopeOf = () => new URLSearchParams(window.location.search).get('submap');
      const armedScope = scopeOf();
      let started;
      const start = new Promise((resolve) => {
        started = resolve;
      });
      const options = { capture: true };
      const begin = (event) => {
        // Settling from a chord's modifier would wait on the editor before the key that acts arrived.
        if (event.type === 'keydown' && modifiers.includes(event.key)) return;
        window.removeEventListener('keydown', begin, options);
        window.removeEventListener('pointerdown', begin, options);
        started(event.timeStamp);
      };
      window.addEventListener('keydown', begin, options);
      window.addEventListener('pointerdown', begin, options);
      window.__benchMoment = start.then(async (startedAt) => {
        const outcome = until === 'saved' ? saved() : null;
        // The input's own handlers run after this capture listener, in the event's task.
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (until === 'dialogs') await frames(() => document.querySelector('.editor-dialog') === null);
        if (until === 'scope') await frames(() => scopeOf() !== armedScope);
        const settles = until !== 'frame' && until !== 'saved';
        const drawn = settles ? editor.drawn().then(() => performance.now() - startedAt) : null;
        if (settles) await editor.idle();
        if (until === 'rows')
          await frames(() => document.querySelector('.editor-check__list, .editor-check__clear') !== null);
        const status = outcome === null ? null : await outcome;
        await frame();
        const endedAt = performance.now();
        const longTasks = window.__benchLongTasks
          .filter((task) => task.start + task.ms > startedAt && task.start < endedAt)
          .map((task) => task.ms);
        return {
          ms: endedAt - startedAt,
          ...(drawn === null ? {} : { drawnMs: await drawn }),
          longTasks: longTasks.length,
          longestTaskMs: Math.max(0, ...longTasks),
          ...(status === null ? {} : { status }),
          settling: { from: startedAt, to: endedAt, records: editor.settleTimings() },
        };
      });
    },
    { until, timeoutMs: MOMENT_TIMEOUT_MS, modifiers: MODIFIER_KEYS },
  );
}

/** The armed input's numbers once it settled: its ms, its long tasks and the longest of them, and
 *  where its settling went ({@link settleBreakdown}) when a world was built or the map checked. */
export async function endMoment(page) {
  const { settling, ...sample } = await page.evaluate(() => window.__benchMoment);
  const settle = settleBreakdown(settleWindow(settling.records, settling.from, settling.to));
  return settle === null ? sample : { ...sample, settle };
}

/** Times `input` (an async function that presses or clicks) as {@link armMoment} says. */
export async function timeInput(page, until, input) {
  await armMoment(page, until);
  await input();
  return endMoment(page);
}
