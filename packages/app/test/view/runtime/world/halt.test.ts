// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { messages } from '../../../../src/i18n/index.js';
import { MapChangedSinceSave } from '../../../../src/view/runtime/save-load/map-rules.js';
import { haltOnFailedRestore } from '../../../../src/view/runtime/world/halt.js';

beforeEach(() => document.body.replaceChildren());

it('says a staged save was taken before its map changed, and any other failed restore in general', () => {
  haltOnFailedRestore(new MapChangedSinceSave('forest'));
  expect(document.body.textContent).toContain(messages().hud.loadErrors.mapChanged);
  document.body.replaceChildren();
  haltOnFailedRestore(new Error('save.sections: unknown component'));
  expect(document.body.textContent).toContain(messages().common.loadFailedDetail);
  expect(document.body.textContent).not.toContain(messages().hud.loadErrors.mapChanged);
});
