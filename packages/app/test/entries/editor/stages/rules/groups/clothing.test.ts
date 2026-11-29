// @vitest-environment jsdom

import type { Group, ScriptDocument } from '@open-northland/data/map-format';
import type { ScriptEdit } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { createGroupClothing } from '../../../../../../src/entries/editor/stages/rules/groups/clothing.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';
import { stubClothing } from '../../../../../support/clothing.js';

const BJARNI = { family: 'characters', recipes: ['hero_bjarni'], name: 'Bjarni' } as const;

/** The group form's „Strój” over the fixture's people group `g1`, wearing `palettes`. */
async function opened(palettes?: readonly string[]) {
  const words = await loadEditorMessages('pol');
  const base = rulesScript();
  let script: ScriptDocument = {
    ...base,
    groups: base.groups.map((group) =>
      group.id === 'g1' && group.kind === 'people' && palettes !== undefined
        ? { ...group, palettes: [...palettes] }
        : group,
    ),
  };
  const edits: ScriptEdit[] = [];
  const clothing = createGroupClothing({
    frame: () => document.body,
    words: words.objects.clothing,
    clothing: stubClothing([BJARNI]),
    script: () => script,
    members: () => [],
    commit(edit) {
      edits.push(edit);
      script = edit.script;
    },
  });
  const group = (): Group => {
    const found = script.groups.find((each) => each.id === 'g1');
    if (found === undefined) throw new Error('the fixture holds group g1');
    return found;
  };
  document.body.append(clothing.element);
  clothing.show(group());
  const pick = (): HTMLButtonElement => {
    const found = clothing.element.querySelector<HTMLButtonElement>('.editor-clothingpick');
    if (found === null) throw new Error('the section holds its pick');
    return found;
  };
  /** The choice's tiles, the choice opened first. */
  const chips = () => {
    if (clothing.popover() === null) pick().click();
    return [...clothing.element.querySelectorAll<HTMLButtonElement>('[role=radio]')];
  };
  const pressed = () =>
    chips()
      .find((chip) => chip.getAttribute('aria-checked') === 'true')
      ?.getAttribute('aria-label');
  return { words, clothing, group, pick, chips, pressed, edits };
}

describe("a people group's clothing", () => {
  it('presses the look the game picks for a group that wears none, and dresses it in a chosen look', async () => {
    const { words, clothing, group, pick, chips, pressed, edits } = await opened();
    // The stub names the game's own look 'game'.
    expect(pick().getAttribute('aria-label')).toBe(`${words.objects.clothing.title}: game`);
    expect(pressed()).toBe(words.objects.clothing.game);
    chips()
      .find((chip) => chip.getAttribute('aria-label') === 'Bjarni')
      ?.click();
    expect(clothing.popover()).toBeNull();
    expect(edits).toHaveLength(1);
    expect(group()).toMatchObject({ palettes: ['hero_bjarni'] });
    clothing.show(group());
    expect(pick().getAttribute('aria-label')).toContain('Bjarni');
    expect(pressed()).toBe('Bjarni');
  });

  it("keeps the map's own mix as a chip of its own until another look is chosen", async () => {
    const mix = ['golden weapons', 'red hero shirt'];
    const { words, clothing, group, chips, pressed } = await opened(mix);
    expect(pressed()).toBe(words.objects.clothing.map);
    chips()
      .find((chip) => chip.getAttribute('aria-label') === words.objects.clothing.game)
      ?.click();
    expect(group()).not.toHaveProperty('palettes');
    clothing.show(group());
    expect(chips().map((chip) => chip.getAttribute('aria-label'))).not.toContain(words.objects.clothing.map);
  });
});
