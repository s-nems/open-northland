// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import { createFileMedia } from '../../../../src/stages/texts/files/media.js';

/** Seconds the test's recording lasts. */
const LENGTH_S = 60;

/** The media over a session that holds one recording, and that recording's id. */
function opened() {
  const { assetFiles } = openMapModel(textsFixture().map);
  const id = assetFiles.put({ type: 'audio/ogg', bytes: new Uint8Array([1, 2, 3]) });
  const changes: string[] = [];
  const media = createFileMedia(assetFiles, () => changes.push(media.state().status));
  return { media, id, changes };
}

/** The audio element the media plays now. */
let playing: HTMLMediaElement | null = null;

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:file', revokeObjectURL: () => {} }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    playing = this;
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(LENGTH_S);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  playing = null;
});

describe('the files` player', () => {
  it('seeks within the recording`s length and plays every recording at the tempo set', () => {
    const { media, id } = opened();
    media.play(id);
    media.seek(LENGTH_S + 30);
    expect(media.state().positionS).toBe(LENGTH_S);
    media.seek(-5);
    expect(media.state()).toEqual({ status: 'playing', positionS: 0, durationS: LENGTH_S });
    media.setRate(1.5);
    expect([media.rate, playing?.playbackRate]).toEqual([1.5, 1.5]);
    media.play(id);
    expect(playing?.playbackRate).toBe(1.5);
  });
});
