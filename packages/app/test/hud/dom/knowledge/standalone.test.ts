// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const installNameOverlay = vi.hoisted(() => vi.fn());
const PAGE_NAMES = vi.hoisted(() => ({ tribeNames: {} }));

vi.mock('../../../../src/i18n/index.js', async (actual) => ({
  ...(await actual<typeof import('../../../../src/i18n/index.js')>()),
  installNameOverlay,
}));
vi.mock('../../../../src/content/real-content.js', () => ({ loadRealContent: async () => ({}) }));
vi.mock('../../../../src/content/ir/load.js', () => ({ loadIr: async () => null }));
vi.mock('../../../../src/content/gui/gfx.js', () => ({
  loadObjectHelp: async () => null,
  loadGuiStrings: async () => ({}),
}));
vi.mock('../../../../src/content/gui/original-names.js', () => ({
  originalTribeNameOverlay: async () => PAGE_NAMES,
  originalNameOverlay: () => ({ goods: {} }),
}));
vi.mock('../../../../src/hud/knowledge/base.js', () => ({ createKnowledgeBase: () => ({}) }));
vi.mock('../../../../src/hud/dom/knowledge/art.js', () => ({ createKnowledgeArt: () => ({}) }));
vi.mock('../../../../src/hud/dom/good-art.js', () => ({ createGoodIconPainter: () => () => undefined }));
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
