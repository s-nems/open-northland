import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { drawnScript } from '../../../../../src/entries/editor/view/world/drawn-script.js';

describe('the script the editor’s world draws', () => {
  it('skips each rule with an empty field and leaves out what names an emptied place in a computer plan', () => {
    const script = rulesScript();
    const [seat] = script.computer;
    if (seat === undefined) throw new Error('the fixture holds a computer plan');
    const [defend, creatures] = seat.tasks;
    // As a crop leaves the plan whose soldiers' post and defended area it cut off.
    const emptied = ScriptDocument.parse({
      ...script,
      computer: [{ ...seat, defaultPosition: null, tasks: [{ ...defend, area: null }, creatures] }],
    });
    const drawn = drawnScript(emptied);
    const skipped = drawn.folders.flatMap((folder) =>
      folder.rules.flatMap((rule) => (rule.skip === true ? [rule.id] : [])),
    );
    expect(skipped).toEqual(['r5']);
    expect(drawn.folders[0]).toBe(emptied.folders[0]);
    const { defaultPosition: _, ...postless } = seat;
    expect(drawn.computer).toEqual([{ ...postless, tasks: [creatures] }]);
    expect(ScriptDocument.safeParse(drawn).success).toBe(true);
  });

  it('answers the very script when nothing in it is empty', () => {
    const script = rulesScript();
    const filled = { ...script, folders: script.folders.slice(0, 1) };
    expect(drawnScript(filled)).toBe(filled);
  });
});
