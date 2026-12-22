// @vitest-environment jsdom

import { UI_CONTROLS } from '@open-northland/data';
import { afterEach, describe, expect, it } from 'vitest';
import { TOOL_CONTROLS } from '../../src/hud/dom/construction-window.js';
import { createHighlightOverlay } from '../../src/hud/highlights.js';
import { NAV_CONTROLS } from '../../src/hud/tool-panel/nav-effects.js';
import { ORDER_CONTROLS } from '../../src/view/unit-controls/action-ring/action-ring-visuals.js';

const PULSE = 'on-highlighted';
const BUILD = { kind: 'control', control: 'buildMenu' } as const;
const HALL = { kind: 'building', houseType: 3 } as const;

afterEach(() => {
  document.body.replaceChildren();
});

function controlElement(): HTMLElement {
  const element = document.createElement('button');
  document.body.append(element);
  return element;
}

describe('createHighlightOverlay', () => {
  it('pulses every element of a shown target, a later mark too, until the target goes', () => {
    const overlay = createHighlightOverlay({ scale: () => 1, dragScrolling: () => false });
    const beam = controlElement();
    const ownCard = controlElement();
    overlay.mark(BUILD, beam);
    overlay.mark(HALL, ownCard);

    overlay.show([{ target: HALL, text: null }]);
    // Another nation's card of the same building, built while the highlight stands.
    const foreignCard = controlElement();
    overlay.mark(HALL, foreignCard);
    expect([beam, ownCard, foreignCard].map((each) => each.classList.contains(PULSE))).toEqual([
      false,
      true,
      true,
    ]);

    overlay.show([{ target: BUILD, text: null }]);
    expect([beam, ownCard, foreignCard].map((each) => each.classList.contains(PULSE))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('marks every control a map may name, each in one place', () => {
    const marked = [
      ...Object.values(NAV_CONTROLS),
      ...Object.values(TOOL_CONTROLS),
      // The settler and group panels mark their medallion by this name.
      'settlerOrders',
      ...Object.values(ORDER_CONTROLS),
    ];
    expect([...marked].sort()).toEqual([...UI_CONTROLS].sort());
  });
});
