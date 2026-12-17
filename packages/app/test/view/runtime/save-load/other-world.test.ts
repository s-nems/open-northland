import { targetSearch } from '@open-northland/client-shell/target-search';
import { expect, it } from 'vitest';
import { relaunchSearch } from '../../../../src/view/runtime/save-load/relaunch.js';

it('takes the civilization from the save entry alone, never from the running page', () => {
  const current = new URLSearchParams('map=campaign&lang=pol&tribe=2');
  const launch = (entry: string): URLSearchParams =>
    new URLSearchParams(
      targetSearch(relaunchSearch({ mapId: 'campaign_sub', subMapId: null, entry }) ?? '', current),
    );
  expect(launch('?map=campaign_sub').get('tribe')).toBeNull();
  expect(launch('?map=campaign_sub').get('lang')).toBe('pol');
  expect(launch('?map=campaign_sub&tribe=3').get('tribe')).toBe('3');
});

it("relaunches a sub-map's save into its sub-map, with the recorded entry when it names that world", () => {
  const header = { mapId: 'campaign', subMapId: 's1' };
  expect(relaunchSearch({ ...header, entry: '?map=campaign&subMap=s1&player=2' })).toBe(
    '?map=campaign&subMap=s1&player=2',
  );
  expect(relaunchSearch({ ...header, entry: '?map=campaign&player=2' })).toBe('?map=campaign&subMap=s1');
  expect(relaunchSearch({ ...header, entry: null })).toBe('?map=campaign&subMap=s1');
  expect(relaunchSearch({ mapId: 'campaign', subMapId: null, entry: '?map=campaign&subMap=s1' })).toBe(
    '?map=campaign',
  );
});
