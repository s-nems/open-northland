// @vitest-environment jsdom

import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import { messages } from '@open-northland/i18n';
import { beforeEach, expect, it } from 'vitest';
import { haltOnFailedRestore } from '../../../src/runtime/world/halt.js';

beforeEach(() => document.body.replaceChildren());

it('says a staged save was taken before its map changed, and any other failed restore in general', () => {
  haltOnFailedRestore(new MapChangedSinceSave('forest'));
  expect(document.body.textContent).toContain(messages().hud.loadErrors.mapChanged);
  document.body.replaceChildren();
  haltOnFailedRestore(new Error('save.sections: unknown component'));
  expect(document.body.textContent).toContain(messages().common.loadFailedDetail);
  expect(document.body.textContent).not.toContain(messages().hud.loadErrors.mapChanged);
});
