import { button, element, setAttribute } from './dom.js';

/** One word tab of a strip (`.on-tab`), with an optional count badge after its words. */
export interface TextTab {
  readonly button: HTMLButtonElement;
  readonly count: HTMLElement;
}

/** The strip of word tabs that sits on a parchment's top edge (`.on-tabs`). */
export function textTabStrip(): HTMLElement {
  const strip = element('div', 'on-tabs');
  strip.setAttribute('role', 'tablist');
  return strip;
}

export function textTab(caption: string): TextTab {
  const control = button('on-tab', `<span></span><span class="on-tab__count"></span>`);
  control.setAttribute('role', 'tab');
  control.setAttribute('aria-selected', 'false');
  const [label, count] = control.querySelectorAll('span');
  if (label === undefined || count === undefined) throw new Error('text tab markup');
  label.textContent = caption;
  return { button: control, count };
}

/** Light `tab` as the strip's chosen one, or put it out. */
export function selectTextTab(tab: TextTab, selected: boolean): void {
  setAttribute(tab.button, 'aria-selected', String(selected));
}
