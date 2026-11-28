// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createNationSwitch } from '../../../../../../src/entries/editor/stages/objects/owned/nations.js';

const NATIONS = [
  { slug: 'viking', name: 'Wikingowie' },
  { slug: 'frank', name: 'Frankowie' },
  { slug: 'saracen', name: 'Saraceni' },
];

function opened(initial: string | undefined) {
  const moves: string[] = [];
  const nations = createNationSwitch(
    { caption: 'Plemię', tip: '{nation}' },
    NATIONS,
    () => null,
    initial,
    () => moves.push(nations.nation()),
  );
  const pressed = () =>
    [...nations.element.querySelectorAll('button')]
      .filter((control) => control.getAttribute('aria-pressed') === 'true')
      .map((control) => control.textContent);
  return { nations, moves, pressed };
}

describe('the nation switch', () => {
  it("starts on the owner's people and follows the owner until the author picks one by hand on this visit", () => {
    const { nations, moves, pressed } = opened('frank');
    expect([nations.nation(), pressed()]).toEqual(['frank', ['Frankowie']]);
    nations.follow('saracen');
    expect(nations.nation()).toBe('saracen');
    nations.element.querySelector<HTMLButtonElement>('button')?.click();
    nations.follow('frank');
    expect([nations.nation(), pressed()]).toEqual(['viking', ['Wikingowie']]);
    nations.newVisit();
    nations.follow('frank');
    expect(moves).toEqual(['saracen', 'viking', 'frank']);
  });

  it('starts on the first people for an owner of none it lists, and ignores such an owner', () => {
    const { nations, moves } = opened(undefined);
    nations.follow('elves');
    expect([nations.nation(), moves]).toEqual(['viking', []]);
  });
});
