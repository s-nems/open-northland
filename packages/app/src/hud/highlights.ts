import type { HighlightTarget } from '@open-northland/sim';
import { HUD_DOM_Z } from '@open-northland/ui/root';

/** The class that makes a marked control pulse (foundation.css); it shows wherever the control does. */
const HIGHLIGHTED_CLASS = 'on-highlighted';
const BUBBLE_CLASS = 'on-highlight-bubble';
/** A bubble whose control is not on screen: unseen, but laid out, so it can be measured. */
const BUBBLE_AWAY_CLASS = 'on-highlight-bubble--away';
/** Design px between a control and its bubble. */
const BUBBLE_GAP_PX = 10;
/** On the DOM HUD's plane, laid after it so a bubble covers its panels, and under the orders ring, so
 *  an opened ring is never hidden behind the bubble of the medallion that opened it. */
const BUBBLE_Z = HUD_DOM_Z;

export interface ShownHighlight {
  readonly target: HighlightTarget;
  /** The bubble beside the control; null for none. */
  readonly text: string | null;
}

/** Where a HUD part marks the controls a map script may highlight. */
export interface HudControls {
  /** `element` stands for `target` until the answer is called. Several elements may stand for one
   *  target, as a building's card in each nation's catalogue does. */
  mark(target: HighlightTarget, element: HTMLElement): () => void;
}

/** A box on the page in CSS px, as `getBoundingClientRect` gives one. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly bottom: number;
}

export interface HighlightOverlay extends HudControls {
  /** The highlights the local seat sees, in the order they were set. */
  show(highlights: readonly ShownHighlight[]): void;
  /** Once a frame, after the HUD's paint: a bubble follows its control while that control is on screen,
   *  and hides while it is closed, scrolled away or covered. A people highlight's bubble stands over
   *  `peopleBox` of its target, and hides where that is null. */
  frame(peopleBox: (target: Extract<HighlightTarget, { kind: 'people' }>) => ScreenBox | null): void;
  dispose(): void;
}

export interface HighlightOverlayDeps {
  /** The HUD's scale, which the bubble's text follows. */
  readonly scale: () => number;
  /** Whether a camera drag is under way: it takes every element out of hit-testing, so a control's
   *  bubble keeps where it stood until the drag ends. */
  readonly dragScrolling: () => boolean;
}

interface Bubble {
  readonly element: HTMLElement;
  /** The HUD scale its text was last sized for. */
  scale: number;
  /** The placement last written, or null while it stands away. */
  placed: Placement | null;
}

interface Placement {
  readonly left: number;
  readonly top: number;
  readonly side: 'above' | 'below';
}

/** Control names hold no colon, so a building's or a group's key never meets one. */
function keyOf(target: HighlightTarget): string {
  switch (target.kind) {
    case 'control':
      return target.control;
    case 'building':
      return `building:${target.houseType}`;
    case 'people':
      return `people:${target.humanId}`;
  }
}

/**
 * The script highlights on the HUD. A marked control carries the pulse class while it is highlighted,
 * so it pulses exactly while it is drawn; the bubbles stand on a layer of their own over the HUD's panels
 * and under the orders ring, placed each frame for the few highlights that have text.
 */
