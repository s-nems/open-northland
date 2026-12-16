import { FLOW_LINK_KINDS } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import type { Rect } from '@open-northland/ui/layout/geometry';
import { type ArrowEnds, cardRect, type FlowGrid, type ScrollBox } from './layout.js';
import type { DrawnLink } from './lighting.js';
import type { ArrowKind } from './link-glyph.js';
import type { PlanLink } from './plans/links.js';
import type { ShapedLink } from './shapes.js';
import { curvePath } from './shapes.js';

/** Editor design values of the overview's strokes, in design px on screen at every zoom. */
const LINE_WIDTH = 1;
const LIT_LINE_WIDTH = 1.8;
const RING_WIDTH = 1;
/** How far a ring stands off its bar. */
const RING_OFF = 1.5;
/** The least gap a bar leaves under it, so bars far out stay apart. */
const BAR_GAP = 1;
/** The dash of a kind's line, as its arrow's in `flow.css`, in design px on screen. */
const DASHES: Readonly<Partial<Record<ArrowKind, readonly number[]>>> = {
  waits: [4, 3],
  tribute: [1, 3],
  plan: [1, 2],
};

/** How each bar and line of the overview looks. */
export interface OverviewLook {
  fill(id: RuleId): string;
  /** 1 for a bar shown whole, less for one dimmed. */
  alpha(id: RuleId): number;
  /** The colour of the ring round a bar, null for none. */
  ring(id: RuleId): string | null;
  /** The opacity of a line that is not lit, and the lines lit, null while none is. */
  readonly lineAlpha: number;
  readonly lit: ReadonlySet<DrawnLink> | null;
}

/** The plan band as the overview draws it: a bar per seat, and the lines into its rows in view. */
export interface OverviewPlans {
  readonly bars: readonly { readonly rect: Rect; readonly fill: string; readonly alpha: number }[];
  readonly lines: readonly { readonly link: PlanLink; readonly ends: ArrowEnds }[];
}

/** What the overview's look reads of the view. */
export interface LookState {
  readonly tone: (property: string) => string;
  /** The bar of rule `id`, its first seat's colour. */
  readonly fill: (id: RuleId) => string;
  /** A rule the search or the place leaves out, or the game skips. */
  readonly faded: (id: RuleId) => boolean;
  readonly lit: () => { readonly rules: ReadonlySet<RuleId>; readonly links: ReadonlySet<DrawnLink> } | null;
  readonly found: () => RuleId | null;
  readonly open: () => RuleId | null;
  readonly dense: () => boolean;
}

/** Editor design values: the opacity of a faint and a full overview line, and of a dimmed bar. */
const FAINT_LINE = 0.22;
const FULL_LINE = 0.7;
export const DIM_BAR = 0.25;

/** The look of the overview: a bar dims while the search leaves it out or a hover lights others; the
 *  lines are faint while a hover lights some or the flow is dense. */
export function overviewLook(state: LookState): OverviewLook {
  return {
    fill: state.fill,
    alpha: (id) => {
      const lit = state.lit();
      return state.faded(id) || (lit !== null && !lit.rules.has(id)) ? DIM_BAR : 1;
    },
    ring: (id) =>
      id === state.found()
        ? state.tone('--editor-flow-found')
        : id === state.open()
          ? state.tone('--editor-flow-open')
          : null,
    get lineAlpha() {
      return state.lit() !== null || state.dense() ? FAINT_LINE : FULL_LINE;
    },
    get lit() {
      return state.lit()?.links ?? null;
    },
  };
}

/** Tell `changed` each time the device px a CSS px holds change, as a move to another screen or the
 *  browser's zoom changes them; returns the way to stop. */
export function watchPixelRatio(changed: () => void): () => void {
  let query: MediaQueryList | null = null;
  const listen = (): void => {
    query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    query.addEventListener('change', moved, { once: true });
  };
  function moved(): void {
    listen();
    changed();
  }
  listen();
  return () => query?.removeEventListener('change', moved);
}

/** The overview: every bar and line in view drawn on one canvas that stands still under the scrolled
 *  grid, as many device px as the view shows. */
export interface OverviewLayer {
  readonly canvas: HTMLCanvasElement;
  /** Size the canvas to the view, `width` by `height` design px of `ratio` device px each; whether its
   *  size changed, which clears it. */
  resize(width: number, height: number, ratio: number): boolean;
  /** Draw what `box` shows of `grid`, the board drawn at `scale`. */
  draw(
    grid: FlowGrid,
    box: ScrollBox,
    rules: readonly RuleId[],
    links: readonly ShapedLink[],
    look: OverviewLook,
    plans: OverviewPlans,
    scale: number,
  ): void;
  clear(): void;
  /** The colour a custom property of the flow's stylesheet holds. */
  tone(property: string): string;
}

