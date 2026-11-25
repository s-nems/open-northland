// @vitest-environment jsdom
import type { StageId } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { createTrail } from '../../../../src/entries/editor/shell/trail.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

async function trailWithStages() {
  const words = await loadEditorMessages('eng');
  const opened: StageId[] = [];
  const trail = createTrail(
    words.shell,
    (stage) => words[stage].name,
    (stage) => {
      opened.push(stage);
      trail.stageOpened(stage);
    },
  );
  const shown = (): string | null => (trail.element.hidden ? null : trail.element.textContent);
  const back = trail.element.querySelector('button');
  if (back === null) throw new Error('the trail has no way back');
  return { trail, opened, shown, back };
}

describe('the trail', () => {
  it('holds one entry: a new one replaces the old, and its way back leads to the new origin', async () => {
    const { trail, opened, shown, back } = await trailWithStages();
    trail.show('Stage Objects opened', 'rules');
    trail.show('Undone in stage Terrain', 'texts');
    expect(shown()).toBe('Undone in stage TerrainBack to: Texts and files');
    back.click();
    expect(opened).toEqual(['texts']);
    expect(shown()).toBeNull();
  });

  it('offers its steps before a way back named after where it leads', async () => {
    const { trail, opened, shown } = await trailWithStages();
    const stepped: number[] = [];
    trail.show('Check 2 of 5', 'check', {
      steps: [{ label: 'Next', tip: 'Next problem (F8)', run: () => stepped.push(1) }],
      back: 'Back to the list',
    });
    expect(shown()).toBe('Check 2 of 5NextBack to the list');
    const [next, back] = trail.element.querySelectorAll('button');
    next?.click();
    back?.click();
    expect([stepped, opened, shown()]).toEqual([[1], ['check'], null]);
    trail.show('Stage Objects opened', 'rules');
    expect(shown()).toBe('Stage Objects openedBack to: Rules');
  });

  it('leaves when the author returns to its origin stage by any other way, and stays on another stage', async () => {
    const { trail, shown } = await trailWithStages();
    trail.show('Stage Objects opened', 'rules');
    trail.stageOpened('objects');
    expect(shown()).not.toBeNull();
    trail.stageOpened('rules');
    expect(shown()).toBeNull();
  });
});
