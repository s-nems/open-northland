// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const installNameOverlay = vi.hoisted(() => vi.fn());
const PAGE_NAMES = vi.hoisted(() => ({ tribeNames: {} }));

vi.mock('@open-northland/i18n', async (actual) => ({
  ...(await actual<typeof import('@open-northland/i18n')>()),
  installNameOverlay,
}));
vi.mock('@open-northland/content/real-content', () => ({ loadRealContent: async () => ({}) }));
vi.mock('@open-northland/content/ir/load', () => ({ loadIr: async () => null }));
vi.mock('@open-northland/content/gui/gfx', () => ({
  loadObjectHelp: async () => null,
  loadGuiStrings: async () => ({}),
}));
vi.mock('@open-northland/content/gui/original-names', () => ({
  originalTribeNameOverlay: async () => PAGE_NAMES,
  originalNameOverlay: () => ({ goods: {} }),
}));
vi.mock('../../../../src/hud/knowledge/base.js', () => ({ createKnowledgeBase: () => ({}) }));
vi.mock('@open-northland/world-view/knowledge/art', () => ({ createKnowledgeArt: () => ({}) }));
vi.mock('@open-northland/world-view/art/good-art', () => ({ createGoodIconPainter: () => () => undefined }));
vi.mock('../../../../src/hud/dom/knowledge/view.js', () => ({
  createKnowledgeView: () => {
    throw new Error('view failed');
  },
}));

import { loadStandaloneKnowledge } from '../../../../src/hud/dom/knowledge/standalone.js';

describe('Knowledge with no game running', () => {
  it("puts the page's names back when the view fails to build", async () => {
    await expect(loadStandaloneKnowledge(() => true)).rejects.toThrow('view failed');
    expect(installNameOverlay).toHaveBeenLastCalledWith(expect.any(String), PAGE_NAMES);
  });
});
