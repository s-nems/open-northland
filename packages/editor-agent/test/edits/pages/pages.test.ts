import { BriefingDocument, MAX_TEXT_CHARS, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

/** The fixture map written in Polish and English, its page pg1 an editor page titled by t1, and pg2 a
 *  converted page written in Polish only. */
function pagePorts(): TestPorts {
  const model = agentModel(rulesScript(), { subMaps: false });
  const texts = TextsDocument.parse({ ...model.main.texts, texts: { t1: { pol: 'Witaj', eng: 'Hello' } } });
  model.setDocument(null, 'texts', texts, ['texts']);
  const converted = {
    id: 'pg2',
    label: 'Kronika',
    converted: {
      pol: [
        { kind: 'paragraph', style: 'title', words: 'Kronika' },
        { kind: 'blank', lines: 1 },
        { kind: 'paragraph', style: 'body', words: 'Dawno temu.' },
      ],
    },
  };
  const { briefing } = model.main;
  model.setDocument(
    null,
    'briefing',
    BriefingDocument.parse({ ...briefing, pages: [...briefing.pages, converted] }),
    ['texts'],
  );
  return agentPorts(agentMapPort(model));
}

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[], note = 'Pages') =>
  applyEdits(ports, createAgentSession(), { note, ops });

const pageOf = (map: MapPort, id: string) => map.model.main.briefing.pages.find((page) => page.id === id);

