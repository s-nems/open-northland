import { describe, expect, it } from 'vitest';
import { knowledgeContent } from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';
import { checkLanes } from '../../../src/hud/knowledge/lanes.js';

describe('authored lanes', () => {
  it('reports an authored parent with no edge to its child', () => {
    const problems = checkLanes(createKnowledgeBase(knowledgeContent()));
    expect(problems).toContain('flour is no input of candy');
    expect(problems).not.toContain('wheat is no input of flour');
  });
});
