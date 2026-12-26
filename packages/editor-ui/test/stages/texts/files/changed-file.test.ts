import type { Asset } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { changedFile } from '../../../../src/stages/texts/files/changed-file.js';

describe('what an undo changed in the list of files', () => {
  const poster: Asset = { id: 'poster', type: 'image/png', bytes: 1, width: 4, height: 3 };
  const voice: Asset = { id: 'voice', type: 'audio/ogg', bytes: 1 };
  const subtitles: Asset = { id: 'subtitles', type: 'text/vtt', bytes: 1 };
  const film: Asset = { id: 'film', type: 'video/webm', bytes: 1, poster: 'poster' };
  const subtitled: Asset = { ...film, subtitles: { pol: 'subtitles' } };

  it('leads to the file that came, to the place of one that went and to the name that changed', () => {
    expect(changedFile([poster], [poster, voice])).toEqual({ kind: 'row', id: 'voice' });
    expect(changedFile([poster, voice], [poster])).toEqual({ kind: 'place', at: 1 });
    expect(changedFile([poster, voice], [poster, { ...voice, label: 'Wstęp' }])).toEqual({
      kind: 'name',
      id: 'voice',
    });
    expect(changedFile([poster, voice], [poster, voice])).toEqual({ kind: 'place', at: 0 });
  });

  it('leads to a film for its poster and its subtitles, whose rows it stands for', () => {
    expect(changedFile([voice], [voice, poster, film])).toEqual({ kind: 'row', id: 'film' });
    expect(changedFile([poster, film], [poster, subtitled, subtitles])).toEqual({ kind: 'row', id: 'film' });
    expect(changedFile([poster, subtitled, subtitles], [poster, film])).toEqual({ kind: 'row', id: 'film' });
    expect(changedFile([poster, film, subtitles], [poster, film])).toEqual({ kind: 'place', at: 2 });
  });
});
