import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { noteLine } from './note.js';
import './controls.css';

/** A „?” that explains what it stands beside, so a form reads as controls rather than as prose. */
export interface Explanation {
  /** The „?”: its tip is the explanation, and a press unfolds it. */
  readonly button: HTMLButtonElement;
  /** The unfolded explanation, for the line under what it explains. */
  readonly text: HTMLElement;
  /** Explain with `lines`, a paragraph each. */
  say(lines: readonly string[]): void;
}

let ids = 0;

/** An explanation folded away; `label` names its „?”, and `tip` stands on it in place of the lines. */
export function createExplanation(label: string, tip?: string): Explanation {
  ids += 1;
  const text = element('div', 'editor-explain');
  text.id = `editor-explain-${ids}`;
  setHidden(text, true);
  const toggle = button('editor-explain__toggle');
  write(toggle, '?');
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('aria-controls', text.id);
  let lines: readonly string[] = [];
  const paint = (): void => {
    const open = !text.hidden;
    setAttribute(toggle, 'aria-expanded', String(open));
    // Unfolded, the lines already stand beside the „?”.
    setTip(toggle, tip ?? (open ? '' : lines.join('\n')));
  };
  toggle.addEventListener('click', () => {
    setHidden(text, !text.hidden);
    paint();
  });
  paint();
  return {
    button: toggle,
    text,
    say(next) {
      if (next.length === lines.length && next.every((line, at) => line === lines[at])) return;
      lines = next;
      text.replaceChildren(...lines.map((line) => noteLine(line, 'editor-explain__line')));
      paint();
    },
  };
}
