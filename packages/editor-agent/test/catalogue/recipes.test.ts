import * as rules from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import {
  catalogueIndex,
  EXCLUDED_RECIPES,
  RECIPE_NAMES,
  searchCatalogue,
} from '../../src/catalogue/index.js';
import { RECIPE_LEGEND } from '../../src/catalogue/recipes.js';
import { agentPorts } from '../support/agent-map.js';

const exported: Readonly<Record<string, unknown>> = rules;

describe('recipes', () => {
  it("names the editor's recipes, the excluded ones among its exports too", () => {
    for (const name of [...RECIPE_NAMES, ...EXCLUDED_RECIPES])
      expect(typeof exported[name], name).toBe('function');
  });

  it('leaves out the recipes that write the terrain or two scopes', () => {
    const ports = agentPorts();
    const names = catalogueIndex(ports).entries.map((item) => item.entry.name);
    for (const excluded of EXCLUDED_RECIPES) {
      expect(names).not.toContain(excluded);
      const found = searchCatalogue(ports, { query: excluded, in: 'recipes', limit: RECIPE_NAMES.length });
      expect(found.hits.map((hit) => hit.name)).not.toContain(excluded);
    }
    expect(names.filter((name) => (RECIPE_NAMES as readonly string[]).includes(name))).toEqual([
      ...RECIPE_NAMES,
    ]);
  });

  it("explains every trigger kind of the editor's recipes", () => {
    const trigger = RECIPE_LEGEND.get('recipe:trigger') ?? '';
    for (const kind of rules.TRIGGER_KINDS) expect(trigger).toContain(`"kind": "${kind}"`);
  });
});