describe('apply_edits pages', () => {
  it('fixes one sentence of an editor page in one language, guarded by the words it holds', async () => {
    const ports = pagePorts();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      {
        op: 'patch',
        type: 'page',
        id: 'pg1',
        value: { blocks: [{ index: 0, language: 'eng', expect: 'Hello', words: 'Welcome' }] },
      },
    ]);

    expect(reply.isError).toBe(false);
    expect(map.model.main.texts.texts.t1).toEqual({ pol: 'Witaj', eng: 'Welcome' });
    expect(reply.text).toMatch(/\npg1 \[0\] eng "Hello" -> "Welcome" \| etag [0-9a-f]{12}\n/);
    expect(map.history.undo()).not.toBeNull();
    expect(map.model.main.texts.texts.t1).toEqual({ pol: 'Witaj', eng: 'Hello' });
  });

  it('refuses a block edit without expect or if_match, and one whose expect is not the words held', async () => {
    const ports = pagePorts();
    const blank = await apply(ports, [
      { op: 'patch', type: 'page', id: 'pg1', value: { blocks: [{ index: 0, words: 'Hej' }] } },
    ]);
    const wrong = await apply(ports, [
      { op: 'patch', type: 'page', id: 'pg1', value: { blocks: [{ index: 3, expect: 'x', words: 'Hej' }] } },
      {
        op: 'patch',
        type: 'page',
        id: 'pg2',
        value: { blocks: [{ index: 2, expect: 'Dawno', words: 'Hej' }] },
      },
    ]);

    expect(blank.text).toContain(
      'ops[0].value.blocks[0].expect  missingField  expect is needed without if_match: the words block 0 holds in pol now, "Witaj".',
    );
    expect(wrong.text).toContain('ops[0].value.blocks[0].index  noLine  got 3; pg1 holds 1 blocks, 0 to 0.');
    expect(wrong.text).toContain(
      'ops[1].value.blocks[0].expect  lineMismatch  block 2 of pg2 reads "Dawno temu." in pol, not the words expect gives.',
    );
  });

  it('starts a converted page in a language it lacks and writes one paragraph, reporting the rest missing', async () => {
    const ports = pagePorts();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      {
        op: 'patch',
        type: 'page',
        id: 'pg2',
        value: { blocks: [{ index: 2, language: 'eng', expect: '', words: 'Long ago.' }] },
      },
    ]);

    expect(reply.isError).toBe(false);
    const page = pageOf(map, 'pg2');
    expect(page !== undefined && 'converted' in page ? page.converted.eng : undefined).toEqual([
      { kind: 'paragraph', style: 'title', words: '' },
      { kind: 'blank', lines: 1 },
      { kind: 'paragraph', style: 'body', words: 'Long ago.' },
    ]);
    expect(reply.text).toContain('note: pg2 missing eng (1 paragraph).');
  });

  it('refuses words a paragraph cannot hold, never clipping them', async () => {
    const ports = pagePorts();
    const block = (index: number, language: string, expect: string, words: string) => ({
      index,
      language,
      expect,
      words,
    });

    const reply = await apply(ports, [
      {
        op: 'patch',
        type: 'page',
        id: 'pg2',
        value: {
          blocks: [
            block(0, 'pol', 'Kronika', ''),
            block(2, 'pol', 'Dawno temu.', 'Raz.\n\nDwa.'),
            block(2, 'eng', '', 'x'.repeat(MAX_TEXT_CHARS + 1)),
            block(2, 'deu', '', 'Es war einmal.'),
            block(1, 'pol', '', 'Pusto'),
          ],
        },
      },
    ]);

    expect(reply.text.split('\n').slice(2)).toEqual([
      "ops[0].value.blocks[0].words  invalidValue  got no words in pol, the map's main language, which every paragraph holds.",
      'ops[0].value.blocks[1].words  emptyLine  got an empty line inside the words. One paragraph is one block: write two blocks for two paragraphs.',
      `ops[0].value.blocks[2].words  tooLong  got ${MAX_TEXT_CHARS + 1} characters. A paragraph holds at most ${MAX_TEXT_CHARS} in each language.`,
      'ops[0].value.blocks[3].language  unknownLanguage  got "deu". The map is written in pol, eng.',
      'ops[0].value.blocks[4].index  invalidValue  block 1 of pg2 is a blank in pol; only a paragraph holds words.',
    ]);
  });

  it('creates an editor page a rule shows in the same batch, its label made unique, as one undo step', async () => {
    const ports = pagePorts();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      {
        op: 'create',
        type: 'page',
        as: '$news',
        value: {
          label: 'Kronika',
          layout: [
            { kind: 'title', text: { pol: 'Wieści', eng: 'News' } },
            { kind: 'body', text: { pol: 'Wróg nadchodzi.' } },
            { kind: 'blank', lines: 2 },
          ],
        },
      },
      { op: 'add_lines', id: 'r2', actions: [{ kind: 'showPage', page: '$news', current: false }] },
    ]);

    expect(reply.isError).toBe(false);
    expect(pageOf(map, 'pg3')).toEqual({
      id: 'pg3',
      label: 'Kronika (2)',
      layout: [
        { kind: 'title', text: 't2' },
        { kind: 'body', text: 't3' },
        { kind: 'blank', lines: 2 },
      ],
    });
    expect(reply.text).toMatch(
      /\npg3 page "Kronika \(2\)" \(editor page\): title t2, body t3, blank \| new \| etag/,
    );
    expect(reply.text).toContain(
      'note: pg3: another page is labelled "Kronika", so this one reads "Kronika (2)".',
    );
    expect(reply.text).toContain('note: t3 missing eng.');
    expect(map.history.undo()).not.toBeNull();
    expect(pageOf(map, 'pg3')).toBeUndefined();
  });

  it('refuses a block naming a text the scope lacks, or words not written per language', async () => {
    const reply = await apply(pagePorts(), [
      {
        op: 'create',
        type: 'page',
        value: {
          label: 'Kronika',
          layout: [
            { kind: 'title', text: 't99' },
            { kind: 'body', text: 'Wąż czeka.' },
          ],
        },
      },
    ]);
    expect(reply.text.split('\n').slice(2)).toEqual([
      expect.stringMatching(
        /^ops\[0\]\.value\.layout\[0\]\.text {2}unknownId {2}got "t99"\. Nearest texts: /,
      ),
      'ops[0].value.layout[1].text  invalidValue  got "Wąż czeka.". text takes a text id "t<n>", or its words inline: {"<language>": "..."} in the map\'s languages, or a $name.',
    ]);
  });

  it('replaces a page in its own form only, with if_match', async () => {
    const ports = pagePorts();
    const map = mapOf(ports);
    const unguarded = await apply(ports, [
      { op: 'replace', type: 'page', id: 'pg2', value: { label: 'Kronika', layout: [] } },
    ]);
    expect(unguarded.text).toContain(
      'ops[0].if_match  missingField  a replace needs the etag pg2 was read with.',
    );
    const etag = /etag ([0-9a-f]{12})/.exec(unguarded.text)?.[1];

    const other = await apply(ports, [
      { op: 'replace', type: 'page', id: 'pg2', if_match: etag, value: { label: 'Kronika', layout: [] } },
    ]);
    const done = await apply(ports, [
      {
        op: 'replace',
        type: 'page',
        id: 'pg2',
        if_match: etag,
        value: {
          label: 'Dzieje',
          converted: { pol: [{ kind: 'paragraph', style: 'body', words: 'Koniec.' }] },
        },
      },
    ]);

    expect(other.text).toContain(
      'ops[0].value.layout  invalidValue  pg2 is a converted page; a replace keeps its form, so write converted.',
    );
    expect(done.isError).toBe(false);
    expect(pageOf(map, 'pg2')).toEqual({
      id: 'pg2',
      label: 'Dzieje',
      converted: { pol: [{ kind: 'paragraph', style: 'body', words: 'Koniec.' }] },
    });
    expect(done.text).toContain('note: pg2 missing eng (1 paragraph).');
  });

  it('refuses deleting a page a rule shows, naming the rule, until the op removes those lines', async () => {
    const ports = pagePorts();
    const map = mapOf(ports);

    const refused = await apply(ports, [{ op: 'delete', type: 'page', id: 'pg1' }]);
    const applied = await apply(ports, [{ op: 'delete', type: 'page', id: 'pg1', uses: 'remove_lines' }]);

    expect(refused.text).toContain('ops[0].id  inUse  pg1 is named by r1 (showPage).');
    expect(applied.isError).toBe(false);
    expect(pageOf(map, 'pg1')).toBeUndefined();
    expect(applied.text.split('\n').slice(2, 4)).toEqual([
      expect.stringMatching(/^r1 lines naming pg1 removed \| etag [0-9a-f]{12}$/),
      'pg1 deleted',
    ]);
  });

  it('refuses a view of a group the scope lacks and a file the map lacks, with the nearest ones', async () => {
    const ports = pagePorts();
    const before = mapOf(ports).model.main.briefing;
    const reply = await apply(ports, [
      {
        op: 'create',
        type: 'page',
        value: {
          label: 'Widok',
          layout: [
            { kind: 'view', shows: { kind: 'person', group: 'gp99' } },
            { kind: 'picture', asset: '0123456789abcdef' },
          ],
        },
      },
    ]);
    expect(reply.text.split('\n').slice(2)).toMatchInlineSnapshot(`
      [
        "ops[0].value.layout[0].shows.group  unknownId  got "gp99". Nearest people groups: gp200 "Bjarni".",
        "ops[0].value.layout[1].asset  unknownId  got "0123456789abcdef". The map has no picture file, and apply_edits adds none: the author adds files in the editor.",
      ]
    `);
    expect(mapOf(ports).model.main.briefing).toBe(before);
  });
});
