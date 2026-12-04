import { openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../../../editor/test/fixtures/players.js';
import { createViewReader } from '../../../../src/editor/stages/players/view.js';

describe("the Players stage's view", () => {
  it('marks a person seat without units on the main map only, which the game checks for it', () => {
    const { map } = openedFixture();
    const cave = map.subMaps.get(SUB_MAP);
    if (cave === undefined) throw new Error('the fixture has a sub-map');
    const script = playersScript({ seats: [seatRow(0, 'blue', { control: 'human' })] });
    const model = openMapModel({
      ...map,
      main: { ...map.main, script },
      subMaps: new Map([[SUB_MAP, { ...cave, script }]]),
    });
    const read = (scope: Parameters<typeof createViewReader>[1]) => [
      ...createViewReader(model, scope, { isHeadquarters: () => false }, () => ({ width: 8, height: 8 }))()
        .unitless,
    ];
    const subMap = model.subMaps.get(SUB_MAP);
    if (subMap === undefined) throw new Error('the model has the sub-map');
    expect([read(model.main), read(subMap)]).toEqual([[0], []]);
  });
});
