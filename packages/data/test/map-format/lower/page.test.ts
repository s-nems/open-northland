import { describe, expect, it } from 'vitest';
import type { Asset } from '../../../src/map-format/assets.js';
import type { BriefingDocument } from '../../../src/map-format/briefing.js';
import {
  editorPageClips,
  type LayoutPage,
  lowerPage,
  MAX_PAGE_PARAGRAPHS,
} from '../../../src/map-format/lower/page.js';
import type { StringsDocument } from '../../../src/map-format/strings.js';
import { callbackVoice } from '../../../src/schema/maps/briefing.js';

const header = { document: 'briefing', format: 1, map: 'wyspa' } as const;
const PICTURE = '0123456789abcdef';
const VOICE = 'fedcba9876543210';
const ASSETS: readonly Asset[] = [
  { id: PICTURE, type: 'image/png', bytes: 100, width: 320, height: 200 },
  { id: VOICE, type: 'audio/ogg', bytes: 100 },
];
const strings = (texts: StringsDocument['texts']): StringsDocument => ({
  header: { document: 'strings', format: 1, map: 'wyspa' },
  texts,
});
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
    const texts = strings({
      t1: { pol: 'Wstęp', eng: 'Introduction' },
      t2: { pol: 'Eryk przybił do brzegu.' },
    });
    const english = lowerPage(
      PAGE,
      { strings: texts, assets: ASSETS, clips: new Map([['pg3', [7]]]) },
      'eng',
    );
    expect(english.lang).toBe('pol');
    expect(english.blocks).toEqual([
      { kind: 'text', style: 'title', text: 'Introduction' },
      { kind: 'picture', file: `${PICTURE}.png`, width: 320, height: 200 },
      { kind: 'text', style: 'body', text: 'Eryk przybił do brzegu.' },
      { kind: 'callback', args: [2000, 7, 0] },
    ]);
    const voice = english.blocks.at(-1);
    expect(voice?.kind === 'callback' ? callbackVoice(english.lang, voice.args) : null).toEqual({
      lang: 'pol',
      id: 7,
    });
  });

  it('sets the body`s paragraphs apart by the empty lines between them, a line break kept inside one', () => {
    const texts = strings({ t1: {}, t2: { pol: '\nPierwszy\nwiersz\n\nDrugi\n \n\nTrzeci\n\n' } });
    const page = lowerPage(PAGE, { strings: texts, assets: [], clips: new Map() }, 'pol');
    expect(page.blocks).toEqual([
      { kind: 'text', style: 'body', text: 'Pierwszy\nwiersz' },
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'body', text: 'Drugi' },
      { kind: 'blank', lines: 2 },
      { kind: 'text', style: 'body', text: 'Trzeci' },
    ]);
    // No text at all reads in the reader's language.
    expect(lowerPage(PAGE, { strings: strings({}), assets: [], clips: new Map() }, 'ger').lang).toBe('ger');
  });

  it('sets each heading and paragraph in its own alignment and colour, in block order', () => {
    const texts = strings({ t1: { pol: 'Wstęp' }, t2: { pol: 'Pierwszy\n\nDrugi' }, t3: { pol: 'Koniec' } });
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
    expect(lowerPage(page, { strings: texts, assets: [], clips: new Map() }, 'pol').blocks).toEqual([
      { kind: 'text', style: 'body', text: 'Pierwszy', align: 'center', color: 'dimmed' },
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'body', text: 'Drugi', align: 'center', color: 'dimmed' },
      { kind: 'text', style: 'title', text: 'Wstęp', color: 'red' },
      { kind: 'blank', lines: 3 },
      { kind: 'text', style: 'title', text: 'Koniec', align: 'right' },
    ]);
  });

  it('sets no more paragraphs than the book holds, however many the text has', () => {
    const texts = strings({ t1: {}, t2: { pol: 'akapit\n\n'.repeat(150_000) } });
    const page = lowerPage(PAGE, { strings: texts, assets: [], clips: new Map() }, 'pol');
    expect(page.blocks.filter((block) => block.kind === 'text')).toHaveLength(MAX_PAGE_PARAGRAPHS);
  });
});

describe('the clips of editor pages', () => {
  it('numbers each voice block on from the largest clip a converted page names that a callback can', () => {
    const briefing: BriefingDocument = {
      header,
      pages: [
        { id: 'pg1', label: 'Nowa', layout: [{ kind: 'voice', assets: { pol: VOICE } }] },
        {
          id: 'pg2',
          label: 'Stara',
          converted: { eng: [{ kind: 'callback', args: [2000, 12, 0] }] },
          voices: { pol: { '9': VOICE, '99999999999999999999': VOICE } },
        },
        { id: 'pg3', label: 'Bez głosu', layout: [{ kind: 'title', text: 't1' }] },
        {
          id: 'pg4',
          label: 'Dwa głosy',
          layout: [
            { kind: 'voice', assets: { pol: VOICE } },
            { kind: 'voice', assets: { eng: VOICE } },
          ],
        },
      ],
    };
    expect([...editorPageClips(briefing)]).toEqual([
      ['pg1', [13]],
      ['pg4', [14, 15]],
    ]);
  });
});
