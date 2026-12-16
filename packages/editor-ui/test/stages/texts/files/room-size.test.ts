import { IN_THREAD_ENVELOPES } from '@open-northland/content/transfer/index';
import { openMapModel } from '@open-northland/editor/model';
import { describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import { createRoomSize } from '../../../../src/stages/texts/files/room-size.js';

describe('what a room sends', () => {
  it('measures again for the films’ check only once the map’s files changed', async () => {
    const model = openMapModel(textsFixture().map);
    let measures = 0;
    const room = createRoomSize(model, {
      ...IN_THREAD_ENVELOPES,
      measure: (...args) => {
        measures++;
        return IN_THREAD_ENVELOPES.measure(...args);
      },
    });
    let ended = 0;
    room.listen(() => ended++);
    expect(room.leftBehind()).toBeNull();
    await vi.waitFor(() => expect(room.leftBehind()).toEqual([]));
    model.setMeta({ ...model.meta, title: { pol: 'Nowa' } }, ['texts']);
    expect(room.leftBehind()).toEqual([]);
    expect(measures).toBe(1);
    model.setMeta({ ...model.meta, assets: [] }, ['assets']);
    room.leftBehind();
    await vi.waitFor(() => expect(ended).toBe(2));
    // „Pliki” asks for the map as it stands.
    model.setMeta({ ...model.meta, title: { pol: 'Inna' } }, ['texts']);
    room.current();
    await vi.waitFor(() => expect(measures).toBe(3));
    room.dispose();
  });
});
