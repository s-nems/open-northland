// @vitest-environment jsdom
import { StaleContentError } from '@open-northland/data';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ realContent: vi.fn() }));
vi.mock('../../../../src/content/real-content.js', () => ({
  loadRuntimeRealContent: mocks.realContent,
  logRealContentGaps: () => undefined,
}));
vi.mock('../../../../src/content/gui/gfx.js', () => ({ loadGuiStrings: async () => null }));
vi.mock('../../../../src/content/gui/personal-names.js', () => ({
  installPersonalNames: async () => undefined,
}));

import { messages } from '../../../../src/i18n/index.js';
import { MapChangedSinceSave } from '../../../../src/view/runtime/save-load/evaluate.js';
import {
  CONTENT_HALTED,
  haltOnFailedRestore,
  loadLocalizedRealContentOrHalt,
} from '../../../../src/view/runtime/world/bootstrap.js';

beforeEach(() => document.body.replaceChildren());

it('halts with the missing-content notice on content another build generated', async () => {
  mocks.realContent.mockRejectedValue(new StaleContentError('generated content reports IR 1'));
  expect(await loadLocalizedRealContentOrHalt(new URLSearchParams())).toBe(CONTENT_HALTED);
  expect(document.body.textContent).toContain(messages().common.missingContentTitle);
});

it('passes a missing content/ through as null and any other failure as thrown', async () => {
  mocks.realContent.mockResolvedValue(null);
  expect(await loadLocalizedRealContentOrHalt(new URLSearchParams())).toBeNull();
  mocks.realContent.mockRejectedValue(new Error('ir.json unreadable'));
  await expect(loadLocalizedRealContentOrHalt(new URLSearchParams())).rejects.toThrow('ir.json unreadable');
  expect(document.body.textContent).toBe('');
});

it('says a staged save was taken before its map changed, and any other failed restore in general', () => {
  haltOnFailedRestore(new MapChangedSinceSave('forest'));
  expect(document.body.textContent).toContain(messages().hud.loadErrors.mapChanged);
  document.body.replaceChildren();
  haltOnFailedRestore(new Error('save.sections: unknown component'));
  expect(document.body.textContent).toContain(messages().common.loadFailedDetail);
  expect(document.body.textContent).not.toContain(messages().hud.loadErrors.mapChanged);
});
