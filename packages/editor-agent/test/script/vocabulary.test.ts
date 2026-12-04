import type { RuleVocabulary } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { agentVocabulary } from '../../src/script/vocabulary.js';
import { agentPorts } from '../support/agent-map.js';

describe('the agent vocabulary', () => {
  it("spells a field's label as its JSON key, and leaves other labels as the host wrote them", () => {
    const host = agentPorts().words.vocabulary;
    const spawn = '[, group: {people}][, behaviour: {behavior}]; the people lose the behaviour: {behavior}';
    const vocabulary: RuleVocabulary = { ...host, results: { ...host.results, spawnPeople: spawn } };
    expect(agentVocabulary(vocabulary).results.spawnPeople).toBe(
      '[, group: {people}][, behavior: {behavior}]; the people lose the behavior: {behavior}',
    );
    expect(agentVocabulary(vocabulary)).toBe(agentVocabulary(vocabulary));
  });
});
