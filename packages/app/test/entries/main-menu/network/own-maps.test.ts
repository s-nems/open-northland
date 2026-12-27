// @vitest-environment jsdom

import * as mapSources from '@open-northland/content/map-source/index';
import { diag } from '@open-northland/platform/log';
import { afterEach, expect, it, vi } from 'vitest';
import { ownMaps } from '../../../../src/entries/main-menu/network/own-maps.js';

afterEach(() => vi.restoreAllMocks());

it('goes by the map ids where the browser denies its storage', async () => {
  vi.spyOn(mapSources, 'loadMapSources').mockRejectedValue(new Error('denied'));
  const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
  const maps = ownMaps(() => undefined);
  await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
  expect(maps.title({ kind: 'map', mapId: 'forest' })).toBe('Forest');
});
