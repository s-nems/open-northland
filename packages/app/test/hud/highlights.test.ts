// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createHighlightOverlay } from '../../src/hud/highlights.js';

const PULSE = 'on-highlighted';
const BUILD = { kind: 'control', control: 'buildMenu' } as const;
const HALL = { kind: 'building', houseType: 3 } as const;
const MAN = { kind: 'people', humanId: 4, entities: [] } as const;
const AWAY = 'on-highlight-bubble--away';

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
    const overlay = createHighlightOverlay({ scale: () => 1 });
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

  it('takes the pulse off an unmarked element and off every element when disposed', () => {
    const overlay = createHighlightOverlay({ scale: () => 1 });
    const beam = controlElement();
    const card = controlElement();
    const unmark = overlay.mark(BUILD, beam);
    overlay.mark(HALL, card);
    overlay.show([
      { target: BUILD, text: null },
      { target: HALL, text: null },
    ]);

    unmark();
    overlay.show([
      { target: BUILD, text: null },
      { target: HALL, text: null },
    ]);
    expect(beam.classList.contains(PULSE)).toBe(false);

    overlay.dispose();
    expect(card.classList.contains(PULSE)).toBe(false);
  });

  it('keeps a bubble for each shown highlight with text alone', () => {
    const overlay = createHighlightOverlay({ scale: () => 1 });
    overlay.show([
      { target: BUILD, text: 'Kliknij tutaj' },
      { target: HALL, text: null },
    ]);
    const bubbles = () =>
      [...document.querySelectorAll('.on-highlight-bubble')].map((each) => each.textContent);
    expect(bubbles()).toEqual(['Kliknij tutaj']);

    overlay.show([{ target: HALL, text: 'Postaw dom' }]);
    expect(bubbles()).toEqual(['Postaw dom']);
  });

  it("stands a group's bubble over the box the frame gives for it, and away while there is none", () => {
    const overlay = createHighlightOverlay({ scale: () => 1 });
    overlay.show([{ target: MAN, text: 'Kliknij go' }]);
    const bubble = document.querySelector<HTMLElement>('.on-highlight-bubble');
    if (bubble === null) throw new Error('no bubble');
    let box: { left: number; top: number; width: number; bottom: number } | null = {
      left: 100,
      top: 200,
      width: 40,
      bottom: 264,
    };
    overlay.frame(() => box);
    // Centred over the box and a gap above it; jsdom lays the bubble out with no size.
    expect([bubble.classList.contains(AWAY), bubble.style.left, bubble.style.top]).toEqual([
      false,
      '120px',
      '190px',
    ]);

    box = null;
    overlay.frame(() => box);
    expect(bubble.classList.contains(AWAY)).toBe(true);
  });
});
