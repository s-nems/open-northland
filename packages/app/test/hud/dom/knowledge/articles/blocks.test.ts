// @vitest-environment jsdom

import type { ArticleBlock } from '@open-northland/i18n/knowledge/article';
import type { KnowledgeContext } from '@open-northland/world-view/knowledge/context';
import { describe, expect, it, vi } from 'vitest';
import { knowledgeContent } from '../../../../../../content/test/support/knowledge-content.js';
import { type ArticleScope, renderBlock } from '../../../../../src/hud/dom/knowledge/articles/blocks.js';
import { createKnowledgeBase } from '../../../../../src/hud/knowledge/base.js';

const figure = vi.hoisted(() => vi.fn());
vi.mock('../../../../../src/hud/dom/knowledge/articles/figures/index.js', () => ({
  renderFigure: (...args: unknown[]) => {
    figure(...args);
    return document.createElement('figure');
  },
}));

const context = {
  base: createKnowledgeBase(knowledgeContent()),
  art: { goodIcon: () => undefined, motion: null },
  settlement: null,
  tribe: () => 1,
  go: () => undefined,
  onPageLeft: () => undefined,
  leavePage: () => undefined,
} as unknown as KnowledgeContext;

const scope: ArticleScope = {
  context,
  articles: { groups: [] },
  dataBlock: () => document.createElement('div'),
};

const render = (block: ArticleBlock): HTMLElement => renderBlock(block, scope);

describe('links', () => {
  const text = 'Mało [[good:wood|Drewna]] tu.';

  it('keeps the inflected label in its own language', () => {
    const link = render({ p: text }).querySelector<HTMLElement>('[data-go]');
    expect(link?.dataset.go).toBe('good:wood');
    expect(link?.textContent).toBe('Drewna');
  });

  it('escapes what an article writes', () => {
    expect(render({ p: '<img src=x>' }).querySelector('img')).toBeNull();
  });
});
