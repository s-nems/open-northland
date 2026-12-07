import { maxRecordingSeconds } from '@open-northland/map-format';
import { expect, it } from 'vitest';
import { boundedMapRecording } from '../../../src/content/map-source/recording.js';
import { silentOggOpus } from '../../support/ogg-opus.js';

const MONO = 1;
const STEREO = 2;

it("takes a recording up to its profile's longest and refuses a longer one", () => {
  const voice = maxRecordingSeconds('voice');
  const music = maxRecordingSeconds('music');
  expect(boundedMapRecording(silentOggOpus(voice))).toBe(true);
  expect(boundedMapRecording(silentOggOpus(voice + 1))).toBe(false);
  expect(boundedMapRecording(silentOggOpus(music, music, STEREO))).toBe(true);
  expect(boundedMapRecording(silentOggOpus(music + 1, music + 1, STEREO))).toBe(false);
  // A mono recording is held to the voice profile however long the music one runs.
  expect(boundedMapRecording(silentOggOpus(music, music, MONO))).toBe(false);
  // Four hours of 1-byte packets in 1.5 MiB, their granule claiming 10 s.
  const lying = silentOggOpus(4 * 3600, 10);
  expect(lying.length).toBeLessThan(1.6 * 1024 * 1024);
  expect(boundedMapRecording(lying)).toBe(false);
  expect(boundedMapRecording(silentOggOpus(10).slice(0, -1))).toBe(false);
  expect(boundedMapRecording(new TextEncoder().encode('OggS recording'))).toBe(false);
});
