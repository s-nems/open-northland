/** A control's place on the screen, as `getBoundingClientRect` gives it. */
export type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

const DIRECTIONS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
/** A control off to the side counts as this much farther than one straight ahead. */
const SIDEWAYS_COST = 3;

const middleX = (box: Box): number => (box.left + box.right) / 2;
const middleY = (box: Box): number => (box.top + box.bottom) / 2;

/** How far `box` lies past the edge of `from` that `step` points at; negative while the two overlap there. */
function gapTo(box: Box, from: Box, step: { readonly x: number; readonly y: number }): number {
  if (step.x !== 0) return step.x > 0 ? box.left - from.right : from.left - box.right;
  return step.y > 0 ? box.top - from.bottom : from.top - box.bottom;
}

/** The nearest of `boxes` an arrow `key` leads to from `from`; null when nothing lies that way. */
export function nextBox(boxes: readonly Box[], from: Box, key: string): number | null {
  const step = DIRECTIONS[key];
  if (step === undefined) return null;
  let best: { readonly index: number; readonly cost: number } | null = null;
  for (const [index, box] of boxes.entries()) {
    // One px for boxes whose shared edge rounds apart.
    if (gapTo(box, from, step) < -1) continue;
    const dx = middleX(box) - middleX(from);
    const dy = middleY(box) - middleY(from);
    const ahead = dx * step.x + dy * step.y;
    const sharesLane =
      step.x === 0
        ? box.left < from.right && box.right > from.left
        : box.top < from.bottom && box.bottom > from.top;
    const aside = sharesLane ? 0 : Math.abs(step.x === 0 ? dx : dy);
    // More to the side than ahead is another direction.
    if (aside > ahead) continue;
    const cost = ahead + SIDEWAYS_COST * aside;
    if (best === null || cost < best.cost) best = { index, cost };
  }
  return best?.index ?? null;
}

/** Moves the focus over the controls of `screen` by an arrow key, entering at the first one; false for
 *  another key. */
export function walkByArrow(screen: HTMLElement, key: string): boolean {
  if (DIRECTIONS[key] === undefined) return false;
  const controls = [...screen.querySelectorAll<HTMLElement>('button:enabled, a[href]')].filter(
    (control) => control.getClientRects().length > 0,
  );
  const focused = controls.find((control) => control === document.activeElement);
  if (focused === undefined) {
    controls[0]?.focus();
    return true;
  }
  const next = nextBox(
    controls.map((control) => control.getBoundingClientRect()),
    focused.getBoundingClientRect(),
    key,
  );
  if (next !== null) controls[next]?.focus();
  return true;
}
