import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { MAX_RECORDING_BYTES } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mendRecording, RecordingFile } from '../../../src/host/official/recording-file.js';

const LINE = '{"kind":"frame"}\n';

describe('recording file', () => {
  let dir: string;
  let path: string;
  const text = (): string => gunzipSync(readFileSync(path)).toString();
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'on-recording-'));
    path = join(dir, 'm1.jsonl.gz');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('holds every line once it is closed, those after its last flush included', async () => {
    const lost = vi.fn();
    const file = new RecordingFile(path, lost);
    file.write(`${LINE}1`);
    file.flush();
    file.write(`${LINE}2`);
    expect(await file.finish()).toBe(true);
    expect(text()).toBe(`${LINE}1${LINE}2`);
    expect(file.size).toBe(readFileSync(path).length);
    expect(() => file.write(LINE)).toThrow();
    expect(lost).not.toHaveBeenCalled();
  });

  it('is good up to its last flush when its relay dies', async () => {
    const file = new RecordingFile(path, () => undefined);
    file.write(LINE);
    file.flush();
    file.write('never flushed');
    // Nobody closes it: this is all a killed process leaves.
    await vi.waitFor(async () => {
      writeFileSync(join(dir, 'cut.gz'), readFileSync(path));
      await mendRecording(join(dir, 'cut.gz'));
      expect(gunzipSync(readFileSync(join(dir, 'cut.gz'))).toString()).toBe(LINE);
    });
    await file.finish();
  });

  it('is given up at a write error: the next line hears of it, and no half of it stays', async () => {
    const lost = vi.fn();
    const taken = join(dir, 'missing', 'm1.jsonl.gz');
    const file = new RecordingFile(taken, lost);
    file.write(LINE);
    await vi.waitFor(() => expect(lost).toHaveBeenCalledTimes(1));
    expect(() => file.write(LINE)).toThrow(/ENOENT/);
    file.flush();
    expect(await file.finish()).toBe(false);
    expect(existsSync(taken)).toBe(false);
  });

  it('is given up rather than piled up in memory when the disk does not keep up', async () => {
    const file = new RecordingFile(path, () => undefined);
    const chunk = 'x'.repeat(1024 * 1024);
    const flood = (): void => {
      for (let bytes = 0; bytes < MAX_RECORDING_BYTES; bytes += chunk.length) file.write(chunk);
    };
    expect(flood).toThrow(/keep up/);
    expect(await file.finish()).toBe(false);
    expect(existsSync(path)).toBe(false);
  });
});