export function createOverviewLayer(): OverviewLayer {
  const canvas = document.createElement('canvas');
  canvas.className = 'editor-flow__overview';
  canvas.setAttribute('aria-hidden', 'true');
  // Asked for at the first draw, so a flow never seen at the overview makes no context.
  let made: CanvasRenderingContext2D | null | undefined;
  const contextOf = (): CanvasRenderingContext2D | null => {
    if (made === undefined) made = canvas.getContext('2d');
    return made;
  };
  let ratio = 1;
  /** The view's size and ratio the canvas was last sized to. */
  let sized = '';
  /** Colours read from the stylesheet once the canvas is in the document, by custom property. */
  const tones = new Map<string, string>();
  const tone = (property: string): string => {
    const known = tones.get(property);
    if (known !== undefined) return known;
    const read = getComputedStyle(canvas).getPropertyValue(property).trim();
    tones.set(property, read);
    return read;
  };
  const colourOf = (kind: ArrowKind): string => tone(`--editor-flow-${kind}`);
  /** Board px per design px on screen at the scale drawn last. */
  let unscale = 1;

  /** One path of the SVG paths `paths`, in the colour and dash of `kind`. */
  function stroke(context: CanvasRenderingContext2D, paths: readonly string[], kind: ArrowKind): void {
    if (paths.length === 0) return;
    context.strokeStyle = colourOf(kind);
    context.setLineDash((DASHES[kind] ?? []).map((length) => length * unscale));
    context.stroke(new Path2D(paths.join('')));
  }
  /** `lines` of `kind`, the lit ones over the rest, wider and whole. */
  function strokeLit(
    context: CanvasRenderingContext2D,
    lines: readonly { readonly link: DrawnLink; readonly path: string }[],
    kind: ArrowKind,
    look: OverviewLook,
  ): void {
    context.globalAlpha = look.lineAlpha;
    context.lineWidth = LINE_WIDTH * unscale;
    stroke(
      context,
      lines.flatMap(({ link, path }) => (look.lit?.has(link) === true ? [] : [path])),
      kind,
    );
    context.globalAlpha = 1;
    context.lineWidth = LIT_LINE_WIDTH * unscale;
    stroke(
      context,
      lines.flatMap(({ link, path }) => (look.lit?.has(link) === true ? [path] : [])),
      kind,
    );
  }

  return {
    canvas,
    resize(width, height, next) {
      const size = `${width} ${height} ${next}`;
      if (size === sized) return false;
      sized = size;
      ratio = next;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      return true;
    },
    draw(grid, box, rules, links, look, plans, scale) {
      const context = contextOf();
      if (context === null) return;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      const drawn = ratio * scale;
      context.setTransform(drawn, 0, 0, drawn, -box.left * drawn, -box.top * drawn);
      unscale = 1 / scale;
      const { cardHeight, rowGap } = grid.metrics;
      const barHeight = Math.min(cardHeight, cardHeight + rowGap - BAR_GAP * unscale);
      for (const kind of FLOW_LINK_KINDS) {
        const ofKind = links.flatMap(({ link, shape }) =>
          link.kind === kind ? [{ link, path: shape.path }] : [],
        );
        strokeLit(context, ofKind, kind, look);
      }
      strokeLit(
        context,
        plans.lines.map(({ link, ends }) => ({ link, path: curvePath(ends) })),
        'plan',
        look,
      );
      for (const bar of plans.bars) {
        context.globalAlpha = bar.alpha;
        context.fillStyle = bar.fill;
        context.fillRect(bar.rect.x, bar.rect.y, bar.rect.w, bar.rect.h);
      }
      context.setLineDash([]);
      context.lineWidth = RING_WIDTH * unscale;
      const ringOff = RING_OFF * unscale;
      for (const id of rules) {
        const place = grid.places.get(id);
        if (place === undefined) continue;
        const rect = cardRect(grid, place);
        context.globalAlpha = look.alpha(id);
        context.fillStyle = look.fill(id);
        context.fillRect(rect.x, rect.y, rect.w, barHeight);
        const ring = look.ring(id);
        if (ring === null) continue;
        context.globalAlpha = 1;
        context.strokeStyle = ring;
        context.strokeRect(rect.x - ringOff, rect.y - ringOff, rect.w + 2 * ringOff, barHeight + 2 * ringOff);
      }
      context.globalAlpha = 1;
    },
    tone,
    clear() {
      if (made === undefined || made === null) return;
      made.setTransform(1, 0, 0, 1, 0, 0);
      made.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
