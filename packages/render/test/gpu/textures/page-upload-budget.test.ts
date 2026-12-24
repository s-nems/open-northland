import { describe, expect, it } from 'vitest';
import { PageUploadBudget } from '../../../src/gpu/textures/page-upload-budget.js';

interface Page {
  readonly name: string;
  readonly bytes: number;
}

/** A budget of 100 bytes a frame, and the names of the pages it uploaded, in order. */
function budgeted() {
  const uploaded: string[] = [];
  const ask = (page: Page): void => {
    if (budget.takes(page, page.bytes)) uploaded.push(page.name);
  };
  const budget: PageUploadBudget<Page> = new PageUploadBudget<Page>(ask, 100);
  return { budget, uploaded, ask };
}
const page = (name: string, bytes: number): Page => ({ name, bytes });

describe('PageUploadBudget', () => {
  it('uploads the first page of a frame whatever its size and leaves the rest for the next frames', () => {
    const { budget, uploaded, ask } = budgeted();
    const later = page('later', 60);
    budget.beginFrame();
    budget.whileDrawing(() => [page('huge', 500), later, page('last', 60)].forEach(ask));
    expect(uploaded).toEqual(['huge']);
    expect(budget.waits(later)).toBe(true);
    budget.beginFrame();
    expect(uploaded).toEqual(['huge', 'later']);
    budget.beginFrame();
    expect(uploaded).toEqual(['huge', 'later', 'last']);
  });

  it('uploads a page asked for outside a drawn frame at once', () => {
    const { uploaded, ask } = budgeted();
    [page('a', 90), page('b', 90)].forEach(ask);
    expect(uploaded).toEqual(['a', 'b']);
  });

  it('uploads every waiting page for a draw that keeps what it reads', () => {
    const { budget, uploaded, ask } = budgeted();
    budget.whileDrawing(() => [page('a', 90), page('b', 90), page('c', 90)].forEach(ask));
    budget.finish();
    expect(uploaded).toEqual(['a', 'b', 'c']);
  });

  it('drops a waiting page that left the GPU', () => {
    const { budget, uploaded, ask } = budgeted();
    const gone = page('gone', 90);
    budget.whileDrawing(() => [page('a', 90), gone].forEach(ask));
    budget.forget(gone);
    budget.beginFrame();
    expect(uploaded).toEqual(['a']);
  });
});
