// @vitest-environment jsdom

import { diag } from '@open-northland/platform/log';
import { expect, it } from 'vitest';
import { installFailureCapture, markEntryStarted } from '../../../src/diag/capture/install.js';
import { readLogTail, readMarkers } from '../../../src/diag/capture/session-marker.js';
import { installRouteNamer } from '../../../src/platform/route.js';

it("writes the page's marker and log tail as an entry starts, before its next beat", () => {
  installRouteNamer((params) => (params.has('editor') ? 'editor' : 'menu'));
  installFailureCapture();
  window.history.pushState(null, '', '?editor=');
  diag.info('boot', 'entry', { entry: 'editor' });
  markEntryStarted();
  const [marker] = readMarkers('');
  expect(marker?.context.entry).toBe('editor');
  expect(readLogTail(marker?.id ?? '')?.entries.at(-1)?.message).toBe('entry');
});
