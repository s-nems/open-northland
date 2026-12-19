import { BriefingDocument, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript, thingsScript } from '../../../editor/test/fixtures/rules.js';
import { findThings, MAX_UNIT_ROWS } from '../../src/reads/things.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, FILES, withFilms } from '../support/agent-map.js';

const find = (args: unknown, ports = agentPorts()) => findThings(ports, createAgentSession(), args);
/** The rows of an answer, past its header and count. */
const rowsOf = (args: unknown, ports = agentPorts()) => find(args, ports).text.split('\n').slice(2);

describe('find_things', () => {
  it('reads an empty ids or kinds list as no filter', () => {
    expect(find({ ids: [], kinds: [] }).text).toBe(find({}).text);
  });

  it('prints one row per thing with its id, place, members and users', () => {
    expect(rowsOf({ scope: 'main', kinds: ['point', 'area', 'group', 'unit', 'signal'] })).toEqual([
      'main:p1 point "Plaża" at 10,12. used by main:r3, seat 1 plan',
      'main:a1 area "Wioska" at 20,22 range 5. used by main:r2',
      'main:a2 area at 30,32 range 8. used by seat 1 plan',
      'main:gp200 people group "Bjarni", 1 member of seat 0. used by main:r2, main:r3, seat 1 plan',
      'main:gb300 buildings group, 1 member of seat 1. used by nothing',
      'main:u1 person seat 0 carrier at 2,2, group main:gp200',
      'main:u2 building seat 1 viking hq of set viking at 4,4, group main:gb300',
      'main:u3 person seat 1 carrier at 6,6',
      'main:sg1 signal slot 1 "Atak", sent to seat 1. used by main:r2, seat 1 plan',
    ]);
  });

  it('lists a counter with its label, its start and the rules naming it, its objective counter among them', () => {
    const base = rulesScript();
    const folders = base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r4' ? { ...rule, objectiveCounter: 'ct1' } : rule)),
    }));
    const counters = [
      { id: 'ct1', label: 'Fale', start: 3 },
      { id: 'ct2', start: 0 },
    ];
    const script = ScriptDocument.parse({ ...base, counters, folders });
    const ports = agentPorts(agentMapPort(agentModel(script)));

    expect(rowsOf({ scope: 'main', ids: ['ct1'] }, ports)).toEqual([
      'main:ct1 counter "Fale" starting at 3. used by main:r4',
    ]);
    expect(rowsOf({ scope: 'main', kinds: ['counter'], unused: true }, ports)).toEqual([
      'main:ct2 counter starting at 0. used by nothing',
    ]);
  });

  it('shows what a tribute is: the text it opens with, its prices by rule and the rules reading its payment', () => {
    const ports = agentPorts(agentMapPort(agentModel(thingsScript())));
    expect(rowsOf({ scope: 'main', kinds: ['tribute'] }, ports)).toEqual([
      'main:tr1 tribute slot 1. Shown as "Witaj" (main:t1). Prices: 20 wood: main:r4. Payment read by main:r5. Opened by 1 rule, withdrawn by 1 rule.',
    ]);
    expect(rowsOf({ scope: 'main', kinds: ['tribute'], detail: 'full' }, ports)[0]).toContain(
      'Opened by main:r2. Withdrawn by main:r4.',
    );
  });

  it('reads chosen things in full: a text in every language, a page top down, a group with its name', () => {
    const model = agentModel();
    const { texts } = model.main;
    const written = TextsDocument.parse({ ...texts, texts: { t1: { pol: 'Witaj', eng: 'Welcome' } } });
    model.setDocument(null, 'texts', written, ['texts']);
    const ports = agentPorts(agentMapPort(model));
    expect(rowsOf({ scope: 'main', ids: ['t1', 'pg1'], detail: 'full' }, ports)).toEqual([
      'main:t1 text; also in eng (pass language). used by main:r2, main:r4, page main:pg1',
      '  pol: "Witaj"',
      ...rowsOf({ scope: 'main', ids: ['pg1'], detail: 'full' }, ports),
    ]);
    expect(rowsOf({ scope: 'main', ids: ['t1'], detail: 'full', language: 'all' }, ports)).toEqual([
      'main:t1 text. used by main:r2, main:r4, page main:pg1',
      '  pol: "Witaj"',
      '  eng: "Welcome"',
    ]);
    expect(rowsOf({ scope: 'main', ids: ['pg1'], detail: 'full', language: 'eng' }, ports)).toEqual([
      'Texts read in eng; a row in another language names it.',
      'main:pg1 page "Strona 1" (editor page); also in pol (pass language). used by main:r1',
      '  [0] title main:t1 "Welcome"',
    ]);
    const page = rowsOf({ scope: 'main', ids: ['pg1'], detail: 'full' }, ports);
    expect(page[0]).toBe(
      'main:pg1 page "Strona 1" (editor page); also in eng (pass language). used by main:r1',
    );
    expect(page.slice(1).every((line) => line.startsWith('  '))).toBe(true);
    expect(page.join('\n')).toContain('main:t1 "Witaj"');
    const refused = find({ scope: 'main', ids: ['t9'], language: 'ger' });
    expect(refused.text).toContain('unknownId  "t9" is no ');
    expect(refused.text).toContain('unknownLanguage  language "ger" is none of this map\'s: pol, or "all".');
  });

  it("reads a converted page's blocks by index, saying a replace rewrites them but for a paragraph's words", () => {
    const model = agentModel();
    const converted = {
      id: 'pg2',
      label: 'Kronika',
      converted: {
        pol: [
          { kind: 'paragraph', style: 'title', words: 'Kronika' },
          { kind: 'paragraph', style: 'body', words: 'Dawno temu.' },
        ],
      },
    };
    const { briefing } = model.main;
    const pages = BriefingDocument.parse({ ...briefing, pages: [...briefing.pages, converted] });
    model.setDocument(null, 'briefing', pages, ['texts']);
    expect(rowsOf({ scope: 'main', ids: ['pg2'], detail: 'full' }, agentPorts(agentMapPort(model)))).toEqual([
      'main:pg2 page "Kronika" (converted page: replace-only, but a patch writes one paragraph\'s words by its [index]) in pol. used by nothing',
      '  [0] title "Kronika"',
      '  [1] body "Dawno temu."',
    ]);
    const ports = agentPorts(agentMapPort(model));
    expect(rowsOf({ scope: 'main', ids: ['pg2'], blocks: [1] }, ports).slice(1)).toEqual([
      '  [1] body "Dawno temu."',
    ]);
    expect(rowsOf({ scope: 'main', ids: ['pg2'], blocks: { from: 0, to: 0 } }, ports).slice(1)).toEqual([
      '  [0] title "Kronika"',
    ]);
    const wide = { from: 1, to: Number.MAX_SAFE_INTEGER };
    expect(rowsOf({ scope: 'main', ids: ['pg2'], blocks: wide }, ports).slice(1)).toEqual([
      '  [1] body "Dawno temu."',
    ]);
    expect(find({ scope: 'main', text_like: 'temu' }, ports).text.split('\n').slice(2)).toEqual([
      'main:pg2 block 1 pol: "Dawno temu."',
    ]);
    const json = rowsOf({ scope: 'main', ids: ['pg2'], detail: 'json' }, ports);
    expect(json[1]).toMatch(/^ {2}etag \S+$/);
    expect(json[2]).toBe(`  json ${JSON.stringify({ label: 'Kronika', converted: converted.converted })}`);
  });

  it('finds a phrase in texts and page bodies in any language, with an excerpt around it', () => {
    const model = agentModel();
    const { texts } = model.main;
    const written = TextsDocument.parse({
      ...texts,
      texts: { t1: { pol: 'Witaj w dolinie', eng: 'Welcome to the valley' }, t2: { pol: 'Bywaj' } },
    });
    model.setDocument(null, 'texts', written, ['texts']);
    const ports = agentPorts(agentMapPort(model));
    expect(find({ scope: 'main', text_like: 'VALLEY' }, ports).text.split('\n').slice(1)).toEqual([
      '2 texts and pages hold "VALLEY". Read one whole with ids and detail "full".',
      'main:t1 text: eng "Welcome to the valley"',
      'main:pg1 block 0 (text main:t1) eng: "Welcome to the valley"',
    ]);
  });

  it("says a text nothing names repeats the map's own title, which the map never reads from it", () => {
    const model = agentModel();
    const { texts } = model.main;
    model.setDocument(
      null,
      'texts',
      TextsDocument.parse({ ...texts, texts: { ...texts.texts, t9: { pol: 'Dolina' } } }),
      ['texts'],
    );
    expect(rowsOf({ scope: 'main', ids: ['t9'] }, agentPorts(agentMapPort(model)))).toEqual([
      'main:t9 text "Dolina". used by nothing (its words repeat the map\'s title, which the map holds in its own field and never reads from here)',
    ]);
  });

  it("finds a group by its name's text and prints that name", () => {
    const model = agentModel();
    const { script } = model.main;
    const named = ScriptDocument.parse({
      ...script,
      groups: script.groups.map((group) => (group.id === 'gp200' ? { ...group, name: 't1' } : group)),
    });
    model.setDocument(null, 'script', named, ['rules']);
    const rows = rowsOf(
      { scope: 'main', kinds: ['group'], label_like: 'witaj' },
      agentPorts(agentMapPort(model)),
    );
    expect(rows).toEqual([
      'main:gp200 people group "Bjarni" named "Witaj" (main:t1), 1 member of seat 0. used by main:r2, main:r3, seat 1 plan',
    ]);
  });

  it('quotes a text in the main language and names the map languages it lacks', () => {
    const model = agentModel();
    const { texts } = model.main;
    const written = TextsDocument.parse({
      ...texts,
      texts: { t1: { pol: 'Witaj' }, t2: { pol: 'Bywaj', eng: 'Farewell' } },
    });
    model.setDocument(null, 'texts', written, ['texts']);
    expect(rowsOf({ scope: 'main', kinds: ['text'] }, agentPorts(agentMapPort(model)))).toEqual([
      'main:t1 text "Witaj", missing eng. used by main:r2, main:r4, page main:pg1',
      'main:t2 text "Bywaj". used by nothing',
    ]);
  });

  it('filters by seat, distance, label and what a rule names', () => {
    expect(rowsOf({ scope: 'main', seat: 1 })).toEqual([
      'main:gb300 buildings group, 1 member of seat 1. used by nothing',
      'main:u2 building seat 1 viking hq of set viking at 4,4, group main:gb300',
      'main:u3 person seat 1 carrier at 6,6',
    ]);
    const near = rowsOf({ scope: 'main', within: { node: '5,5', distance: 2 } });
    expect(near.map((row) => row.split(' ')[0])).toEqual(['main:gb300', 'main:u2', 'main:u3']);
    const kinds = find({ scope: 'main', kinds: ['group', 'signal'], within: { node: '5,5', distance: 2 } });
    expect(kinds.text).toContain('within left out every signal: they stand nowhere on the map.');
    expect(rowsOf({ scope: 'main', label_like: 'wIOS' })).toEqual([
      'main:a1 area "Wioska" at 20,22 range 5. used by main:r2',
    ]);
    const named = rowsOf({ scope: 'main', uses_of: 'main:r2' }).map((row) => row.split(' ')[0]);
    expect(named).toEqual(['main:a1', 'main:gp200', 'main:sg1', 'main:tr1', 'main:t1']);
  });

  it('prints a route with its nodes in walking order, found within reach of any node and by the rule naming it', () => {
    const base = rulesScript();
    const route = {
      id: 'rt1',
      kind: 'route',
      label: 'Droga',
      nodes: [
        { hx: 2, hy: 1 },
        { hx: 40, hy: 30 },
      ],
    };
    const march = { kind: 'sendGroup', group: 'gp200', destination: 'rt1' };
    const folders = base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) =>
        rule.id === 'r1' ? { ...rule, actions: [...rule.actions, march] } : rule,
      ),
    }));
    const script = ScriptDocument.parse({ ...base, places: [...base.places, route], folders });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const row = 'main:rt1 route "Droga" through 2,1 -> 40,30 (2 nodes). used by main:r1';

    expect(rowsOf({ scope: 'main', kinds: ['route'] }, ports)).toEqual([row]);
    expect(
      rowsOf({ scope: 'main', kinds: ['route'], within: { node: '41,30', distance: 1 } }, ports),
    ).toEqual([row]);
    expect(
      find({ scope: 'main', kinds: ['route'], within: { node: '20,15', distance: 3 } }, ports).text,
    ).not.toContain('main:rt1');
    expect(rowsOf({ scope: 'main', uses_of: 'main:r1' }, ports).map((each) => each.split(' ')[0])).toContain(
      'main:rt1',
    );
  });

  it('finds what nothing names, a group with members left out', () => {
    expect(rowsOf({ scope: 's1', unused: true })).toEqual([
      's1:pg1 page "Strona 1" (editor page). used by nothing',
    ]);
  });

  it('counts a briefing page that shows a group or moves the view to it as a user of the group', () => {
    const base = rulesScript();
    const groups = [...base.groups, { id: 'gp201', kind: 'people' }, { id: 'gv1', kind: 'vehicles' }];
    const model = agentModel(ScriptDocument.parse({ ...base, groups }));
    const { briefing } = model.main;
    const shown = {
      id: 'pg2',
      label: 'Widok',
      layout: [{ kind: 'view', shows: { kind: 'portrait', group: 'gp201' } }],
    };
    const looked = {
      id: 'pg3',
      label: 'Kronika',
      converted: { pol: [{ kind: 'lookAtGroup', group: 'gv1' }] },
    };
    const pages = BriefingDocument.parse({ ...briefing, pages: [...briefing.pages, shown, looked] });
    model.setDocument(null, 'briefing', pages, ['texts']);
    const ports = agentPorts(agentMapPort(model));
    expect(rowsOf({ scope: 'main', ids: ['gp201', 'gv1'] }, ports)).toEqual([
      'main:gp201 people group, 0 members. used by page main:pg2',
      'main:gv1 vehicles group, 0 members. used by page main:pg3',
    ]);
    expect(rowsOf({ scope: 'main', kinds: ['group'], unused: true }, ports)).toEqual([]);
  });

  it("lists the map's files from any scope, with what each scope uses them for, and a page's film by name", () => {
    const base = rulesScript();
    const play = {
      id: 'r9',
      require: 'all',
      conditions: [],
      actions: [{ kind: 'playVideo', seat: 'every', film: FILES.film }],
    };
    const folders = base.folders.map((folder, at) =>
      at === 0 ? { ...folder, rules: [...folder.rules, play] } : folder,
    );
    const model = withFilms(agentModel(ScriptDocument.parse({ ...base, folders })));
    const { briefing } = model.main;
    const pages = briefing.pages.map((page) =>
      'layout' in page ? { ...page, layout: [...page.layout, { kind: 'film', asset: FILES.film }] } : page,
    );
    model.setDocument(null, 'briefing', BriefingDocument.parse({ ...briefing, pages }), ['assets']);
    const ports = agentPorts(agentMapPort(model));
    const film = `${FILES.film} film "Intro", 1.5 MiB, poster ${FILES.poster}, subtitles eng. used by page main:pg1, main:r9`;
    const unnamed = `${FILES.unnamedFilm} film no. 4, 1.5 MiB, poster ${FILES.poster}, no subtitles. used by nothing`;

    expect(rowsOf({ scope: 's1', kinds: ['file'] }, ports)).toEqual([
      film,
      `${FILES.poster} picture no. 2, 2.0 KiB, 320x180 px. used by film ${FILES.film}'s poster, film ${FILES.unnamedFilm}'s poster`,
      `${FILES.subtitles} subtitles no. 3, 300 B. used by film ${FILES.film}'s eng subtitles`,
      unnamed,
    ]);
    expect(rowsOf({ scope: 'main', uses_of: 'r9' }, ports)).toEqual([film]);
    expect(rowsOf({ scope: 'main', kinds: ['file'], unused: true }, ports)).toEqual([unnamed]);
    expect(rowsOf({ scope: 'main', ids: [FILES.unnamedFilm] }, ports)).toEqual([unnamed]);
    expect(rowsOf({ scope: 'main', ids: ['pg1'], detail: 'full' }, ports).at(-1)).toBe(
      `  [1] film "Intro" (${FILES.film})`,
    );
  });

  it('counts units by seat and kind past its threshold and says how to narrow', () => {
    const ports = agentPorts(agentMapPort(agentModel(largeScript(), { subMaps: false })));
    const lines = find({ kinds: ['unit'] }, ports).text.split('\n');
    expect(lines[2]).toMatch(
      new RegExp(`^2422 units match, more than ${MAX_UNIT_ROWS}: .*Narrow with seat, within or label_like`),
    );
    expect(lines.slice(3)).toEqual([
      'seat 0 person carrier: 808',
      'seat 1 person carrier: 807',
      'seat 2 person carrier: 807',
    ]);
    const few = find({ kinds: ['unit'], within: { node: { hx: 10, hy: 3 }, distance: 1 } }, ports).text.split(
      '\n',
    );
    expect(few[2]).toMatch(/^u\d+ person seat \d carrier at \d+,\d+, group gp\d+$/);
  });

  it('refuses a uses_of that is no rule, and an id of a kind it does not list with the tool that reads it', () => {
    const reply = find({ scope: 'main', uses_of: 'gp9' });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('unknownId  "gp9" is no rule id of this scope. Nearest: main:');
    expect(find({ scope: 'main', uses_of: 'gp200' }).text).toContain(
      'otherKind  "gp200" is a group, not a rule; find_things ids reads it.',
    );
    expect(find({ scope: 'main', ids: ['untaggedPeople'] }).text).toContain(
      'unknownId  "untaggedPeople" names no stored thing but the people never given a group; read_script where {"<group field>": "untaggedPeople"} lists the lines naming it.',
    );
    expect(find({ scope: 'main', ids: ['r1'] }).text).toContain(
      'otherKind  "r1" is a rule, which this does not take; read_script ids reads it.',
    );
  });

  it('names the forms a seat, a node and a block filter take when one fits none', () => {
    const lines = find({ scope: 'main', seat: 'every', within: { node: 'a,b', distance: 1 }, blocks: 'all' })
      .text.split('\n')
      .slice(2, 5);
    expect(lines).toEqual([
      'badArgument  seat: a seat is a number from 0, or "wild" for wild animals.',
      'badArgument  within.node: a node is "hx,hy", {"hx": n, "hy": n}, {"x": n, "y": n}, [hx, hy] or {"node": "hx,hy"}.',
      'badArgument  blocks: blocks are a list of block indexes, [145], or a range, {"from": 140, "to": 150}.',
    ]);
  });
});
