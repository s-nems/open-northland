import { expect, it } from 'vitest';
import { mapsFolderListing } from '../../../src/content/map-source/maps-folder.js';

it('reads the listing the shell answers and leaves out what it cannot read', () => {
  const listing = mapsFolderListing({
    zips: [{ mapId: 'a', name: 'a.zip' }, { mapId: 7 }, null],
    problems: [
      { name: 'Pusty', reason: 'notMap' },
      { name: 'Zepsuta', reason: 'json', file: 'x.meta.json', line: 3, column: -1 },
      { name: 'Kopia', reason: 'sameMap', sameAs: 'Jezioro', comparison: 'sideways' },
      { name: 'Duży.zip', reason: 'tooLarge', file: 4 },
      { name: 'Bez pliku', reason: 'missingFile' },
      { name: 'Obca', reason: 'deleteEverything' },
      { reason: 'notMap' },
    ],
  });
  expect([...listing.zips]).toEqual([['a', 'a.zip']]);
  expect(listing.problems).toEqual([
    { name: 'Pusty', reason: 'notMap' },
    { name: 'Zepsuta', reason: 'json', file: 'x.meta.json', line: 3, column: null },
    { name: 'Kopia', reason: 'sameMap', sameAs: 'Jezioro', comparison: null },
    { name: 'Duży.zip', reason: 'tooLarge', file: null },
  ]);
  expect(mapsFolderListing('nonsense')).toEqual({ zips: new Map(), problems: [] });
});
