import type { LinkKind } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { type FlowGrid, placeAt } from '../layout.js';
import type { ViewPoint } from '../view.js';

const SVG = 'http://www.w3.org/2000/svg';
/** Design px the rubber band's box reaches past its ends, so its head and stroke are not cut. */
const BAND_PAD = 12;

/** Each band's arrowhead needs an id of its own in the document. */
let bands = 0;

/** The dashed arrow a link being drawn or moved shows on the grid, coloured by its kind. */
export interface RubberBand {
  readonly element: SVGSVGElement;
  /** An arrow from `a` to `b` of the grid, of `kind`, or uncoloured for null. */
  draw(a: ViewPoint, b: ViewPoint, kind: LinkKind | null): void;
}

export function createRubberBand(): RubberBand {
  bands += 1;
  const head = `editor-flow-band-${bands}`;
  const band = document.createElementNS(SVG, 'svg');
  band.classList.add('editor-flow__band');
  band.setAttribute('aria-hidden', 'true');
  band.innerHTML = `<defs><marker id="${head}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" /></marker></defs><path class="editor-flow__band-line" marker-end="url(#${head})" />`;
  const line = band.querySelector('path.editor-flow__band-line');
  return {
    element: band,
    draw(a, b, kind) {
      const left = Math.min(a.x, b.x) - BAND_PAD;
      const top = Math.min(a.y, b.y) - BAND_PAD;
      const width = Math.abs(a.x - b.x) + 2 * BAND_PAD;
      const height = Math.abs(a.y - b.y) + 2 * BAND_PAD;
      band.setAttribute('viewBox', `${left} ${top} ${width} ${height}`);
      band.style.left = `${left}px`;
      band.style.top = `${top}px`;
      band.style.width = `${width}px`;
      band.style.height = `${height}px`;
      line?.setAttribute('d', `M${a.x} ${a.y}L${b.x} ${b.y}`);
      if (kind === null) delete band.dataset.kind;
      else band.dataset.kind = kind;
    },
  };
}

/** The rule whose card stands at `at` of `grid`, else null. */
export function ruleUnder(grid: FlowGrid | null, at: ViewPoint): RuleId | null {
  const place = grid === null ? null : placeAt(grid, at.x, at.y);
  return (place === null ? undefined : grid?.columns[place.column]?.rules[place.row]) ?? null;
}
