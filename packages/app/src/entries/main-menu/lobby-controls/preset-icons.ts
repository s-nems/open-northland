const SVG_NS = 'http://www.w3.org/2000/svg';

/** The presets bar's icons on its 16-unit grid: the edit button's pencil, two sheets for Copy, a
 *  clipboard taking a sheet in for Paste, and the check a done copy or paste shows for a moment. */
const ICON_PATHS = {
  pencil: 'M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3',
  copy: 'M3 5.5h7v8H3z M6 5.5V2.5h7v8h-3',
  paste: 'M5.5 3H3.5v10.5h9V3h-2 M5.5 1.75h5v2.5h-5z M8 6.5v5 M6 9.5l2 2 2-2',
  done: 'M3 8.5l3.25 3.25L13 5',
} as const;

export type PresetIconName = keyof typeof ICON_PATHS;

/** A line icon of the presets bar, drawn with the bar's stroke. */
export function presetIcon(name: PresetIconName): SVGSVGElement {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  icon.append(path);
  return icon;
}
