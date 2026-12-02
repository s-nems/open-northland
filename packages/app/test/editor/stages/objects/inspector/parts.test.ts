// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteLine } from '../../../../../src/editor/controls/note.js';
import {
  createInspectorFrame,
  createSectionFolds,
  inspectorSections,
  type SectionView,
  switchGroups,
} from '../../../../../src/editor/stages/objects/inspector/parts.js';

const section = (id: string, rows: number): SectionView => ({
  id,
  title: id,
  rows: Array.from({ length: rows }, () => noteLine(id)),
});
const heads = (sections: readonly HTMLElement[]): (HTMLButtonElement | null)[] =>
  sections.map((each) => each.querySelector<HTMLButtonElement>('.editor-inspector__section-head'));

describe('the inspector of the Objects stage', () => {
  it('leaves out a section without rows and keeps the order of the others', () => {
    const laid = inspectorSections(
      [section('basics', 1), null, section('empty', 0), section('scripts', 2)],
      createSectionFolds(),
    );
    expect(laid.map((each) => each.dataset.section)).toEqual(['basics', 'scripts']);
  });

  it('keeps a section folded for the next thing selected', () => {
    const folds = createSectionFolds();
    const [head] = heads(inspectorSections([section('traits', 1)], folds));
    head?.click();
    expect(head?.getAttribute('aria-expanded')).toBe('false');
    // Another selection draws its sections anew.
    const [again, other] = inspectorSections([section('traits', 1), section('scripts', 1)], folds);
    expect([
      again?.querySelector<HTMLElement>('.editor-inspector__rows')?.hidden,
      other?.querySelector<HTMLElement>('.editor-inspector__rows')?.hidden,
    ]).toEqual([true, false]);
    heads([again].filter((each) => each !== undefined))[0]?.click();
    expect(folds.folded('traits')).toBe(false);
  });

  it('keeps what was scrolled when the frame is laid again', () => {
    const frame = createInspectorFrame();
    frame.lay(noteLine('head'), [noteLine('rows')]);
    const scrolled = frame.element.querySelector('.editor-inspector__scroll');
    frame.lay(noteLine('other head'), [noteLine('other rows')]);
    expect(frame.element.querySelector('.editor-inspector__scroll')).toBe(scrolled);
    expect(frame.element.textContent).toBe('other headother rows');
  });

  it('starts a section that holds nothing folded until the author opens it, then keeps it open', () => {
    const folds = createSectionFolds();
    const empty: SectionView = { ...section('behaviour', 1), startsFolded: true };
    const [head] = heads(inspectorSections([empty], folds));
    expect(head?.getAttribute('aria-expanded')).toBe('false');
    head?.click();
    const [again] = heads(inspectorSections([empty], folds));
    expect(again?.getAttribute('aria-expanded')).toBe('true');
  });

  it('heads each group of switches, and leaves a lone switch without a heading', () => {
    const one = noteLine('a');
    expect(
      switchGroups([
        { title: 'Walka', switches: [one] },
        { title: 'Ruch', switches: [] },
      ]),
    ).toEqual([one]);
    const grouped = switchGroups([
      { title: 'Walka', switches: [noteLine('a'), noteLine('b')] },
      { title: 'Ruch', switches: [noteLine('c')] },
    ]);
    expect(grouped.map((group) => group.querySelector('h5')?.textContent)).toEqual(['Walka', 'Ruch']);
  });
});
