// @vitest-environment jsdom

import type { FillRun } from '@open-northland/editor/terrain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FillEnd,
  writeFill,
} from '../../../../../../src/entries/editor/stages/terrain/region/fill-run.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

/** A fill of `bands` bands whose band `failing` throws, and what was asked of it. */
function fakeRun(bands: number, failing: number | null = null) {
  const calls: string[] = [];
  let written = 0;
  const run: FillRun = {
    bands,
    get written() {
      return written;
    },
    next() {
      if (written === failing) {
        calls.push('cancelled by the band');
        throw new Error('a band failed');
      }
      written++;
      return written < bands;
    },
    end: () => calls.push('end'),
    cancel: () => calls.push('cancel'),
  };
  return { run, calls };
}

async function write(run: FillRun) {
  const words = (await loadEditorMessages('pol')).terrain.fill;
  const frames: (() => void)[] = [];
  const ends: FillEnd[] = [];
  const began = vi.fn();
  writeFill(run, {
    words,
    title: 'Ustaw wysokość',
    scale: 1,
    nextFrame: (step) => frames.push(step),
    began,
    ended: (end) => ends.push(end),
  });
  const frame = (): void => frames.shift()?.();
  return { frames, frame, ends, began };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('a fill written band by band', () => {
  it('closes its dialog and ends once as failed when a band throws, its stroke taken back', async () => {
    const { run, calls } = fakeRun(4, 2);
    const { frame, ends, began } = await write(run);
    expect(began).toHaveBeenCalledOnce();
    frame();
    frame();
    expect(document.querySelector('dialog')).not.toBeNull();
    frame();
    expect(document.querySelector('dialog')).toBeNull();
    expect(ends).toEqual(['failed']);
    expect(calls).toEqual(['cancelled by the band', 'cancel']);
  });

  it('ends once as written after its last band, and as cancelled when closed before it', async () => {
    const written = fakeRun(2);
    const ending = await write(written.run);
    ending.frame();
    ending.frame();
    expect(ending.ends).toEqual(['written']);
    expect(written.calls).toEqual(['end']);

    const cancelled = fakeRun(3);
    const closing = await write(cancelled.run);
    closing.frame();
    document.querySelector('dialog')?.close();
    closing.frame();
    expect(closing.ends).toEqual(['cancelled']);
    expect(cancelled.calls).toEqual(['cancel']);
  });

  it('writes a fill of one band at once, without a dialog or a hold', async () => {
    const { run, calls } = fakeRun(1);
    const { ends, began } = await write(run);
    expect([ends, calls, began.mock.calls.length]).toEqual([['written'], ['end'], 0]);
    expect(document.querySelector('dialog')).toBeNull();
  });
});
