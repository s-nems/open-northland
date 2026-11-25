import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { type MousePart, mouseGlyph } from './glyphs.js';

/** One input of a hint: a mouse part drawn as a glyph, a key, or the joint between two inputs. */
type HintInput = { readonly mouse: MousePart } | { readonly key: string } | { readonly joint: '+' | '/' };

interface MouseHint {
  readonly inputs: readonly HintInput[];
  readonly does: string;
}

/** What the left button does now, first (UI.md "Mouse"), then the hints that hold whatever the stage:
 *  moving the view and zooming. No stage has a tool yet, so the left button does nothing. */
function hintsOf(words: EditorMessages['shell']['mouse']): readonly MouseHint[] {
  return [
    { inputs: [{ mouse: 'left' }], does: words.nothing },
    {
      inputs: [{ mouse: 'middle' }, { joint: '/' }, { key: words.space }, { joint: '+' }, { mouse: 'left' }],
      does: words.moves,
    },
    { inputs: [{ mouse: 'wheel' }], does: words.zooms },
  ];
}

function inputNode(input: HintInput, words: EditorMessages['shell']['mouse']): HTMLElement {
  if ('joint' in input) {
    const joint = element('span', 'editor-mouse__joint');
    write(joint, input.joint);
    return joint;
  }
  const key = element('kbd', 'on-key editor-mouse__key');
  if ('key' in input) {
    write(key, input.key);
    return key;
  }
  key.innerHTML = mouseGlyph(input.mouse);
  const name = element('span', 'on-sr');
  write(name, words[input.mouse]);
  key.append(name);
  return key;
}

/**
 * The status bar's line of what the mouse does now (UI.md "Mouse"). When the bar is narrow whole hints
 * leave from the right; a word is never cut.
 */
export function createMouseLine(words: EditorMessages['shell']['mouse']): {
  readonly element: HTMLElement;
  dispose(): void;
} {
  const line = element('p', 'editor-mouse');
  line.setAttribute('aria-live', 'polite');
  const hints = hintsOf(words).map((hint) => {
    const node = element('span', 'editor-mouse__hint');
    for (const input of hint.inputs) node.append(inputNode(input, words));
    const does = element('span', '');
    write(does, hint.does);
    node.append(does);
    line.append(node);
    return node;
  });
  const fit = (): void => {
    for (const hint of hints) hint.hidden = false;
    for (let index = hints.length - 1; index > 0 && line.scrollWidth > line.clientWidth; index--) {
      const hint = hints[index];
      if (hint !== undefined) hint.hidden = true;
    }
  };
  const observer = new ResizeObserver(fit);
  observer.observe(line);
  return { element: line, dispose: () => observer.disconnect() };
}
