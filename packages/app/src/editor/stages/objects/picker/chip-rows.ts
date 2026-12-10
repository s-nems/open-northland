/** The row lengths a narrow panel holds, the first that fills every row winning. */
const ROW_LENGTHS = [4, 3] as const;
/** The rows tried with chips of equal width once one row of chips each as wide as its word overflows. */
const EQUAL_ROWS = 2;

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
 * the panel's width changes until `signal` ends.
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
  const fit = (): void => {
    const chips = shown();
    // A hidden row has no width to measure; it is laid again once it shows.
    if (row.clientWidth === 0 || chips.length === 0) return;
    // Each try lays the words on one line, where a word too long for its chip reaches past its room.
    row.style.setProperty('--editor-chip-wrap', 'nowrap');
    layNatural(row, chips);
    const natural = row.scrollWidth <= row.clientWidth;
    if (!natural) {
      layColumns(row, chips, Math.ceil(chips.length / EQUAL_ROWS));
      if (!fits(chips)) layColumns(row, chips, narrow(chips.length));
    }
    row.style.removeProperty('--editor-chip-wrap');
  };
  const observer = new ResizeObserver(fit);
  observer.observe(row);
  // The words are measured again in the interface's own font once it has loaded.
  void document.fonts.ready.then(fit);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return {
    lay() {
      const chips = shown();
      layColumns(row, chips, narrow(chips.length));
      fit();
    },
  };
}
