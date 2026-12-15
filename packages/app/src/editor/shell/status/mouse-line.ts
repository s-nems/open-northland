import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { type MousePart, mouseGlyph } from '../glyphs.js';

/** One input of a hint: a mouse part drawn as a glyph, a key, or the joint between two inputs. */
type HintInput = { readonly mouse: MousePart } | { readonly key: string } | { readonly joint: '+' | '/' };

/** What a key or a button of a stage's tool does. */
export interface ToolHint {
  readonly inputs: readonly HintInput[];
  readonly does: string;
}

/** What a stage's tool does with the mouse and the keys, for the status bar. */
export interface ToolMouse {
  /** What the left button does. */
  readonly left: string;
  /** What the right button does, the opposite of the left's; absent where the tool has none. */
  readonly right?: string;
  readonly keys: readonly ToolHint[];
}

/** The hints that hold whatever the stage: moving the view, and the wheel, which zooms unless it sizes
 *  the armed brush. */
function constantHints(words: EditorMessages['shell']['mouse']): readonly ToolHint[] {
  return [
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
 * The status bar's line of what the mouse does now: the tool armed with the way back to
 * the pointer, the left button's hint, then the keys of the stage's tool, then the hints that hold
 * whatever the stage. The status bar decides which of them fit.
 */
export function createMouseLine(words: EditorMessages['shell']['mouse']): {
  readonly element: HTMLElement;
  /** The left button's hint. */
  readonly left: HTMLElement;
  /** The hints that hold whatever the stage, in their order. */
  readonly constants: readonly HTMLElement[];
  /** The way back to the pointer and the armed tool's name, which leave the line last, in that order;
   *  the pointer tiles' tips say the way back where the line has no room. */
  readonly armed: readonly HTMLElement[];
  /** What the left button does now, null on a stage without a tool of its own, where a click opens the
   *  object under it in Obiekty; whether that changed the line. */
  setLeft(does: string | null): boolean;
  /** What the wheel does now; whether that changed the line. */
  setWheel(does: string): boolean;
  /** The tool armed by its name, null for the pointer; whether that changed the line. */
  setArmed(name: string | null): boolean;
  /** The hints of the stage's tool, which stand after the left button's; returns them in their order,
   *  the very nodes of the call before where the hints are the same. */
  setTool(hints: readonly ToolHint[]): readonly HTMLElement[];
  /** What the line says now, the same for two lines laid out alike at one width. */
  said(): string;
} {
  const line = element('p', 'editor-mouse');
  line.setAttribute('aria-live', 'polite');
  const hintNode = (
    hint: ToolHint,
    className = 'editor-mouse__hint',
  ): { readonly node: HTMLElement; readonly does: HTMLElement } => {
    const node = element('span', className);
    for (const input of hint.inputs) node.append(inputNode(input, words));
    const does = element('span', '');
    write(does, hint.does);
    node.append(does);
    return { node, does };
  };
  const left = hintNode({ inputs: [{ mouse: 'left' }], does: words.opensObject });
  const constantNodes = constantHints(words).map((hint) => hintNode(hint));
  const constants = constantNodes.map((hint) => hint.node);
  const wheel = constantNodes[constantNodes.length - 1]?.does;
  // The tool's name, then Esc, which gives the pointer back.
  const armed = element('span', 'editor-mouse__armed');
  const armedName = element('b', 'editor-mouse__tool');
  const back = hintNode({ inputs: [{ key: words.escape }], does: words.toPointer }, 'editor-mouse__back');
  armed.append(armedName, back.node);
  armed.hidden = true;
  let armedNow: string | null = null;
  line.append(armed, left.node, ...constants);
  let tool: readonly HTMLElement[] = [];
  let toolKey = '[]';
  return {
    element: line,
    left: left.node,
    constants,
    armed: [back.node, armedName],
    setLeft: (does) => write(left.does, does ?? words.opensObject),
    setWheel: (does) => wheel !== undefined && write(wheel, does),
    setArmed(name) {
      if (name === armedNow) return false;
      armedNow = name;
      armed.hidden = name === null;
      write(armedName, name ?? '');
      return true;
    },
    setTool(hints) {
      // The line is read out as it changes, so the same hints leave it untouched.
      const key = JSON.stringify(hints);
      if (key === toolKey) return tool;
      toolKey = key;
      for (const node of tool) node.remove();
      tool = hints.map((hint) => hintNode(hint).node);
      left.node.after(...tool);
      return tool;
    },
    said: () => [armedNow, line.textContent, toolKey].join('\n'),
  };
}
