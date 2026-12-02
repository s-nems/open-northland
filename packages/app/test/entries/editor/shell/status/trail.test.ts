// @vitest-environment jsdom
import type { StageId } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { createTrail } from '../../../../../src/entries/editor/shell/status/trail.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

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

  it('offers its steps and a way back of its own, on buttons that stay from entry to entry', async () => {
    const { trail, opened, shown } = await trailWithStages();
    const stepped: string[] = [];
    const walk = (at: number) =>
      trail.show(`Check ${at} of 5`, 'check', {
        steps: [{ label: 'Next', tip: 'Next problem (F4)', run: () => stepped.push(`next from ${at}`) }],
        back: { label: 'Back to the list', run: () => stepped.push('back') },
        about: `Problem ${at}`,
      });
    walk(2);
    const [next] = trail.element.querySelectorAll('button');
    walk(3);
    expect(trail.element.querySelectorAll('button')[0]).toBe(next);
    expect(shown()).toBe('Check 3 of 5NextBack to the list');
    const label = trail.element.querySelector('span');
    expect([label?.dataset.tip, label?.getAttribute('aria-label')]).toEqual([
      'Problem 3',
      'Check 3 of 5: Problem 3',
    ]);
    next?.click();
    trail.element.querySelectorAll('button')[1]?.click();
    // Its way back leads within a stage, which no stage change reports: taken, it leaves.
    expect([stepped, opened, shown()]).toEqual([['next from 3', 'back'], [], null]);
    walk(4).leave();
    expect(shown()).toBeNull();
    trail.show('Stage Objects opened', 'rules');
    expect([shown(), next?.hidden]).toEqual(['Stage Objects openedBack to: Scripts', true]);
  });

  it('tells when the author closed it, so the keyboard goes somewhere, and opens no stage', async () => {
    const { trail, opened, closed, shown } = await trailWithStages();
    trail.show('Check 1 of 3', 'check');
    trail.element.querySelector<HTMLButtonElement>('.editor-trail__close')?.click();
    expect([shown(), closed, opened]).toEqual([null, ['closed'], []]);
  });

  it('rewrites an entry only while it holds the trail', async () => {
    const { trail, shown } = await trailWithStages();
    const back = { label: 'Back to the list', run: () => {} };
    const walk = trail.show('Check 2 of 5', 'check', { steps: [], back });
    walk.relabel('Check 2 of 4');
    expect(shown()).toBe('Check 2 of 4Back to the list');
    trail.show('Undone in stage Terrain', 'texts');
    walk.relabel('Check 1 of 4');
    expect([walk.current, shown()]).toEqual([false, 'Undone in stage TerrainBack to: Texts and files']);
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
