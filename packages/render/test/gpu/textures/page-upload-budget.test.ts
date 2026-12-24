import { describe, expect, it } from 'vitest';
import { PageUploadBudget } from '../../../src/gpu/textures/page-upload-budget.js';

interface Page {
  readonly name: string;
  readonly bytes: number;
  /** The copy each renderer holds, by the renderer's name. */
  readonly copies: Map<string, object>;
}

/** A budget of 100 bytes a frame, the uploads it made in order, and `ask`, a renderer's first draw of a
 *  page. */
function budgeted() {
  const uploaded: string[] = [];
  const answer = (page: Page, renderer: string, copy: object): void => {
    if (budget.takes(copy, page, page.bytes) === 'now')
      uploaded.push(renderer === MAIN ? page.name : `${page.name} on ${renderer}`);
  };
  const budget: PageUploadBudget<object, Page> = new PageUploadBudget<object, Page>((page) => {
    for (const [renderer, copy] of page.copies) answer(page, renderer, copy);
  }, 100);
  const ask = (page: Page, renderer: string): void => {
    const copy = {};
    page.copies.set(renderer, copy);
    answer(page, renderer, copy);
  };
  return { budget, uploaded, ask: (page: Page) => ask(page, MAIN), askOn: ask };
}
const MAIN = 'main';
const page = (name: string, bytes: number): Page => ({ name, bytes, copies: new Map() });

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

  it("uploads each renderer's own copy, once, whichever draws the frame", () => {
    const { budget, uploaded, ask, askOn } = budgeted();
    const shared = page('shared', 90);
    budget.whileDrawing(() => [page('a', 90), shared].forEach(ask));
    // Another renderer draws the page before the first one's copy had its turn.
    askOn(shared, 'other');
    expect(uploaded).toEqual(['a', 'shared on other']);
    expect(budget.waits(shared)).toBe(true);
    budget.beginFrame();
    expect(uploaded).toEqual(['a', 'shared on other', 'shared']);
    expect(budget.waits(shared)).toBe(false);
  });
});
