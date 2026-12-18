const SVG_NS = 'http://www.w3.org/2000/svg';

export interface SvgPoint {
  readonly x: number;
  readonly y: number;
}

type Attributes = Readonly<Record<string, string | number>>;

export function shape(
  tag: string,
  attributes: Attributes = {},
  ...children: readonly SVGElement[]
): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
}

export function text(
  at: SvgPoint,
  content: string,
  className = '',
  anchor: 'start' | 'middle' | 'end' = 'start',
): SVGElement {
  const node = shape('text', { x: at.x, y: at.y, 'text-anchor': anchor, class: className });
  node.textContent = content;
  return node;
}

export function line(from: SvgPoint, to: SvgPoint, className: string): SVGElement {
  return shape('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: className });
}

export function dot(at: SvgPoint, radius: number, className: string): SVGElement {
  return shape('circle', { cx: at.x, cy: at.y, r: radius, class: className });
}

export function outline(
  points: readonly SvgPoint[],
  at: SvgPoint,
  scale: number,
  className: string,
): SVGElement {
  const list = points.map((p) => `${at.x + p.x * scale},${at.y + p.y * scale}`).join(' ');
  return shape('polygon', { points: list, class: className });
}
