import type { KnowledgeBase } from '@open-northland/world-view/knowledge/model';
import { describe, expect, it } from 'vitest';
import { knowledgeContent } from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';
import { placeOf } from '../../../src/hud/knowledge/entry-blocks.js';

const base = (): KnowledgeBase => createKnowledgeBase(knowledgeContent());

describe('entry places', () => {
  it('files a weapon good under arms and bread under goods', () => {
    const b = base();
    expect(placeOf(b, { kind: 'good', id: 'spear_wooden' })).toMatchObject({
      category: 'arms',
      family: 'weapon',
    });
    expect(placeOf(b, { kind: 'good', id: 'armor_leather' }).family).toBe('armour');
    expect(placeOf(b, { kind: 'good', id: 'bread' }).category).toBe('goods');
  });
});
