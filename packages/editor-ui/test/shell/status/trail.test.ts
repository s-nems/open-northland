// @vitest-environment jsdom
import type { StageId } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createTrail } from '../../../src/shell/status/trail.js';

async function trailWithStages() {
  const words = await loadEditorMessages('eng');
  const opened: StageId[] = [];
  const closed: string[] = [];
  const trail = createTrail(
    words.shell,
    (stage) => words[stage].name,
    (stage) => {
      opened.push(stage);
      trail.stageOpened(stage);
    },
    () => closed.push('closed'),
  );
  /** What the trail reads, its hidden steps left out; null while it is hidden. */
  const shown = (): string | null =>
    trail.element.hidden
      ? null
      : [...trail.element.children]
          .filter((part) => !(part instanceof HTMLElement && part.hidden))
          .map((part) => part.textContent)
          .join('');
  const back = trail.element.querySelector('button');
  if (back === null) throw new Error('the trail has no way back');
  return { trail, opened, closed, shown, back };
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

  it('leaves when the author returns to its origin stage by any other way, and stays on another stage', async () => {
    const { trail, shown } = await trailWithStages();
    trail.show('Stage Objects opened', 'rules');
    trail.stageOpened('objects');
    expect(shown()).not.toBeNull();
    trail.stageOpened('rules');
    expect(shown()).toBeNull();
  });
});
