// @vitest-environment jsdom
import { StaleContentError } from '@open-northland/data';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ realContent: vi.fn() }));
vi.mock('@open-northland/content/real-content', () => ({
  loadRuntimeRealContent: mocks.realContent,
  logRealContentGaps: () => undefined,
}));
vi.mock('@open-northland/content/gui/gfx', () => ({ loadGuiStrings: async () => null }));
vi.mock('@open-northland/content/gui/personal-names', () => ({
  installPersonalNames: async () => undefined,
}));

import { messages } from '@open-northland/i18n';
import {
  CONTENT_HALTED,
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
