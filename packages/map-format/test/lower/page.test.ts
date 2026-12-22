import { callbackVoice } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { Asset } from '../../src/assets.js';
import {
  type BriefingVoices,
  briefingVoices,
  type LayoutPage,
  lowerPage,
  MAX_PAGE_PARAGRAPHS,
} from '../../src/lower/page.js';
import type { BriefingDocument } from '../../src/texts/briefing.js';
import type { TextsDocument } from '../../src/texts/document.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';

const header = { document: 'briefing', format: MAP_FORMAT_VERSION, map: 'wyspa' } as const;
const PICTURE = '0123456789abcdef';
const VOICE = 'fedcba9876543210';
const ASSETS: readonly Asset[] = [
  { id: PICTURE, type: 'image/png', bytes: 100, width: 320, height: 200 },
  { id: VOICE, type: 'audio/ogg', bytes: 100 },
];
const textsDocument = (texts: TextsDocument['texts']): TextsDocument => ({
  header: { document: 'texts', format: MAP_FORMAT_VERSION, map: 'wyspa' },
  texts,
});
/** Voices that number each editor page's voice blocks from `first`. */
const clipsFrom = (first: number): BriefingVoices => ({
  clips: (_page, language) => (language === null ? [first] : []),
  recordings: new Map(),
});
const NO_VOICES = briefingVoices({ pages: [] });
const PAGE: LayoutPage = {
  id: 'pg3',
  label: 'Wstęp',
  layout: [
    { kind: 'title', text: 't1' },
    { kind: 'picture', asset: PICTURE },
    { kind: 'body', text: 't2' },
    { kind: 'voice', assets: { pol: VOICE } },
  ],
};

describe('an editor page in the mission book', () => {
  it('reads each text along the reader`s order and reads in the language of its body', () => {
    const texts = textsDocument({
      t1: { pol: 'Wstęp', eng: 'Introduction' },
      t2: { pol: 'Eryk przybił do brzegu.' },
    });
    const english = lowerPage(PAGE, { texts, assets: ASSETS, voices: clipsFrom(7), groups: [] }, 'eng');
    expect(english.lang).toBe('pol');
    expect(english.blocks).toEqual([
      { kind: 'text', style: 'title', text: 'Introduction' },
      { kind: 'picture', file: `${PICTURE}.png`, width: 320, height: 200 },
      { kind: 'text', style: 'body', text: 'Eryk przybił do brzegu.', role: 'prose' },
      { kind: 'callback', args: [2000, 7, 0] },
    ]);
    const voice = english.blocks.at(-1);
    expect(voice?.kind === 'callback' ? callbackVoice(english.lang, voice.args) : null).toEqual({
      lang: 'pol',
      id: 7,
    });
  });

  it('sets the body`s paragraphs apart by the empty lines between them, a line break kept inside one', () => {
    const texts = textsDocument({ t1: {}, t2: { pol: '\nPierwszy\nwiersz\n\nDrugi\n \n\nTrzeci\n\n' } });
    const page = lowerPage(PAGE, { texts, assets: [], voices: NO_VOICES, groups: [] }, 'pol');
    expect(page.blocks).toEqual([
      { kind: 'text', style: 'body', text: 'Pierwszy\nwiersz', role: 'prose' },
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'body', text: 'Drugi', role: 'prose' },
      { kind: 'blank', lines: 2 },
      { kind: 'text', style: 'body', text: 'Trzeci', role: 'prose' },
    ]);
    // No text at all reads in the reader's language.
    expect(
      lowerPage(PAGE, { texts: textsDocument({}), assets: [], voices: NO_VOICES, groups: [] }, 'ger').lang,
    ).toBe('ger');
  });

  it('sets no more paragraphs than the book holds, however many the text has', () => {
    const texts = textsDocument({ t1: {}, t2: { pol: 'akapit\n\n'.repeat(150_000) } });
    const page = lowerPage(PAGE, { texts, assets: [], voices: NO_VOICES, groups: [] }, 'pol');
    expect(page.blocks.filter((block) => block.kind === 'text')).toHaveLength(MAX_PAGE_PARAGRAPHS);
  });
});

describe('the clips of a briefing', () => {
  it('numbers one clip per recording converted pages play, and one per other voice block, in page order', () => {
    const OTHER = '0011223344556677';
    const briefing: BriefingDocument = {
      header,
      pages: [
        { id: 'pg1', label: 'Nowa', layout: [{ kind: 'voice', assets: { pol: VOICE, eng: OTHER } }] },
        {
          id: 'pg2',
          label: 'Stara',
          converted: {
            pol: [{ kind: 'voice', asset: VOICE }, { kind: 'voice' }],
            eng: [{ kind: 'voice', asset: VOICE }],
          },
        },
        { id: 'pg3', label: 'Bez głosu', layout: [{ kind: 'title', text: 't1' }] },
        { id: 'pg4', label: 'Też stara', converted: { pol: [{ kind: 'voice', asset: VOICE }] } },
      ],
    };
    const voices = briefingVoices(briefing);
    expect(voices.clips('pg1', null)).toEqual([1]);
    expect(voices.clips('pg2', 'pol')).toEqual([2, 3]);
    expect(voices.clips('pg2', 'eng')).toEqual([2]);
    expect(voices.clips('pg4', 'pol')).toEqual([2]);
    expect(voices.clips('pg3', null)).toEqual([]);
    expect(voices.recordings).toEqual(
      new Map([
        ['pol:1', VOICE],
        ['eng:1', OTHER],
        ['pol:2', VOICE],
        ['eng:2', VOICE],
      ]),
    );
  });
});
