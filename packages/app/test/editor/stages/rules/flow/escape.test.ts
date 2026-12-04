import { describe, expect, it } from 'vitest';
import { type FlowLayers, flowEscape } from '../../../../../src/editor/stages/rules/flow/escape.js';

const NONE: FlowLayers = { popover: false, typing: false, focus: false, pane: false, link: false };

describe('Esc in the „Przebieg” window', () => {
  it('answers one layer per press, innermost first, the window last', () => {
    const all: FlowLayers = { popover: true, typing: true, focus: true, pane: true, link: true };
    const presses: string[] = [];
    let open = all;
    for (;;) {
      const step = flowEscape(open);
      presses.push(step);
      if (step === 'window') break;
      open = { ...open, [step === 'field' ? 'typing' : step]: false };
    }
    expect(presses).toEqual(['popover', 'field', 'focus', 'pane', 'link', 'window']);
  });

  it('closes the window only when nothing inside it is open', () => {
    expect(flowEscape(NONE)).toBe('window');
    expect(flowEscape({ ...NONE, link: true })).toBe('link');
    expect(flowEscape({ ...NONE, pane: true, link: true })).toBe('pane');
  });
});
