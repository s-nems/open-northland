import { describe, expect, it } from 'vitest';
import { CATALOGUE_SECTIONS, renderCatalogueHits, searchCatalogue } from '../../src/catalogue/index.js';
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

  it('finds by any word and ranks entries that match more words first', () => {
    const answer = searchCatalogue(ports, { query: 'switch rule', in: 'actions', limit: 50 });
    expect(answer.match).toBe('matched');
    const both = answer.hits.findIndex((hit) => hit.name === 'switchOnRule');
    const one = answer.hits.findIndex((hit) => hit.name === 'winMatch' || hit.name === 'setRuleVisible');
    expect(both).toBeGreaterThanOrEqual(0);
    expect(one < 0 || both < one).toBe(true);
    expect(names({ query: 'xyzzy army', in: 'actions' })).toContain('spawnPeople');
  });

  it('answers the nearest entries when no word matches, never nothing', () => {
    const answer = searchCatalogue(ports, { query: 'spawnpeeple', in: 'actions' });
    expect(answer.match).toBe('nearest');
    expect(answer.hits[0]?.name).toBe('spawnPeople');
    const gibberish = searchCatalogue(ports, { query: 'qqqq', in: 'concepts' });
    expect(gibberish.hits.length).toBeGreaterThan(0);
    expect(renderCatalogueHits(gibberish)).toContain('nearest');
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
});
