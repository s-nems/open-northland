import { callbackVoice } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { Asset } from '../../src/assets.js';
import {
  type BriefingVoices,
  briefingVoices,
  type LayoutPage,
  lowerBriefingPage,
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

  it('draws each view as the original pages do, a person`s by his group`s number, and none for a group it lacks', () => {
    const page: LayoutPage = {
      id: 'pg4',
      label: 'Widoki',
      layout: [
        { kind: 'view', shows: { kind: 'node', hx: 40, hy: 12 } },
        { kind: 'view', shows: { kind: 'person', group: 'gp7' } },
        { kind: 'view', shows: { kind: 'portrait', group: 'gp7' } },
        { kind: 'view', shows: { kind: 'portrait', group: 'gb8' } },
        { kind: 'view', shows: { kind: 'person', group: 'gp9' } },
      ],
    };
    const groups = [
      { id: 'gp7', kind: 'people' },
      { id: 'gb8', kind: 'buildings' },
    ] as const;
    const { blocks } = lowerPage(page, { texts: null, assets: [], voices: NO_VOICES, groups }, 'pol');
    expect(blocks).toEqual([
      { kind: 'icons', icons: [[1, 40, 12, 0]], align: 'center' },
      { kind: 'icons', icons: [[2, 7, 0, 0]], align: 'center' },
      { kind: 'icons', icons: [[0, 7, 0, 0]], align: 'center' },
    ]);
  });

  it('shows a film as its poster, naming the film for the book, and nothing for a film the map lacks', () => {
    const FILM = '00000000000000f1';
    const assets: readonly Asset[] = [
      ...ASSETS,
      { id: FILM, type: 'video/webm', bytes: 100, poster: PICTURE },
    ];
    const page: LayoutPage = {
      id: 'pg5',
      label: 'Film',
      layout: [
        { kind: 'film', asset: FILM },
        { kind: 'film', asset: PICTURE },
      ],
    };
    const { blocks } = lowerPage(page, { texts: null, assets, voices: NO_VOICES, groups: [] }, 'pol');
    expect(blocks).toEqual([
      { kind: 'picture', file: `${PICTURE}.png`, width: 320, height: 200, film: FILM },
    ]);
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

  it('sets each heading and paragraph in its own alignment and colour, in block order', () => {
    const texts = textsDocument({
      t1: { pol: 'Wstęp' },
      t2: { pol: 'Pierwszy\n\nDrugi' },
      t3: { pol: 'Koniec' },
    });
    const page: LayoutPage = {
      id: 'pg3',
      label: 'Wstęp',
      layout: [
        { kind: 'body', text: 't2', align: 'center', color: 'dimmed' },
        { kind: 'title', text: 't1', color: 'red' },
        { kind: 'blank', lines: 3 },
        { kind: 'title', text: 't3', align: 'right' },
      ],
    };
    expect(lowerPage(page, { texts, assets: [], voices: NO_VOICES, groups: [] }, 'pol').blocks).toEqual([
      { kind: 'text', style: 'body', text: 'Pierwszy', align: 'center', color: 'dimmed', role: 'prose' },
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'body', text: 'Drugi', align: 'center', color: 'dimmed', role: 'prose' },
      { kind: 'text', style: 'title', text: 'Wstęp', color: 'red' },
      { kind: 'blank', lines: 3 },
      { kind: 'text', style: 'title', text: 'Koniec', align: 'right' },
    ]);
  });

  it('tells the book which paragraph is prose, the signature and a spoken line, whatever its words say', () => {
    const texts = textsDocument({
      t1: { pol: 'by the river' },
      t2: { pol: 'Uwaga: wróg nadchodzi' },
      t3: { pol: ' Stworzone przez Eryka ' },
      t4: { eng: 'Eric' },
      t5: { pol: 'Płyniemy.' },
      t6: {},
    });
    const page: LayoutPage = {
      id: 'pg3',
      label: 'Wstęp',
      layout: [
        { kind: 'body', text: 't1' },
        { kind: 'body', text: 't2' },
        { kind: 'speech', speaker: 't4', text: 't5' },
        { kind: 'speech', speaker: 't6', text: 't5' },
        { kind: 'speech', speaker: 't4', text: 't6' },
        { kind: 'signature', text: 't3' },
      ],
    };
    const lowered = lowerPage(page, { texts, assets: [], voices: NO_VOICES, groups: [] }, 'pol');
    expect(lowered.blocks).toEqual([
      { kind: 'text', style: 'body', text: 'by the river', role: 'prose' },
      { kind: 'text', style: 'body', text: 'Uwaga: wróg nadchodzi', role: 'prose' },
      { kind: 'text', style: 'body', text: 'Płyniemy.', role: 'speech', speaker: 'Eric' },
      { kind: 'text', style: 'body', text: 'Płyniemy.', role: 'speech', speaker: '' },
      { kind: 'text', style: 'body', text: 'Stworzone przez Eryka', role: 'signature' },
    ]);
  });

  it('sets no more paragraphs than the book holds, however many the text has', () => {
    const texts = textsDocument({ t1: {}, t2: { pol: 'akapit\n\n'.repeat(150_000) } });
    const page = lowerPage(PAGE, { texts, assets: [], voices: NO_VOICES, groups: [] }, 'pol');
    expect(page.blocks.filter((block) => block.kind === 'text')).toHaveLength(MAX_PAGE_PARAGRAPHS);
  });
});

