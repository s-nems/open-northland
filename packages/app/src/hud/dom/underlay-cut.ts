import type { ClientRect } from './portrait-hole.js';

export function intersect(a: ClientRect, b: ClientRect): ClientRect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

const MASK_PROPERTIES = [
  'mask-image',
  'mask-size',
  'mask-position',
  'mask-repeat',
  'mask-clip',
  'mask-composite',
] as const;

/**
 * Cut `clips` (client px) out of `layer`, so the canvas the renderer paints under them shows through
 * it: every hole is one mask layer, their union subtracted from a whole layer, so holes may overlap.
 */
export function maskHoles(layer: HTMLElement, clips: readonly ClientRect[]): void {
  if (clips.length === 0) {
    for (const property of MASK_PROPERTIES) layer.style.removeProperty(property);
    return;
  }
  // The whole layer tiles past the box, so shadows and ornaments that hang over its edge stay.
  layer.style.setProperty('mask-clip', 'no-clip');
  layer.style.setProperty('mask-repeat', ['repeat', ...clips.map(() => 'no-repeat')].join(', '));
  layer.style.setProperty('mask-composite', ['subtract', ...clips.map(() => 'add')].join(', '));
  const origin = layer.getBoundingClientRect();
  // Client px per px of the layer's own box: the plane's scale, times the book's inside it.
  const k = layer.offsetWidth === 0 ? 1 : origin.width / layer.offsetWidth;
  const whole = 'linear-gradient(#000 0 0)';
  layer.style.setProperty('mask-image', [whole, ...clips.map(() => whole)].join(', '));
  layer.style.setProperty(
    'mask-size',
    ['100% 100%', ...clips.map((c) => `${c.width / k}px ${c.height / k}px`)].join(', '),
  );
  layer.style.setProperty(
    'mask-position',
    ['0 0', ...clips.map((c) => `${(c.left - origin.left) / k}px ${(c.top - origin.top) / k}px`)].join(', '),
  );
}

/** Each region's holes by the owner that cut them: several open owners can lie over one region. */
const regionCuts = new WeakMap<HTMLElement, Map<HTMLElement, readonly ClientRect[]>>();

function cutRegion(region: HTMLElement, owner: HTMLElement, clips: readonly ClientRect[]): void {
  const cuts = regionCuts.get(region) ?? new Map<HTMLElement, readonly ClientRect[]>();
  regionCuts.set(region, cuts);
  if (clips.length > 0) cuts.set(owner, clips);
  else cuts.delete(owner);
  maskHoles(region, [...cuts.values()].flat());
}

export interface UnderlayCut {
  /** Cut `clips` (client px) out of the regions under the owner; an empty list closes every hole. */
  cut(clips: readonly ClientRect[]): void;
  dispose(): void;
}

function zIndexOf(element: HTMLElement): number {
  const z = Number.parseInt(getComputedStyle(element).zIndex, 10);
  return Number.isNaN(z) ? 0 : z;
}

/** The regions of `owner`'s plane painted under it. */
function regionsUnder(owner: HTMLElement): HTMLElement[] {
  const plane = owner.parentElement;
  if (plane === null) return [];
  const ownerZ = zIndexOf(owner);
  const under: HTMLElement[] = [];
  let beforeOwner = true;
  for (const child of plane.children) {
    if (child === owner) {
      beforeOwner = false;
      continue;
    }
    if (!(child instanceof HTMLElement)) continue;
    const z = zIndexOf(child);
    if (z < ownerZ || (z === ownerZ && beforeOwner)) under.push(child);
  }
  return under;
}

/**
 * A hole in `owner` shows whatever lies under it, so a HUD region between the canvas and `owner`
 * (the goal slip under a panel) would show in the hole instead of the world. This cuts the owner's holes out
 * of those regions as well, again whenever a region of the plane appears, leaves or resizes. Reads the
 * layout on those changes only, never per frame; a region that moves without resizing keeps its cut.
 */
export function createUnderlayCut(owner: HTMLElement): UnderlayCut {
  let clips: readonly ClientRect[] = [];
  const masked = new Set<HTMLElement>();

  const apply = (): void => {
    const under = new Set(clips.length === 0 ? [] : regionsUnder(owner));
    for (const region of masked) {
      if (under.has(region)) continue;
      cutRegion(region, owner, []);
      masked.delete(region);
    }
    for (const region of under) {
      const box = region.getBoundingClientRect();
      const over = clips.filter((clip) => intersect(clip, box) !== null);
      if (over.length > 0) {
        cutRegion(region, owner, over);
        masked.add(region);
      } else if (masked.delete(region)) cutRegion(region, owner, []);
    }
  };

  const resizes = new ResizeObserver(apply);
  const observeRegions = (): void => {
    for (const child of owner.parentElement?.children ?? []) if (child !== owner) resizes.observe(child);
  };
  const arrivals = new MutationObserver(() => {
    observeRegions();
    apply();
  });

  return {
    cut(next): void {
      const opening = clips.length === 0 && next.length > 0;
      clips = next;
      if (next.length === 0) {
        resizes.disconnect();
        arrivals.disconnect();
      } else if (opening) {
        const plane = owner.parentElement;
        if (plane !== null) arrivals.observe(plane, { childList: true });
        observeRegions();
      }
      apply();
    },
    dispose(): void {
      resizes.disconnect();
      arrivals.disconnect();
      clips = [];
      apply();
    },
  };
}
