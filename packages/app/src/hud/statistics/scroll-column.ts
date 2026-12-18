import { element } from '@open-northland/ui/parts/dom';

/** A tab's column of tables that scrolls as one. Its scrollbar stands out in the sheet's padding, so the
 *  tables keep the width of the chart and the head above them. */
export interface ScrollColumn {
  readonly element: HTMLElement;
  /** Measure the scrollbar's gutter again, after a resize. */
  fit(): void;
}

export function createScrollColumn(className: string): ScrollColumn {
  const column = element('div', `on-stats-scroll ${className}`);
  return {
    element: column,
    fit() {
      // The gutter is reserved whether the column scrolls or not, so the measure holds while it grows.
      const gutter = column.offsetWidth - column.clientWidth;
      column.style.marginRight = gutter > 0 ? `${-gutter}px` : '';
    },
  };
}
