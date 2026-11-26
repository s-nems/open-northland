import { MAX_RECORDING_SECONDS } from '@open-northland/data/map-format';
import { expect, it } from 'vitest';
import { boundedMapRecording } from '../../../src/content/map-source/recording.js';
import { silentOggOpus } from '../../support/ogg-opus.js';

it('takes a mono recording up to the longest the format holds, and refuses a longer or a stereo one', () => {
  expect(boundedMapRecording(silentOggOpus(MAX_RECORDING_SECONDS))).toBe(true);
  expect(boundedMapRecording(silentOggOpus(MAX_RECORDING_SECONDS + 1))).toBe(false);
  // The format stores every recording mono; a stereo one decodes to twice the samples.
  expect(boundedMapRecording(silentOggOpus(10, 10, 2))).toBe(false);
  // Four hours of 1-byte packets in 1.5 MiB, their granule claiming 10 s.
  const lying = silentOggOpus(4 * 3600, 10);
  expect(lying.length).toBeLessThan(1.6 * 1024 * 1024);
  expect(boundedMapRecording(lying)).toBe(false);
  expect(boundedMapRecording(silentOggOpus(10).slice(0, -1))).toBe(false);
  expect(boundedMapRecording(new TextEncoder().encode('OggS recording'))).toBe(false);
});
