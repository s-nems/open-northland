/** The row lengths a narrow panel holds, the first that fills every row winning. */
const ROW_LENGTHS = [4, 3] as const;
/** The rows tried with chips of equal width once one row of chips each as wide as its word overflows. */
const EQUAL_ROWS = 2;
/** The layouts kept before the oldest is let go: as many as a session's widths and pressed chips give. */
const KEPT_LAYOUTS = 32;

/** How a row lays its chips: one row each as wide as its word, or rows of this many equal chips. */
type ChipLayout = 'natural' | number;

/** Lay the `chips` in rows of `columns` on a grid whose every row but the last is full: rows of equal
 *  cells, and a last row of fewer chips sharing the row's width. */
function layColumns(row: HTMLElement, chips: readonly HTMLElement[], columns: number): void {
  const last = chips.length % columns;
  // Tracks both rows divide: a chip of a full row spans `last` of them, one of the last row `columns`.
  const tracks = last === 0 ? columns : columns * last;
  row.style.setProperty('--editor-chip-tracks', String(tracks));
  row.removeAttribute('data-natural');
  const firstOfLast = chips.length - last;
  for (const [at, chip] of chips.entries())
    chip.style.setProperty(
      '--editor-chip-span',
      String(tracks / (at >= firstOfLast && last > 0 ? last : columns)),
    );
}

/** Lay the `chips` on one row, each as wide as its word and the room left shared. */
function layNatural(row: HTMLElement, chips: readonly HTMLElement[]): void {
  row.style.setProperty('--editor-chip-tracks', String(chips.length));
  row.setAttribute('data-natural', '');
  for (const chip of chips) chip.style.setProperty('--editor-chip-span', '1');
}

/** A row of chips that lays itself out again: after its chips changed, `lay` lays them. */
export interface ChipRows {
  lay(): void;
}

/**
 * Lay the shown chips of `row` on as few rows as show every chip's word on one line: one row, each chip
 * as wide as its word, else two rows of equal chips, else rows of the narrow panel's length, laid again as
 * the panel's width changes until `signal` ends. A layout is kept by the row's width and its chips'
 * words and pressed states, once the fonts have loaded, so chips laid out alike before are laid
 * without measuring the page.
 */
export function layChipRows(row: HTMLElement, signal: AbortSignal): ChipRows {
  row.classList.add('editor-objects__chip-rows');
  const words = document.createRange();
  const shown = (): HTMLElement[] =>
    [...row.children].filter((chip): chip is HTMLElement => chip instanceof HTMLElement && !chip.hidden);
  /** Whether every chip's word, on one line, takes no more than the chip's room inside its padding. */
  const fits = (chips: readonly HTMLElement[]): boolean =>
    chips.every((chip) => {
      const style = getComputedStyle(chip);
      const edges = ['borderLeftWidth', 'paddingLeft', 'paddingRight', 'borderRightWidth'] as const;
      const room = edges.reduce(
        (left, edge) => left - parseFloat(style[edge]),
        chip.getBoundingClientRect().width,
      );
      words.selectNodeContents(chip);
      return words.getBoundingClientRect().width <= room;
    });
  const narrow = (count: number): number =>
    ROW_LENGTHS.find((length) => count % length === 0) ?? ROW_LENGTHS[0];
  /** Lays `chips` as they fit, measuring the page; null for a hidden row, which has no width to measure
   *  and is laid again once it shows. */
  const measure = (chips: readonly HTMLElement[]): ChipLayout | null => {
    if (row.clientWidth === 0) return null;
    // Each try lays the words on one line, where a word too long for its chip reaches past its room.
    row.style.setProperty('--editor-chip-wrap', 'nowrap');
    layNatural(row, chips);
    let layout: ChipLayout = 'natural';
    if (row.scrollWidth > row.clientWidth) {
      layout = Math.ceil(chips.length / EQUAL_ROWS);
      layColumns(row, chips, layout);
      if (!fits(chips)) {
        layout = narrow(chips.length);
        layColumns(row, chips, layout);
      }
    }
    row.style.removeProperty('--editor-chip-wrap');
    return layout;
  };
  /** The row's width at its last layout the observer reported; null before the first. */
  let width: number | null = null;
  const layouts = new Map<string, ChipLayout>();
  const fit = (): void => {
    const chips = shown();
    if (chips.length === 0) return;
    // A font still loading lays the words out at other widths once it lands.
    if (width === null || document.fonts.status !== 'loaded') {
      layouts.clear();
      measure(chips);
      return;
    }
    // A pressed chip's word is bolder, so it lays out apart.
    const key = [
      width,
      ...chips.map((chip) => `${chip.getAttribute('aria-pressed')}:${chip.textContent}`),
    ].join('\n');
    const known = layouts.get(key);
    if (known === 'natural') layNatural(row, chips);
    else if (known !== undefined) layColumns(row, chips, known);
    else {
      const layout = measure(chips);
      if (layout === null) return;
      if (layouts.size >= KEPT_LAYOUTS) layouts.clear();
      layouts.set(key, layout);
    }
  };
  const observer = new ResizeObserver((entries) => {
    width = entries.at(-1)?.contentRect.width ?? width;
    fit();
  });
  observer.observe(row);
  // The words are measured again in the interface's own font once it has loaded.
  void document.fonts.ready.then(() => {
    layouts.clear();
    fit();
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return {
    lay() {
      const chips = shown();
      layColumns(row, chips, narrow(chips.length));
      fit();
    },
  };
}