describe('a converted page in the mission book', () => {
  const groups = [
    { id: 'gp7', kind: 'people' },
    { id: 'gv3', kind: 'vehicles' },
    { id: 'gb5', kind: 'buildings' },
  ] as const;

  it('reads its named blocks as the hypertext blocks the original pages hold', () => {
    const briefing: BriefingDocument = {
      header,
      pages: [
        {
          id: 'pg2',
          label: 'Stara',
          converted: {
            pol: [
              { kind: 'paragraph', style: 'title', words: 'Wstęp', align: 'center', color: 'red' },
              { kind: 'blank', lines: 2 },
              { kind: 'picture', asset: PICTURE },
              { kind: 'voice', asset: VOICE },
              { kind: 'lookAt', hx: 40, hy: 12 },
              { kind: 'lookAtGroup', group: 'gp7' },
              { kind: 'lookAtGroup', group: 'gv3' },
              { kind: 'lookAtGroup', group: 'gb5' },
              {
                kind: 'views',
                views: [
                  { kind: 'node', hx: 4, hy: 6 },
                  { kind: 'person', group: 'gp7' },
                  { kind: 'portrait', group: 'gp7' },
                  { kind: 'empty' },
                ],
                align: 'center',
              },
            ],
          },
        },
      ],
    };
    const [page] = briefing.pages;
    if (page === undefined) throw new Error('no page');
    const voices = briefingVoices(briefing);
    const lowered = lowerBriefingPage(page, { texts: null, assets: ASSETS, voices, groups }, 'eng');
    expect(lowered).toEqual({
      lang: 'pol',
      blocks: [
        { kind: 'text', style: 'title', text: 'Wstęp', align: 'center', color: 'red' },
        { kind: 'blank', lines: 2 },
        { kind: 'picture', file: `${PICTURE}.png`, width: 320, height: 200 },
        { kind: 'callback', args: [2000, 1, 0] },
        { kind: 'callback', args: [1000, 40, 12] },
        { kind: 'callback', args: [1001, 7, 0] },
        { kind: 'callback', args: [1002, 3, 0] },
        { kind: 'callback', args: [1003, 5, 0] },
        {
          kind: 'icons',
          icons: [
            [1, 4, 6, 0],
            [2, 7, 0, 0],
            [0, 7, 0, 0],
            [36, 25, 0, 0],
          ],
          align: 'center',
        },
      ],
    });
    expect(voices.recordings).toEqual(new Map([['pol:1', VOICE]]));
  });

  it('reads none for a page that holds no blocks in any language', () => {
    const page: BriefingDocument['pages'][number] = { id: 'pg2', label: 'Pusta', converted: { pol: [] } };
    expect(lowerBriefingPage(page, { texts: null, assets: [], voices: NO_VOICES, groups }, 'pol')).toBe(null);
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
