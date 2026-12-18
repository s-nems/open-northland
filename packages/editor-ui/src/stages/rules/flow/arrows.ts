import { FLOW_LINK_KINDS, type FlowLink, removableLink } from '@open-northland/editor/rules';
import { GLYPH } from '@open-northland/ui/icons';
import type { Rect } from '@open-northland/ui/layout/geometry';
import { element, setTip } from '@open-northland/ui/parts/dom';
import type { ArrowEnds } from './layout.js';
import type { DrawnLink } from './lighting.js';
import type { ArrowKind } from './link-glyph.js';
import type { PlanLink } from './plans/links.js';
import { curveShape, type LinkShape, type ShapedLink } from './shapes.js';

const ARROW_KINDS: readonly ArrowKind[] = [...FLOW_LINK_KINDS, 'plan'];

const SVG = 'http://www.w3.org/2000/svg';

/** Each layer's markers need ids of their own in the document. */
let layers = 0;

/** The key of a link of two rules, which outlives a flow derived anew. */
export const linkKey = (link: Pick<FlowLink, 'from' | 'to' | 'kind'>): string =>
  `${link.from} ${link.to} ${link.kind}`;

/** The arrows of the links in view: an SVG over the part of the grid shown, and the eye marks of
 *  `shown` links, which carry a tip. Where `selectable`, an arrow whose lines may be taken out has a
 *  wider hit stroke that selects it. */
export interface ArrowLayer {
  readonly svg: SVGSVGElement;
  readonly marks: HTMLElement;
  /** Draw `links` among the cards and `plans` into the plan band over `area` of the grid. */
  draw(
    links: readonly ShapedLink[],
    plans: readonly { readonly link: PlanLink; readonly ends: ArrowEnds }[],
    area: Rect,
    selectable: boolean,
  ): void;
  /** Light `lit` and dim the rest; null lights none and dims none. */
  light(lit: ReadonlySet<DrawnLink> | null): void;
  /** The selectable link whose hit stroke holds `node`. */
  pick(node: Element): FlowLink | null;
  /** Mark the arrow of the link keyed `key` (`linkKey`) as selected, or none. */
  select(key: string | null): void;
  /** The shape of the selectable arrow of the link keyed `key`; null while none is drawn. */
  shape(key: string): LinkShape | null;
}

export function createArrowLayer(shownTip: string): ArrowLayer {
  layers += 1;
  const ids = `editor-flow-${layers}`;
  const svg = document.createElementNS(SVG, 'svg');
  svg.classList.add('editor-flow__arrows');
  svg.setAttribute('aria-hidden', 'true');
  const defs = ARROW_KINDS.map(
    (kind) =>
      `<marker id="${ids}-${kind}" class="editor-flow__arrowhead" data-kind="${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">${
        kind === 'off'
          ? '<path d="M8 0v10" />'
          : kind === 'runs'
            ? '<path d="M0 0L5 5L0 10zM5 0L10 5L5 10z" />'
            : '<path d="M0 0L10 5L0 10z" />'
      }</marker>`,
  ).join('');
  const marks = element('div', 'editor-flow__marks');
  let drawn: { readonly link: DrawnLink; readonly path: Element; readonly mark: HTMLElement | null }[] = [];
  let lit: ReadonlySet<DrawnLink> | null = null;
  let selected: string | null = null;
  /** The selectable links drawn, by their hit strokes' `data-hit`. */
  let hits: readonly FlowLink[] = [];
  let selectedLink: FlowLink | undefined;
  let shapes = new Map<string, LinkShape>();
  const markerOf = (kind: ArrowKind): string => `url(#${ids}-${kind})`;
  const paint = (): void => {
    for (const { link, path, mark } of drawn) {
      const on = lit?.has(link) === true;
      path.classList.toggle('is-lit', on);
      mark?.classList.toggle('is-lit', on);
      path.classList.toggle('is-selected', link === selectedLink);
    }
  };

  return {
    svg,
    marks,
    draw(links, plans, area, selectable) {
      svg.setAttribute('viewBox', `${area.x} ${area.y} ${area.w} ${area.h}`);
      svg.style.left = `${area.x}px`;
      svg.style.top = `${area.y}px`;
      svg.style.width = `${area.w}px`;
      svg.style.height = `${area.h}px`;
      const placed: {
        readonly link: DrawnLink;
        readonly kind: ArrowKind;
        readonly shape: LinkShape;
        readonly arc: boolean;
      }[] = [
        ...links.map(({ link, shape, arc }) => ({ link, kind: link.kind, shape, arc })),
        ...plans.map(({ link, ends }) => ({
          link,
          kind: 'plan' as const,
          shape: curveShape(ends),
          arc: false,
        })),
      ];
      const removable = selectable ? links.filter(({ link }) => removableLink(link)) : [];
      hits = removable.map(({ link }) => link);
      selectedLink = hits.find((link) => linkKey(link) === selected);
      shapes = new Map(removable.map(({ link, shape }) => [linkKey(link), shape]));
      svg.innerHTML = `<defs>${defs}</defs>${placed
        .map(
          ({ kind, shape, arc }) =>
            `<path class="editor-flow__arrow" data-kind="${kind}"${arc ? ' data-route="arc"' : ''} d="${shape.path}" marker-end="${markerOf(kind)}" />`,
        )
        .join('')}${removable
        .map(({ shape }, at) => `<path class="editor-flow__hit" data-hit="${at}" d="${shape.path}" />`)
        .join('')}`;
      const nodes = svg.querySelectorAll('.editor-flow__arrow');
      marks.replaceChildren();
      drawn = placed.map(({ link, kind, shape }, at) => {
        const path = nodes[at];
        if (path === undefined) throw new Error('flow: an arrow went undrawn');
        if (kind !== 'shown') return { link, path, mark: null };
        const mark = element('span', 'editor-flow__eye', GLYPH.eye);
        setTip(mark, shownTip);
        mark.style.left = `${shape.middle.x}px`;
        mark.style.top = `${shape.middle.y}px`;
        marks.append(mark);
        return { link, path, mark };
      });
      paint();
    },
    light(next) {
      lit = next;
      paint();
    },
    pick(node) {
      const at = node.closest<SVGElement>('.editor-flow__hit')?.dataset.hit;
      return at === undefined ? null : (hits[Number(at)] ?? null);
    },
    select(key) {
      selected = key;
      selectedLink = hits.find((link) => linkKey(link) === key);
      paint();
    },
    shape: (key) => shapes.get(key) ?? null,
  };
}
