// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  droppedLocalInput,
  localFilePicker,
  pickedFolder,
} from '../../../src/content/local-import/picker.js';

function picked(path: string): File {
  const file = new File(['map'], path.split('/').at(-1) ?? 'map.dat');
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('local map input', () => {
  it('preserves paths below the selected folder and excludes unrelated files', () => {
    const map = picked('Paczka/Wyspa/map.dat');
    const folder = pickedFolder([map, picked('Paczka/readme.txt')]);
    expect(folder).toEqual({ kind: 'folder', name: 'Paczka', files: [{ path: 'Wyspa/map.dat', file: map }] });
  });

  it('keeps the files of a map in the map format', () => {
    const id = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
    const names = [`${id}.meta.json`, `${id}.terrain.json`, `${id}.asset-0123456789abcdef.png`];
    const folder = pickedFolder(
      [...names, `${id}.map.png`, 'Versions/1.zip'].map((n) => picked(`Wyspa/${n}`)),
    );
    expect(folder.kind === 'folder' && folder.files.map((item) => item.path)).toEqual([...names].sort());
  });

  it('resets the file input so the same file can be selected again', () => {
    const receive = vi.fn();
    const failure = vi.fn();
    const input = localFilePicker(false, receive, failure);
    Object.defineProperty(input, 'files', { value: [new File(['archive'], 'map.zip')] });
    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new Event('change'));
    expect(receive).toHaveBeenCalledTimes(2);
    expect(failure).not.toHaveBeenCalled();
    expect(input.value).toBe('');
  });

  it('reads every batch of a dropped directory and obeys cancellation', async () => {
    const file = new File(['map'], 'map.dat');
    const entry = {
      name: 'map.dat',
      isFile: true,
      isDirectory: false,
      file: (resolve: (file: File) => void) => resolve(file),
    };
    let batches = 0;
    const directory = {
      name: 'folder',
      isDirectory: true,
      isFile: false,
      createReader: () => ({
        readEntries: (resolve: (entries: unknown[]) => void) => resolve(batches++ === 0 ? [entry] : []),
      }),
    };
    const transfer = {
      items: [{ kind: 'file', webkitGetAsEntry: () => directory }],
    } as unknown as DataTransfer;
    expect(await droppedLocalInput(transfer, new AbortController().signal)).toEqual({
      kind: 'folder',
      name: 'folder',
      files: [{ path: 'map.dat', file }],
    });
    const abort = new AbortController();
    abort.abort();
    await expect(droppedLocalInput(transfer, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(batches).toBe(2);
  });
});
