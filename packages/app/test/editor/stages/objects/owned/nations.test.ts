// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createNationSwitch } from '../../../../../src/editor/stages/objects/owned/nations.js';

const NATIONS = [
  { slug: 'viking', name: 'Wikingowie' },
  { slug: 'frank', name: 'Frankowie' },
  { slug: 'saracen', name: 'Saraceni' },
];
const OWN = 'Lud gracza';

function opened(initial: string | undefined) {
  const moves: string[] = [];
  const nations = createNationSwitch(
    { caption: 'Plemię', tip: '{nation}', own: OWN, ownTip: '', ownNamed: '{nation}', ownNone: '' },
    NATIONS,
    () => null,
    initial,
    () => moves.push(nations.nation()),
  );
  const buttons = () => [...nations.element.querySelectorAll('button')];
  const pressed = () =>
    buttons()
      .filter((control) => control.getAttribute('aria-pressed') === 'true')
      .map((control) => control.textContent);
  const click = (label: string) =>
    buttons()
      .find((control) => control.textContent === label)
      ?.click();
  return { nations, moves, pressed, click, own: () => buttons()[0] };
}

describe('the nation switch', () => {
  it("stands on the owner's own people and follows the owner until the author picks a people", () => {
    const { nations, moves, pressed, click } = opened('frank');
    expect([nations.nation(), nations.ownPeople(), pressed()]).toEqual(['frank', true, [OWN]]);
    nations.follow('saracen');
    expect(nations.nation()).toBe('saracen');
    click('Wikingowie');
    nations.follow('frank');
    expect([nations.nation(), nations.ownPeople(), pressed()]).toEqual(['viking', false, ['Wikingowie']]);
    click(OWN);
    expect([nations.nation(), nations.ownPeople(), pressed()]).toEqual(['frank', true, [OWN]]);
    expect(moves).toEqual(['saracen', 'viking', 'frank']);
  });

  it('offers no own people for an owner of none it lists, and takes it up again for one it lists', () => {
    const { nations, moves, own } = opened(undefined);
    nations.follow('elves');
    expect([nations.nation(), nations.ownPeople(), own()?.disabled, moves]).toEqual([
      'viking',
      false,
      true,
      [],
    ]);
    nations.follow('saracen');
    expect([nations.nation(), nations.ownPeople(), own()?.disabled]).toEqual(['saracen', true, false]);
  });
});
