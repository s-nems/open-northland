// What every stage's part of the editor pass does alike: wait for the page to agree, make a step,
// undo and redo it, and keep the keyboard off the page body.

/** Appended to a name or text the pass writes. */
export const CHANGED_SUFFIX = ' (sprawdzenie)';
/** Frames for the view to draw what a choice moved or marked. */
export const SETTLE_FRAMES = 4;
/** The pass reads the interface in Polish whatever language the machine runs in. */
export const PASS_LOCALE = 'pl-PL';
/** One step of a page waits this long for what it expects. */
export const STEP_TIMEOUT_MS = 30_000;
/** How many moves a drag of the pointer takes. */
export const DRAG_STEPS = 6;

/** Resolves once the editor drew everything it was told. */
export const idle = (page) => page.evaluate(() => window.__opennorthlandEditor.idle());

/** The next undo and redo steps: their stage and the key of their name. */
const historySteps = () => {
  const { history } = window.__opennorthlandEditor;
  const read = (step) => (step === null ? null : { stage: step.stage, key: step.name.key });
  return { undo: read(history.nextUndo), redo: read(history.nextRedo) };
};

/** Resolves true once `check(arg)` holds in the page, false when it does not within the step's time. */
export const holdsSoon = (page, check, arg) =>
  page.waitForFunction(check, arg).then(
    () => true,
    () => false,
  );

/** Undo then redo the step just made on `stage`; `holds(arg)` answers whether the map holds the change
 *  as `arg.want` says. */
export async function undoRedo({ page, result, fail }, what, stage, holds, arg) {
  const made = await page.evaluate(historySteps);
  result.steps.push(made.undo?.key ?? null);
  if (made.undo?.stage !== stage || made.redo !== null) fail(`${what}: no step of ${stage} to undo`);
  for (const [keys, want, done] of [
    ['Control+z', false, 'undone'],
    ['Control+Shift+z', true, 'redone'],
  ]) {
    await page.keyboard.press(keys);
    if (!(await holdsSoon(page, holds, { ...arg, want }))) fail(`${what}: not ${done}`);
    await keyboardStays(page, fail, `${what} ${done}`);
  }
}

/** UI.md: the keyboard never drops to the page's body after an edit or a step. */
export async function keyboardStays(page, fail, after) {
  if (await page.evaluate(() => document.activeElement === document.body))
    fail(`${after}: the keyboard fell to the page body`);
}
