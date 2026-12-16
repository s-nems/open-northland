import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_SECTIONS,
  DEFAULT_CATALOGUE_LIMIT,
  renderCatalogueHits,
  searchCatalogue,
} from '../../src/catalogue/index.js';
import { ENTITY_TYPES } from '../../src/edits/engine.js';
import { agentPorts } from '../support/agent-map.js';

const ports = agentPorts();
const names = (query: Parameters<typeof searchCatalogue>[1]) =>
  searchCatalogue(ports, query).hits.map((hit) => hit.name);

describe('searchCatalogue', () => {
  it('puts a kind named whole first, also one with a stop word in its name', () => {
    expect(names({ query: 'spawnPeople' })[0]).toBe('spawnPeople');
    expect(names({ query: 'buildingInArea' })[0]).toBe('buildingInArea');
  });

  it.each([
    ['if_match', 'ifMatch'],
    ['line ops', 'lineOps'],
    ['set_fields', 'lineOps'],
    ['add_condition', 'planOps'],
    ['$name', 'names'],
    ['reachable_from', 'anchors'],
    ['label_like', 'filters'],
    ['detail flow', 'details'],
    ['dry_run', 'ops'],
  ])('finds the concept a tool description points to by %s', (query, concept) => {
    expect(names({ query, in: 'concepts' })[0]).toBe(concept);
  });

  it('prints the entries a query names whole in full and the others by name', () => {
    const text = renderCatalogueHits(searchCatalogue(ports, { query: 'spawnPeople' }));
    expect(text).toMatch(/\nAlso with its words: concept spawns, [^\n]+ and \d+ more; ask one by name\.\n/);
    expect(text).not.toContain('more not shown');
  });

  it('answers every kind the query names whole first, in its order, past the limit', () => {
    const query = 'showInfoText clearInfoLine timePassed spawnPeople setStance winMatch';
    const hits = searchCatalogue(ports, { query }).hits;
    const exact = hits.filter((hit) => query.split(' ').includes(hit.name));
    expect(hits.slice(0, exact.length)).toEqual(exact);
    expect([...new Set(exact.map((hit) => hit.name))]).toEqual([
      'showInfoText',
      'clearInfoLine',
      'timePassed',
      'spawnPeople',
      'setStance',
      'winMatch',
    ]);
  });

  it('prints a recipe with its params, a recipe op to send and its limits, and notes where a sentence counts from one', () => {
    const recipes = renderCatalogueHits(
      searchCatalogue(ports, { query: 'attackWaves', in: 'recipes' }),
    ).split('\n');
    expect(recipes[1]).toMatch(/^recipe attackWaves: /);
    expect(recipes[2]).toMatch(/^ {2}params: \{attacker: seat; /);
    expect(recipes[3]).toMatch(/^ {2}example: \{"op":"recipe","recipe":"attackWaves","params":\{/);
    expect(recipes[4]).toContain('Every wave brings the same troops');
    expect(recipes.join('\n')).toContain('recipe op, one op of apply_edits');
    const level = searchCatalogue(ports, { query: 'setBuildingLevel' }).hits[0];
    expect(level?.notes).toContain(
      'level counts from 0 in JSON; a sentence counts it from 1, so 0 reads "1".',
    );
  });

  it('writes the group legend with its article', () => {
    const legend = searchCatalogue(ports, { query: 'animalsGone spawnAnimal' }).legend.join('\n');
    expect(legend).toContain('an animal group id "ga<n>"');
    expect(legend).not.toContain('a animals');
  });

  it('finds by any word and ranks entries that match more words first', () => {
    const answer = searchCatalogue(ports, { query: 'switch rule', in: 'actions', limit: 50 });
    expect(answer.match).toBe('matched');
    const both = answer.hits.findIndex((hit) => hit.name === 'switchOnRule');
    const one = answer.hits.findIndex((hit) => hit.name === 'winMatch' || hit.name === 'setRuleVisible');
    expect(both).toBeGreaterThanOrEqual(0);
    expect(one < 0 || both < one).toBe(true);
    expect(names({ query: 'xyzzy army', in: 'actions' })).toContain('spawnPeople');
  });

  it('finds by aliases and the original names', () => {
    expect(names({ query: 'SetHumanX', in: 'actions' })).toContain('spawnPeople');
    expect(names({ query: 'teleport', in: 'actions' })).toContain('teleportPeople');
  });

  it('answers the nearest entries when no word matches, never nothing', () => {
    const answer = searchCatalogue(ports, { query: 'spawnpeeple', in: 'actions' });
    expect(answer.match).toBe('nearest');
    expect(answer.hits[0]?.name).toBe('spawnPeople');
    const gibberish = searchCatalogue(ports, { query: 'qqqq', in: 'concepts' });
    expect(gibberish.hits.length).toBeGreaterThan(0);
    expect(renderCatalogueHits(gibberish)).toContain('nearest');
  });

  it('keeps to the section asked for', () => {
    for (const section of CATALOGUE_SECTIONS) {
      const answer = searchCatalogue(ports, { query: 'seat', in: section });
      expect(answer.hits.every((hit) => hit.section === section)).toBe(true);
    }
  });

  it('cuts at the limit and says how many more', () => {
    const answer = searchCatalogue(ports, { query: 'player' });
    expect(answer.hits).toHaveLength(DEFAULT_CATALOGUE_LIMIT);
    expect(answer.more).toBeGreaterThan(0);
    expect(renderCatalogueHits(answer)).toContain(`${answer.more} more not shown`);
  });

  it('lists a section for an empty query and the sections without one', () => {
    const listing = searchCatalogue(ports, { query: '', in: 'conditions', limit: 3 });
    expect(listing.match).toBe('listing');
    expect(listing.hits).toHaveLength(3);
    expect(listing.legend).toEqual([]);
    const jobs = searchCatalogue(ports, { query: '', in: 'job' });
    expect(renderCatalogueHits(jobs)).toBe('job (1):\ncarrier ({"profession":"carrier"})');
    const sections = searchCatalogue(ports, { query: ' ' });
    expect(sections.match).toBe('sections');
    expect(sections.hits.map((hit) => hit.name)).toEqual([...CATALOGUE_SECTIONS]);
  });

  it("names content in the game's English beside each slug, and finds it by that name", () => {
    const english: Readonly<Record<string, string>> = { carrier: 'Porter', viking: 'Vikings' };
    const named = {
      ...ports,
      content: { ...ports.content, displayName: (_: string, slug: string) => english[slug] },
    };
    expect(renderCatalogueHits(searchCatalogue(named, { query: '', in: 'job' }))).toBe(
      'job (1):\ncarrier (Porter, {"profession":"carrier"})',
    );
    expect(searchCatalogue(ports, { query: 'porter', in: 'job' }).match).toBe('nearest');
    const found = searchCatalogue(named, { query: 'porter', in: 'job' });
    expect([found.match, ...found.hits.map((hit) => hit.name)]).toEqual(['matched', 'carrier']);
    expect(renderCatalogueHits(searchCatalogue(named, { query: 'viking', in: 'tribe' }))).toContain(
      'tribe viking: Vikings, a civilization or monster',
    );
  });

  it('lists a whole closed section where nothing matches, saying the game has no such thing', () => {
    const goods = {
      ...ports,
      content: { ...ports.content, names: { ...ports.content.names, goods: ['wood', 'stone'] } },
    };
    expect(renderCatalogueHits(searchCatalogue(goods, { query: 'plank', in: 'good' }))).toBe(
      'Nothing matches "plank" in good: the game has no such good. Every good it has (2):\nwood, stone',
    );
  });

  it("finds content by the game's names in its other languages", () => {
    const other: Readonly<Record<string, readonly string[]>> = { carrier: ['Tragarz', 'Träger'] };
    const named = {
      ...ports,
      content: { ...ports.content, otherNames: (_: string, slug: string) => other[slug] ?? [] },
    };
    expect(searchCatalogue(named, { query: 'tragarz', in: 'job' }).hits.map((hit) => hit.name)).toEqual([
      'carrier',
    ]);
  });

  it('lists every type apply_edits writes in entities, whole, with its value and an example op', () => {
    const listing = searchCatalogue(ports, { query: '', in: 'entities' });
    expect(listing.hits.map((hit) => hit.name).sort()).toEqual([...ENTITY_TYPES].sort());
    const unit = renderCatalogueHits(searchCatalogue(ports, { query: 'unit', in: 'entities' })).split('\n');
    expect(unit.slice(1, 4).map((line) => line.split(':')[0])).toEqual([
      'entity unit',
      '  value',
      '  example',
    ]);
    expect(
      renderCatalogueHits(listing)
        .split('\n')
        .filter((line) => line.startsWith('  example: ')),
    ).toHaveLength(ENTITY_TYPES.length);
  });

  it("documents a check mark's subjects and names the checks about the whole map from the editor's table", () => {
    const check = renderCatalogueHits(searchCatalogue(ports, { query: 'check', in: 'entities' }));
    expect(check).toContain('"subjects"?: ["r12", "$wave", "seat 2", ...]');
    const wide = check.split('\n').find((line) => line.includes('about the whole map, never one thing'));
    expect(wide).toContain('rules.noWayToWin');
    expect(wide).toContain('texts.missingTranslations');
    expect(wide).not.toContain('rules.neverSwitchedOn');
  });

  it('answers the same twice', () => {
    const query = { query: 'goods area', limit: 20 };
    expect(renderCatalogueHits(searchCatalogue(agentPorts(), query))).toBe(
      renderCatalogueHits(searchCatalogue(agentPorts(), query)),
    );
  });

  it('reads the pass time off the content port', () => {
    const passes = searchCatalogue(ports, { query: 'passes', in: 'concepts' });
    expect(passes.hits[0]?.sentence).toContain(`every ${ports.content.checkSeconds} seconds`);
  });
});

describe('renderCatalogueHits', () => {
  it('writes each hit as its signature, sentence and example, and the legend once', () => {
    const text = renderCatalogueHits(searchCatalogue(ports, { query: 'spawn', in: 'actions' }));
    const lines = text.split('\n');
    expect(lines).toContain(
      `action spawnPeople {seat: seat, figure: figure, point: point, into?: newPeople = "none", behavior?: personTraits = [], count: sourcedCount}`,
    );
    expect(lines.filter((line) => line.startsWith('  example: {"kind":"spawnPeople"'))).toHaveLength(1);
    expect(lines.filter((line) => line === 'Legend:')).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('seat: '))).toHaveLength(1);
  });

  it('adds no legend to names alone', () => {
    const text = renderCatalogueHits(searchCatalogue(ports, { query: 'viking', in: 'tribe' }));
    expect(text).not.toContain('Legend:');
    expect(text).toContain('tribe viking: a civilization or monster');
  });
});