export function createHighlightOverlay(deps: HighlightOverlayDeps): HighlightOverlay {
  const marked = new Map<string, Set<HTMLElement>>();
  /** The shown highlights by key. */
  let shown = new Map<string, ShownHighlight>();
  const bubbles = new Map<string, Bubble>();
  /** Made with the first bubble, so a game without one adds nothing to the page. */
  let layer: HTMLElement | null = null;
  const layerOf = (): HTMLElement => {
    if (layer === null) {
      layer = document.createElement('div');
      layer.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:${BUBBLE_Z}`;
      document.body.append(layer);
    }
    return layer;
  };

  const bubbleFor = (key: string, text: string): Bubble => {
    let bubble = bubbles.get(key);
    if (bubble === undefined) {
      const element = document.createElement('div');
      element.className = `${BUBBLE_CLASS} ${BUBBLE_AWAY_CLASS}`;
      layerOf().append(element);
      bubble = { element, scale: Number.NaN, placed: null };
      bubbles.set(key, bubble);
    }
    if (bubble.element.textContent !== text) bubble.element.textContent = text;
    return bubble;
  };

  /** The first element of `key` the player can see: drawn, and not scrolled away or covered at its
   *  centre. */
  const seen = (key: string): ScreenBox | null => {
    for (const element of marked.get(key) ?? []) {
      if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true })) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (hit !== null && element.contains(hit)) return rect;
    }
    return null;
  };

  /** Above the control, or below it where the top of the screen would cut the bubble. Measured on
   *  every frame, so a late font or a new text never leaves it off centre; an away bubble keeps its
   *  box, so it measures before it shows. */
  const placementOf = (element: HTMLElement, rect: ScreenBox, scale: number): Placement => {
    const gap = BUBBLE_GAP_PX * scale;
    const above = rect.top - gap - element.offsetHeight;
    const centred = rect.left + rect.width / 2 - element.offsetWidth / 2;
    return {
      left: Math.round(Math.max(0, Math.min(window.innerWidth - element.offsetWidth, centred))),
      top: Math.round(above >= 0 ? above : rect.bottom + gap),
      side: above >= 0 ? 'above' : 'below',
    };
  };

  const write = (bubble: Bubble, next: Placement | null): void => {
    const { placed, element } = bubble;
    if (next === null) {
      if (placed !== null) element.classList.add(BUBBLE_AWAY_CLASS);
    } else if (
      placed === null ||
      placed.left !== next.left ||
      placed.top !== next.top ||
      placed.side !== next.side
    ) {
      element.classList.remove(BUBBLE_AWAY_CLASS);
      element.style.left = `${next.left}px`;
      element.style.top = `${next.top}px`;
      element.dataset.side = next.side;
    }
    bubble.placed = next;
  };

  const setMarked = (key: string, on: boolean): void => {
    for (const element of marked.get(key) ?? []) element.classList.toggle(HIGHLIGHTED_CLASS, on);
  };

  return {
    mark(target, element) {
      const key = keyOf(target);
      let elements = marked.get(key);
      if (elements === undefined) {
        elements = new Set();
        marked.set(key, elements);
      }
      elements.add(element);
      if (shown.has(key)) element.classList.add(HIGHLIGHTED_CLASS);
      return () => {
        elements.delete(element);
        element.classList.remove(HIGHLIGHTED_CLASS);
      };
    },
    show(highlights) {
      const next = new Map(highlights.map((each) => [keyOf(each.target), each] as const));
      for (const key of shown.keys()) if (!next.has(key)) setMarked(key, false);
      for (const key of next.keys()) if (!shown.has(key)) setMarked(key, true);
      shown = next;
      for (const [key, bubble] of bubbles) {
        const text = shown.get(key)?.text;
        if (text === undefined || text === null) {
          bubble.element.remove();
          bubbles.delete(key);
        }
      }
      for (const [key, { text }] of shown) if (text !== null) bubbleFor(key, text);
    },
    frame(peopleBox) {
      if (bubbles.size === 0) return;
      const scale = deps.scale();
      for (const bubble of bubbles.values()) {
        if (bubble.scale === scale) continue;
        bubble.scale = scale;
        bubble.element.style.fontSize = `calc(${scale} * var(--highlight-bubble-size))`;
      }
      // Every read before any write, so the frame forces one layout however many bubbles stand.
      const dragging = deps.dragScrolling();
      const placements = [...bubbles].map(([key, bubble]) => {
        const target = shown.get(key)?.target;
        // A drag pans the world under the HUD, whose controls stay where they were.
        if (dragging && target?.kind !== 'people') return { bubble, next: bubble.placed };
        const rect = target?.kind === 'people' ? peopleBox(target) : seen(key);
        return { bubble, next: rect === null ? null : placementOf(bubble.element, rect, scale) };
      });
      for (const { bubble, next } of placements) write(bubble, next);
    },
    dispose() {
      for (const key of shown.keys()) setMarked(key, false);
      marked.clear();
      bubbles.clear();
      layer?.remove();
      layer = null;
    },
  };
}
